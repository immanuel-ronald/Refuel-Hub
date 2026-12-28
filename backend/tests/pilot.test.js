const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const dir = fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(),"rh-tx-"));
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
else delete process.env.DATABASE_URL;
const password = crypto.randomUUID(), secret = crypto.randomUUID(), webhook = crypto.randomUUID();
Object.assign(process.env,{REFUELHUB_DB_FILE:dir + "/test.db",NODE_ENV:"test",APP_ORIGIN:"http://localhost:3000",
  ADMIN_EMAIL:"admin@example.test",ADMIN_PASSWORD:password,VENDOR_EMAIL:"",VENDOR_PASSWORD:"",
  RAZORPAY_KEY_ID:"rzp_test_fixture",RAZORPAY_KEY_SECRET:secret,RAZORPAY_WEBHOOK_SECRET:webhook});
const { app } = require("../server");
const store = require("../store");
const realFetch = global.fetch;
let server, base, customer, admin;
const cart = {providerId:"prov-truck-1",items:[{id:1,quantity:1}]};
function request(path,body,cookie=customer,key=crypto.randomUUID(),method="POST") {
  return realFetch(base + path,{method,headers:{"X-Refuel-Request":"1",Cookie:cookie || "",
    "Content-Type":"application/json","Idempotency-Key":key},body:JSON.stringify(body)});
}
test.before(async () => {
  await new Promise(resolve => { server=app.listen(0,"127.0.0.1",resolve); });
  base="http://127.0.0.1:"+server.address().port+"/api/";
  const login=await request("auth/login",{email:process.env.ADMIN_EMAIL,password});
  admin=login.headers.get("set-cookie").split(";")[0];
  const register=await request("auth/register",{name:"Checkout",email:crypto.randomUUID()+"@example.test",password});
  customer=register.headers.get("set-cookie").split(";")[0];
});
test.after(async () => {
  if (server) await new Promise(resolve=>server.close(resolve));
  await store.close();
  fs.rmSync(dir,{recursive:true,force:true});
});
test("pilot review, private support, price, capacity and paid QR conversion",async () => {
  const get = async (path,cookie) => (await request(path,undefined,cookie,undefined,"GET")).json();
  const manage = async body => {
    const res=await request("launch",body,admin);
    assert.equal(res.status,200);
    return res.json();
  };
  assert.equal((await request("launch",{})).status,403);
  await request("menu/1",{stockCount:4},admin,undefined,"PATCH");
  const {profile:{version}}=await manage({action:"profile",operator:"Example",address:"Test",officer:"Test",
    phone:"1234567890",email:"help@example.test",notice:"Test only"});
  const {sessions:[{id}]}=await manage({action:"schedule",providerId:cart.providerId,productId:1,price:69,
    site:"Test site",capacity:1,cost:3,fixed:10,day:"2099-01-01",start:"08:00",end:"09:00",
    seller:"Fixture",licence:"12345678901234",food:"Test"});
  assert.equal((await request("launch",{action:"release",id,open:true},admin)).status,400);
  await manage({action:"release",id,open:true,reviewed:true,evidence:"Private checklist"});
  const order={...cart,pilotId:id,version,expectedTotal:69};
  assert.equal((await request("orders",order)).status,409);
  assert.equal((await request("pilot",{action:"join",source:"Club",version,accept:true})).status,200);
  await request("pilot",{action:"ticket",category:"Privacy",message:"Private message"});
  const guest=await get("pilot","");
  assert.equal(guest.tickets.length,0);
  assert.equal(guest.sessions[0].cost,undefined);
  assert.equal(guest.sessions[0].reviews,undefined);
  assert.equal((await request("orders",{...order,expectedTotal:49})).status,409);
  const result=await (await request("orders",order)).json();
  assert.equal(result.total,69);
  assert.equal((await request("orders",order)).status,409);
  assert.equal((await get("launch",admin)).buyers,0);
  const path="orders/"+result.id;
  for (const status of ["preparing","ready"]) await request(path,{status},admin,undefined,"PATCH");
  await request(path+"/collect",{},admin);
  const {code}=await (await request(path+"/pickup-code",{})).json();
  assert.equal((await request(path+"/pickup",{code},admin)).status,200);
  const report=await get("launch",admin);
  assert.equal(report.buyers,1);
  assert.equal(report.sessions[0].gmv,69);
  assert.equal(report.sessions[0].contribution,result.platformCommission-13);
  await manage({action:"resolve",id:report.tickets[0].id,response:"Done"});
  assert.equal((await get("pilot",customer)).tickets[0].response,"Done");
});
