const { isDeepStrictEqual } = require("node:util");
const url = process.env.DATABASE_URL;
if (!url && process.env.NODE_ENV === "production" && !process.env.NODE_TEST_CONTEXT) {
  throw Error("Production requires a PostgreSQL DATABASE_URL");
}
const db = url ? new (require("@prisma/client").PrismaClient)() : null;
const sqlite = db ? null : require("./db");
if (sqlite) sqlite.getDB();

const tables = ["users", "providers", "menuItems", "orders"];
const plain = value => JSON.parse(JSON.stringify(value));

async function load(tx, keys) {
  const state = keys.includes("pilot") ? {pilot:[]} : {};
  const extra = keys.filter(key => !tables.includes(key));
  if (extra.length) {
    for (const row of await tx.collection.findMany({ where: { name: { in: extra } } })) state[row.name] = row.data;
    if (extra.some(name => state[name] === undefined)) throw Error("Initialize RefuelHub before serving requests");
  }
  if (keys.includes("users")) state.users = (await tx.account.findMany()).map(r => r.data);
  if (keys.includes("providers")) state.providers = (await tx.provider.findMany({orderBy:{id:"asc"}})).map(r => r.data);
  if (keys.includes("menuItems")) state.menuItems = (await tx.product.findMany({orderBy:{id:"asc"}}))
    .map(r => ({...r.data, price:r.price, stockCount:r.stock}));
  if (keys.includes("orders")) {
    const rows = await tx.purchase.findMany({include:{lines:true,payment:true},orderBy:{sequence:"desc"}});
    state.orders = rows.map(({data, lines, payment, status, total, requestKey, fingerprint}) => ({
      ...data, status, total, requestKey, fingerprint, lines,
      paymentStatus: payment.status, gatewayOrder:payment.gatewayOrder,
      gatewayPayment:payment.gatewayPayment, refundId:payment.refundId
    }));
  }
  return state;
}

async function saveOrder(tx, order, previous) {
  const { id, providerId, userId, requestKey, fingerprint, status, total, lines = [],
    paymentStatus, gatewayOrder, gatewayPayment, refundId, history = [], ...details } = order;
  const data = plain({id,providerId,userId,...details});
  const payment = { status: paymentStatus || "unpaid", amountPaise: total * 100, gatewayOrder, gatewayPayment, refundId };
  if (!previous) {
    await tx.purchase.create({data:{
      id, providerId, userId, requestKey, fingerprint, status, total, data,
      lines:{create:lines.map(({productId,quantity,price}) => ({productId,quantity,price}))},
      payment:{create:payment}
    }});
  } else {
    await tx.purchase.update({where:{id},data:{status,data,payment:{update:payment}}});
  }
  for (const event of history) await tx.ledger.create({data:{orderId:id,...event}});
}

async function save(tx, state, before) {
  for (const key of tables) {
    if (!state[key]) continue;
    const original = new Map((before[key] || []).map(row => [row.id,row]));
    const rows = key === "orders" ? [...state[key]].reverse() : state[key];
    for (const row of rows) {
      const previous = original.get(row.id);
      if (isDeepStrictEqual(previous,row)) continue;
      if (key === "orders") { await saveOrder(tx,row,previous); continue; }
      const data = plain(row);
      if (key === "users") {
        if (previous) await tx.account.update({where:{id:row.id},data:{data}});
        else await tx.account.create({data:{id:row.id,email:row.disabled ? null : row.email.toLowerCase(),data}});
      }
      if (key === "providers") await tx.provider.upsert({where:{id:row.id},create:{id:row.id,data},update:{data}});
      if (key === "menuItems") {
        const values = {data,price:row.price,stock:row.stockCount};
        await tx.product.upsert({where:{id:row.id},create:{id:row.id,...values},update:values});
      }
    }
  }
  for (const [name,value] of Object.entries(state)) {
    if (tables.includes(name) || isDeepStrictEqual(before[name],value)) continue;
    const data = plain(value);
    await tx.collection.upsert({where:{name},create:{name,data},update:{data}});
  }
}

// All writers take the same transaction-scoped lock before reading prices,
// reservations and account state. No gateway calls run inside this boundary.
async function run(keys, write, work) {
  if (!db) {
    const state = sqlite.snapshot();
    const result = work(state);
    if (write && !result?.rejected) sqlite.saveDB(state);
    return result;
  }
  return db.$transaction(async tx => {
    if (write) await tx.$executeRaw`SELECT pg_advisory_xact_lock(8421702)`;
    const state = await load(tx,keys);
    const before = write && structuredClone(state);
    const result = work(state);
    if (write && !result?.rejected) await save(tx,state,before);
    return result;
  }, {isolationLevel:write ? "ReadCommitted" : "RepeatableRead", timeout:15000});
}

async function initialize(state, ensure = false) {
  if (!db) throw Error("Set DATABASE_URL first");
  await db.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(8421702)`;
    if (ensure && await tx.collection.findUnique({where:{name:"location"}})) {
      const required = Object.keys(state).filter(name=>!tables.includes(name));
      if (await tx.collection.count({where:{name:{in:required}}}) !== required.length)
        throw Error("Incomplete database, refusing to overwrite existing records");
      return;
    }
    if (await tx.collection.count() || await tx.account.count() || await tx.product.count() ||
        await tx.provider.count() || await tx.purchase.count()) throw Error("Target is not empty");
    await save(tx,state,{});
  },{timeout:120000});
}

async function findAccount(email) {
  if (db) return (await db.account.findUnique({where:{email}}))?.data;
  return sqlite.snapshot().users.find(u => u.email === email && !u.disabled);
}
async function ready() {
  if (!db) return Boolean(sqlite.snapshot().location);
  return Boolean(await db.collection.findUnique({where:{name:"location"},select:{name:true}}));
}
module.exports = { run, initialize, findAccount, ready, close:async () => db?.$disconnect() };
