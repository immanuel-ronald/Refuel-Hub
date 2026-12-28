const {DatabaseSync} = require("node:sqlite");
if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL first");
const store = require("./store");

async function main() {
  const [mode, file] = process.argv.slice(2);
  const data = structuredClone(require("./db.json"));
  if (mode === "clean" || mode === "ensure") {
    data.location = {lat:data.location.lat,lng:data.location.lng,activeStopId:data.location.activeStopId,
      activeStopName:data.location.activeStopName,status:"Offline",lastUpdated:null};
    for (const name of ["users","orders","members","partners","chatMessages","athleteFeedback","routeRequests","spoilageLogs"])
      data[name] = [];
    for (const item of data.menuItems) Object.assign(item,{stockCount:0,availability:"sold_out",rating:0,reviewCount:0});
    for (const p of data.providers) Object.assign(p,{isAvailable:false,status:"Offline",rating:0,reviewCount:0});
  } else if (mode === "import" && file) {
    const db = new DatabaseSync(file,{readOnly:true});
    try {
      db.exec("BEGIN");
      const tables = {users:"users",routeStops:"route_stops",providers:"providers",athleteRoutes:"athlete_routes",
        menuItems:"menu_items",orders:"orders",members:"members",partners:"partners",chatMessages:"chat_messages",
        spoilageLogs:"spoilage_logs",athleteFeedback:"feedback",routeRequests:"route_requests",badges:"badges",checkins:"checkins"};
      if (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='pilot'").get()) tables.pilot="pilot";
      data.location = JSON.parse(db.prepare("SELECT data FROM location WHERE id=1").get().data);
      for (const [name,table] of Object.entries(tables))
        data[name] = db.prepare("SELECT data FROM " + table + " ORDER BY rowid").all().map(row => JSON.parse(row.data));
      for (const u of data.users) {
        delete u.password;
        if (u.authVersion !== 2 || u.role !== "customer") { delete u.passwordHash; u.disabled = true; }
      }
      db.exec("COMMIT");
    } finally { db.close(); }
  } else if (mode !== "demo" || process.env.NODE_ENV === "production") {
    throw Error("Choose clean, import <SQLite file>, or demo (development only)");
  }
  await store.initialize(data, mode === "ensure");
  console.log("PostgreSQL initialization check completed", {mode});
}
main().catch(e => {console.error("Initialization failed",e.code || e.message.split("\n")[0]);process.exitCode=1;}).finally(store.close);
