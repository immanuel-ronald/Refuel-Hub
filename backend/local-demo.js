// Interactive, loopback-only rehearsal. All three Chrome windows share the same persistent SQLite database.
const {chromium}=require("playwright-core");
const path=require("node:path");
const fs=require("node:fs");
const assert=require("node:assert/strict");
const http=require("node:http");
const server=http.createServer();
let browser;
async function run({home=__dirname,port=5001,headless=false}={}) {
  await new Promise((resolve,reject)=>server.once("error",reject).listen(port,"127.0.0.1",resolve));
  const origin="http://127.0.0.1:"+server.address().port;
  for (const name of Object.keys(process.env))
    if (/^(DATABASE_URL|RAZORPAY_|VAPID_|VENDOR_|ADMIN_)/.test(name)) delete process.env[name];
  const credentials=path.join(home,".env.demo.local");
  const roles=["customer","vendor","admin"];
  if (!fs.existsSync(credentials)) {
    assert.ok(!fs.existsSync(path.join(home,"data","interactive.db")),"Restore .env.demo.local before opening saved data");
    const lines=roles.map(role=>role+"="+require("node:crypto").randomBytes(15).toString("base64url"));
    fs.writeFileSync(credentials,lines.join("\n")+"\n",{flag:"wx",mode:0o600});
  }
  const passwords=require("node:util").parseEnv(fs.readFileSync(credentials,"utf8"));
  for(const role of roles) assert.ok(passwords[role]?.length>=15,"Check local demo credentials");
  // A migrated installation can point at its original demo file, including writes
  // from a session that was still open at the time of migration.
  const filename=passwords.database || "interactive.db";
  assert.match(filename,/^(?:interactive|demo-[a-f0-9-]+)\.db$/);
  const file=path.join(home,"data",filename);
  const firstRun=!fs.existsSync(file);
  if (passwords.database && firstRun) throw Error("Saved database missing. Restore "+file+" from backup.");
  if (!firstRun) {
    const db=new (require("node:sqlite").DatabaseSync)(file,{readOnly:true});
    try {
      assert.equal(db.prepare("PRAGMA quick_check").get().quick_check,"ok");
      assert.ok(db.prepare("SELECT 1 FROM location WHERE id=1").get(),"Incomplete database. Restore a backup.");
    } finally { db.close(); }
  }
  console.log(firstRun?"Creating local database":"Reopening local database",file);
  Object.assign(process.env,{NODE_ENV:"development",APP_ORIGIN:origin,TRUST_PROXY:"0",
    REFUELHUB_DB_FILE:file,
    ADMIN_EMAIL:"admin@example.test",ADMIN_PASSWORD:passwords.admin,VENDOR_EMAIL:"vendor@example.test",
    VENDOR_PASSWORD:passwords.vendor,VENDOR_PROVIDER_ID:"prov-truck-1"});
  server.on("request",require("./server").app);
  const store=require("./store");
  const hasCustomer=!!(await store.findAccount("customer@example.test"));
  const hasPilot=await store.run(["pilot"],false,s=>s.pilot.length>0);
  assert.ok(fs.existsSync(path.resolve(__dirname,"../frontend/build/index.html")),"Build the frontend first");
  browser=await chromium.launch({channel:"chrome",headless});
  browser.on("disconnected",()=>server.close());
  async function open(role,route) {
    const page=await browser.newPage({viewport:null});
    if(headless) await page.route("**/*",r=>r.request().url().startsWith(origin+"/")?r.continue():r.abort());
    const post=async (url,data)=>{
      const res=await page.request.post(origin+"/api/"+url,{data,headers:{"X-Refuel-Request":"1"}});
      assert.ok(res.ok(),url+" "+res.status());
      return res.json();
    };
    const login={email:role+"@example.test",password:passwords[role]};
    if (role==="customer" && !hasCustomer) {
      await post("auth/register",{name:"Demo Runner",...login});
      await page.request.post(origin+"/api/auth/logout",{data:{},headers:{"X-Refuel-Request":"1"}});
    }
    const session=await post("auth/login",login);
    assert.equal(session.user.role,role);
    if(role==="admin" && !hasPilot){
      await post("launch",{action:"profile",operator:"RefuelHub LOCAL DEMO",address:"Simulated Bengaluru site",
        officer:"Demo support",email:"support@example.test",phone:"0000000000",notice:"Test only. Use fictional information. No real food, payments or deliveries."});
      const day=new Date(Date.now()+86400000+19800000).toISOString().slice(0,10);
      const {sessions:[s]}=await post("launch",{action:"schedule",providerId:"prov-truck-1",productId:1,site:"Demo pickup counter",
        day,start:"08:00",end:"09:00",price:49,capacity:10,cost:2,fixed:10,seller:"Simulated vendor",
        licence:"00000000000000",food:"Demo item only. Do not consume."});
      await post("launch",{action:"release",id:s.id,open:true,reviewed:true,evidence:"Synthetic local exercise"});
    }
    await page.goto(origin+route,{waitUntil:"domcontentloaded"});
    if(role==="admin") await page.locator(".sidebar-nav").getByText("Pilot & launch").click();
    if(role==="customer") await page.locator(".athlete-main").waitFor();
    else await page.getByText(role==="admin"?/paid and collected/:/Go offline|Start service/).first().waitFor();
    await page.evaluate(label=>{document.title="RefuelHub | "+label+" | Local demo";},role.toUpperCase());
    console.log(role+" ready");
  }
  await open("admin","/vendor");
  await open("vendor","/vendor");
  await open("customer","/athlete");
  if (!passwords.database) fs.appendFileSync(credentials,"\ndatabase="+filename+"\n");
  console.log("Ready at "+origin);
  return {browser,server,origin};
}
module.exports={run};
if (require.main===module) run().catch(async e=>{
  console.error(e.message);
  await browser?.close();
  server.close();
  process.exitCode=1;
});
