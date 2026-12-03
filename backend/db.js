const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

function getDbFile() {
  return process.env.REFUELHUB_DB_FILE || path.join(__dirname, 'data', 'refuelhub.db');
}

const LEGACY_FILE = path.join(__dirname, 'db.json');
const ENTITY_TABLES = {
  users: 'users',
  routeStops: 'route_stops',
  providers: 'providers',
  athleteRoutes: 'athlete_routes',
  menuItems: 'menu_items',
  orders: 'orders',
  members: 'members',
  partners: 'partners',
  chatMessages: 'chat_messages',
  spoilageLogs: 'spoilage_logs',
  athleteFeedback: 'feedback',
  routeRequests: 'route_requests',
  badges: 'badges',
  checkins: 'checkins'
};

function createDatabase() {
  const dbFile = getDbFile();
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const database = new DatabaseSync(dbFile);
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS location (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS route_stops (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS providers (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS athlete_routes (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS menu_items (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS partners (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS chat_messages (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS spoilage_logs (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS feedback (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS route_requests (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS badges (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS checkins (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  `);
  return database;
}

function parseLegacyData() {
  if (!fs.existsSync(LEGACY_FILE)) return null;
  return JSON.parse(fs.readFileSync(LEGACY_FILE, 'utf8'));
}

function writeEntity(database, table, id, value) {
  database.prepare(`INSERT OR REPLACE INTO ${table} (id, data) VALUES (?, ?)`).run(String(id), JSON.stringify(value));
}

function loadDatabase(database) {
  const data = { location: null };
  for (const [property, table] of Object.entries(ENTITY_TABLES)) {
    data[property] = database.prepare(`SELECT data FROM ${table}`).all().map(row => JSON.parse(row.data));
  }
  const location = database.prepare('SELECT data FROM location WHERE id = 1').get();
  data.location = location ? JSON.parse(location.data) : null;
  return data;
}

function saveDB(data) {
  const database = createDatabase();
  database.exec('BEGIN');
  try {
    database.prepare('DELETE FROM location').run();
    writeEntity(database, 'location', 1, data.location);
    for (const [property, table] of Object.entries(ENTITY_TABLES)) {
      database.prepare(`DELETE FROM ${table}`).run();
      for (const item of data[property] || []) {
        writeEntity(database, table, item.id, item);
      }
    }
    database.exec('COMMIT');
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  } finally {
    database.close();
  }
}

function backfillMissingFields(data, legacyData) {
  if (!legacyData) return false;
  let dirty = false;

  for (const key of ['providers', 'athleteRoutes', 'athleteFeedback', 'routeRequests']) {
    if ((!data[key] || data[key].length === 0) && Array.isArray(legacyData[key]) && legacyData[key].length > 0) {
      data[key] = legacyData[key];
      dirty = true;
    }
  }

  if (Array.isArray(legacyData.menuItems)) {
    const legacyById = new Map(legacyData.menuItems.map(item => [String(item.id), item]));
    data.menuItems = (data.menuItems || []).map(item => {
      const seed = legacyById.get(String(item.id));
      if (!seed) return item;
      const merged = {
        ...seed,
        ...item,
        nutritionCategory: item.nutritionCategory || seed.nutritionCategory,
        icon: item.icon || seed.icon,
        dietary: item.dietary || seed.dietary,
        allergens: item.allergens || seed.allergens,
        available: item.available !== undefined ? item.available : seed.available,
        stock: item.stock !== undefined ? item.stock : seed.stock,
        providerIds: item.providerIds || seed.providerIds
      };
      if (JSON.stringify(merged) !== JSON.stringify(item)) dirty = true;
      return merged;
    });

    for (const seed of legacyData.menuItems) {
      if (!data.menuItems.some(item => String(item.id) === String(seed.id))) {
        data.menuItems.push(seed);
        dirty = true;
      }
    }
  }

  return dirty;
}

function initDB() {
  const database = createDatabase();
  const seeded = database.prepare('SELECT 1 FROM location WHERE id = 1').get();
  database.close();
  const legacyData = parseLegacyData();

  if (seeded) {
    const currentDatabase = createDatabase();
    const data = loadDatabase(currentDatabase);
    currentDatabase.close();

    let dirty = backfillMissingFields(data, legacyData);

    const admin = data.users.find(user => user.id === 'usr-admin');
    const adminUsername = process.env.ADMIN_USERNAME || 'admin';
    const adminPassword = process.env.ADMIN_PASSWORD || 'refuelhub2026';
    if (admin && (admin.username !== adminUsername || admin.email !== (process.env.ADMIN_EMAIL || admin.email) || admin.passwordHash !== adminPassword)) {
      admin.username = adminUsername;
      admin.email = process.env.ADMIN_EMAIL || (adminUsername.includes('@') ? adminUsername : admin.email);
      admin.passwordHash = adminPassword;
      dirty = true;
    }

    if (dirty) saveDB(data);
    return;
  }

  if (!legacyData) throw new Error('No seed data found for RefuelHub database');

  const adminUsername = process.env.ADMIN_USERNAME || 'admin';
  const adminPassword = process.env.ADMIN_PASSWORD || 'refuelhub2026';
  if (!legacyData.users.some(user => user.username === adminUsername)) {
    legacyData.users.unshift({
      id: 'usr-admin',
      username: adminUsername,
      email: process.env.ADMIN_EMAIL || (adminUsername.includes('@') ? adminUsername : 'admin@refuelhub.local'),
      passwordHash: adminPassword,
      name: 'RefuelHub Vendor',
      role: 'vendor',
      providerId: 'prov-truck-1'
    });
  }
  saveDB(legacyData);
}

function getDB() {
  initDB();
  const database = createDatabase();
  const data = loadDatabase(database);
  database.close();
  return data;
}

function seedDB() {
  const data = parseLegacyData();
  if (!data) throw new Error('Legacy seed file is missing');
  saveDB(data);
  initDB();
  console.log('Database seeded successfully');
}

module.exports = { getDB, saveDB, seedDB };
