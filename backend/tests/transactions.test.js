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
const mac = (s,body) => crypto.createHmac("sha256",s).update(body).digest("hex");
let server, base, customer, admin, amount = 4900;
const cart = {providerId:"prov-truck-1",items:[{id:1,quantity:1}]};
function request(path,body,cookie=customer,key=crypto.randomUUID(),method="POST") {
  return realFetch(base + path,{method,headers:{"X-Refuel-Request":"1",Cookie:cookie || "",
    "Content-Type":"application/json","Idempotency-Key":key},body:JSON.stringify(body)});
}
function payment() {
  return {id:"pay_fixture",order_id:"order_fixture",amount,currency:"INR",status:"captured",captured:true};
}
function sendWebhook(id,signature) {
  const body=JSON.stringify({event:"payment.captured",payload:{payment:{entity:payment()}}});
  return realFetch(base+"razorpay/webhook",{method:"POST",headers:{"Content-Type":"application/json",
    "x-razorpay-event-id":id,"x-razorpay-signature":signature || mac(webhook,body)},body});
}
test.before(async () => {
  await new Promise(resolve => { server=app.listen(0,"127.0.0.1",resolve); });
  base="http://127.0.0.1:"+server.address().port+"/api/";
  const login=await request("auth/login",{email:process.env.ADMIN_EMAIL,password});
  admin=login.headers.get("set-cookie").split(";")[0];
  const register=await request("auth/register",{name:"Checkout",email:crypto.randomUUID()+"@example.test",password});
  customer=register.headers.get("set-cookie").split(";")[0];
  global.fetch=async (url,options) => {
    assert.ok(url.startsWith("https://api.razorpay.com/v1/"));
    if (url.endsWith("/orders")) return Response.json({id:"order_fixture",...JSON.parse(options.body)});
    if (url.endsWith("/refund")) {
      assert.ok(options.headers["X-Refund-Idempotency"]);
      return Response.json({id:"rfnd_fixture",payment_id:"pay_fixture",amount:4900,currency:"INR",status:"processed"});
    }
    return Response.json(payment());
  };
});
test.after(async () => {
  global.fetch=realFetch;
  if (server) await new Promise(resolve=>server.close(resolve));
  await store.close();
  fs.rmSync(dir,{recursive:true,force:true});
});
const stock = () => store.run(["menuItems"],false,s=>s.menuItems.find(m=>m.id===1).stockCount);
test("duplicate attempts, last unit contention, cancellation and rollback",async () => {
  assert.equal((await request("menu/1",{stockCount:1},admin,undefined,"PATCH")).status,200);
  const key=crypto.randomUUID();
  const [first,repeat]=await Promise.all([request("orders",cart,customer,key),request("orders",cart,customer,key)]);
  assert.deepEqual([first.status,repeat.status].sort(),[200,201]);
  const o=await first.json();
  assert.equal(o.id,(await repeat.json()).id);
  assert.equal((await request("orders",{...cart,expectedTotal:999},customer,key)).status,409);
  assert.equal(await stock(),0);
  for (let i=0;i<2;i++) assert.equal((await request("orders/"+o.id+"/cancel",{})).status,200);
  assert.equal(await stock(),1);
  const race=await Promise.all([request("orders",cart),request("orders",cart)]);
  assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
  const winner=await race.find(r=>r.ok).json();
  await request("orders/"+winner.id+"/cancel",{});
  await assert.rejects(store.run(["menuItems"],true,s=>{s.menuItems[0].stockCount=999;throw Error("abort");}));
  assert.equal(await stock(),1);
});
test("gateway verifies capture, webhook replay and full refund",async () => {
  const order = await (await request("orders",{...cart,online:true})).json();
  const path="orders/"+order.id+"/";
  assert.equal((await request(path+"checkout",{})).status,200);
  const payload={razorpay_order_id:"order_fixture",razorpay_payment_id:"pay_fixture",
    razorpay_signature:mac(secret,"order_fixture|pay_fixture")};
  assert.equal((await request(path+"verify",{...payload,razorpay_signature:"wrong"})).status,400);
  amount=1;
  assert.equal((await request(path+"verify",payload)).status,409);
  amount=4900;
  assert.equal((await sendWebhook("evt1","bad")).status,400);
  assert.equal((await sendWebhook("evt1")).status,200);
  assert.equal((await (await sendWebhook("evt1")).json()).duplicate,true);
  assert.equal((await (await request(path+"verify",payload)).json()).paymentStatus,"paid");
  assert.equal((await (await request(path+"cancel",{})).json()).paymentStatus,"refund_due");
  assert.equal((await request(path+"refund",{})).status,403);
  assert.equal((await (await request(path+"refund",{},admin)).json()).paymentStatus,"refunded");
  assert.equal((await sendWebhook("evt2")).status,200);
  assert.equal(await stock(),1);
});
test("expired reservations release once, cash completion requires collection",async () => {
  const pending=await (await request("orders",{...cart,online:true})).json();
  await store.run(["orders"],true,({orders})=>{orders.find(o=>o.id===pending.id).expiresAt=1;});
  await require("../checkout").expire();
  await require("../checkout").expire();
  assert.equal(await stock(),1);
  const o=await (await request("orders",cart)).json();
  const path="orders/"+o.id;
  const advance=status=>request(path,{status},admin,undefined,"PATCH");
  for (const next of ["preparing","ready"]) assert.equal((await advance(next)).status,200);
  assert.equal((await advance("completed")).status,409);
  assert.equal((await request(path+"/collect",{},admin)).status,200);
  assert.equal((await advance("completed")).status,200);
  assert.equal((await advance("cancelled")).status,409);
});
