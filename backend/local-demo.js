// Interactive, loopback-only rehearsal. All three Chrome windows share the same disposable inventory.
const {chromium}=require("playwright-core");
const {randomUUID}=require("node:crypto");
const path=require("node:path");
const fs=require("node:fs");
const assert=require("node:assert/strict");
const http=require("node:http");
const server=http.createServer();
let browser;
async function run() {
  await new Promise((resolve,reject)=>server.once("error",reject).listen(5000,"127.0.0.1",resolve));
  const origin="http://127.0.0.1:5000";
  for (const name of Object.keys(process.env))
    if (/^(DATABASE_URL|RAZORPAY_|VAPID_|VENDOR_|ADMIN_)/.test(name)) delete process.env[name];
  const password=randomUUID();
  Object.assign(process.env,{NODE_ENV:"development",APP_ORIGIN:origin,TRUST_PROXY:"0",
    REFUELHUB_DB_FILE:path.join(__dirname,"data","demo-"+randomUUID()+".db"),
    ADMIN_EMAIL:"admin@example.test",ADMIN_PASSWORD:password,VENDOR_EMAIL:"vendor@example.test",
    VENDOR_PASSWORD:password,VENDOR_PROVIDER_ID:"prov-truck-1"});
  server.on("request",require("./server").app);
  assert.ok(fs.existsSync(path.resolve(__dirname,"../frontend/build/index.html")),"Build the frontend first");
  browser=await chromium.launch({channel:"chrome",headless:false});
  browser.on("disconnected",()=>server.close());
  async function open(role,route) {
    const page=await browser.newPage({viewport:null});
    const post=async (url,data)=>{
      const res=await page.request.post(origin+"/api/"+url,{data,headers:{"X-Refuel-Request":"1"}});
      assert.ok(res.ok(),url+" "+res.status());
      return res.json();
    };
    const session=await post(role==="customer"?"auth/register":"auth/login",
      {name:"Demo Runner",email:role+"@example.test",password});
    assert.equal(session.user.role,role);
    if(role==="admin"){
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
    await page.getByText(role==="admin"?/paid and collected/:role==="vendor"?/Go offline/:/Join the pilot/).first().waitFor();
    await page.evaluate(label=>{document.title="RefuelHub | "+label+" | Local demo";},role.toUpperCase());
    console.log(role+" ready");
  }
  await open("admin","/vendor");
  await open("vendor","/vendor");
  await open("customer","/athlete?tab=pilot");
  console.log("Ready at "+origin);
}
run().catch(async e=>{
  console.error(e.message);
  await browser?.close();
  server.close();
  process.exitCode=1;
});
