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
const webPush = require("web-push");
const vapid = webPush.generateVAPIDKeys();
Object.assign(process.env, { VAPID_CONTACT:"mailto:test@example.test", VAPID_PUBLIC_KEY:vapid.publicKey, VAPID_PRIVATE_KEY:vapid.privateKey });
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
    if (url.endsWith("/order_late/payments")) return Response.json({items:[{...payment(),id:"pay_late",order_id:"order_late"}]});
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
  await store.run(["orders"],true,({orders})=>{Object.assign(orders.find(o=>o.id===pending.id),{gatewayOrder:"order_late",expiresAt:Date.now()-1000});});
  await require("../checkout").expire();
  await require("../checkout").expire();
  assert.equal(await stock(),1);
  await require("../checkout").reconcile();
  const late=await store.run(["orders"],false,s=>s.orders.find(o=>o.id===pending.id));
  assert.equal(late.paymentStatus,"refund_due");
  assert.equal(late.status,"cancelled");
  const o=await (await request("orders",cart)).json();
  const path="orders/"+o.id;
  const advance=status=>request(path,{status},admin,undefined,"PATCH");
  for (const next of ["preparing","ready"]) assert.equal((await advance(next)).status,200);
  assert.equal((await advance("completed")).status,409);
  assert.equal((await request(path+"/collect",{},admin)).status,200);
  assert.equal((await advance("completed")).status,409);
  const expired=await (await request(path+"/pickup-code",{})).json();
  await store.run(["orders"],true,s=>{s.orders.find(row=>row.id===o.id).pickup.expires=1;});
  assert.equal((await request(path+"/pickup",{code:expired.code},admin)).status,400);
  const ticket=await (await request(path+"/pickup-code",{})).json();
  assert.match(ticket.code,/^[A-F0-9]{12}$/);
  assert.equal((await request(path+"/pickup",{code:ticket.code})).status,403);
  assert.equal((await request(path+"/pickup",{code:"000"},admin)).status,400);
  const scans=await Promise.all([1,2].map(()=>request(path+"/pickup",{code:ticket.code},admin)));
  assert.deepEqual(scans.map(r=>r.status).sort(),[200,409]);
  const inbox=await (await request("notifications",undefined,customer,undefined,"GET")).json();
  assert.ok(inbox.alerts.some(n=>n.orderId===o.id && n.message==="Order collected"));
  assert.equal((await request("notifications/read",{through:inbox.alerts[0].at})).status,200);
  const updated=await (await request("notifications",undefined,customer,undefined,"GET")).json();
  assert.ok(updated.alerts.every(n=>n.read));
  assert.equal((await advance("cancelled")).status,409);
});

test("device alerts reject unrelated hosts, dispatch once and unsubscribe",async t=>{
  const sent=[];
  t.mock.method(webPush,"sendNotification",async (device,message)=>sent.push(JSON.parse(message)));
  const device={endpoint:"https://fcm.googleapis.com/fcm/send/fixture",p256dh:vapid.publicKey,auth:crypto.randomBytes(16).toString("base64url")};
  assert.equal((await request("notifications/subscribe",{...device,endpoint:"https://example.test/send"})).status,400);
  assert.equal((await request("notifications/subscribe",device)).status,200);
  await request("menu/1",{stockCount:2},admin,undefined,"PATCH");
  const order=await (await request("orders",cart)).json();
  await require("../operations").deliver();
  await require("../operations").deliver();
  assert.deepEqual(sent.map(n=>n.message),["Order received"]);
  assert.equal((await request("notifications/unsubscribe",{endpoint:device.endpoint})).status,200);
  await request("orders/"+order.id+"/cancel",{});
  await require("../operations").deliver();
  assert.equal(sent.length,1);
});

test("application review, scoped GPS and immediate vendor revocation", async t => {
  const read=async (path,cookie=customer)=>(await request(path,undefined,cookie,undefined,"GET")).json();
  const stop=(await read("routes")).stops[0];
  const body={business:"New Kitchen",phone:"9876543210",registration:"TEST-01",stopId:stop.id};
  const application=await (await request("vendor-application",body)).json();
  assert.equal(application.status,"pending");
  assert.equal((await request("vendor-application",body)).status,409);
  assert.equal((await request("auth/vendor-session",{})).status,403);
  const review="vendor-applications/"+application.id;
  assert.equal((await request(review,{decision:"approved"})).status,403);
  const decision=await (await request(review,{decision:"approved"},admin)).json();
  assert.equal(decision.status,"approved");
  assert.equal((await request(review,{decision:"approved"},admin)).status,409);
  const vendor=(await request("auth/vendor-session",{})).headers.get("set-cookie").split(";")[0];
  const providerId=decision.providerId;
  const point={providerId,lat:12.956,lng:77.615,timestamp:Date.now(),accuracy:10};
  assert.equal((await request("gps",point,vendor)).status,409);
  assert.equal((await request("providers/"+providerId,{isAvailable:true,status:"Serving"},vendor,undefined,"PATCH")).status,200);
  assert.equal((await request("gps",{...point,providerId:"prov-truck-1"},vendor)).status,403);
  assert.equal((await request("gps",{...point,lat:91},vendor)).status,400);
  assert.equal((await request("gps",point,vendor)).status,200);
  const locate=async ()=>(await read("location",vendor)).providers.find(p=>p.id===providerId);
  assert.equal((await locate()).lat,point.lat);
  const now=Date.now();
  const clock=t.mock.method(Date,"now",()=>now+91000);
  try { assert.equal((await locate()).gpsAt,undefined); } finally {clock.mock.restore();}
  assert.equal((await request("gps",{...point,timestamp:Date.now()},vendor)).status,200);
  assert.equal((await request("gps",{providerId,stop:true},vendor)).status,200);
  assert.equal((await locate()).gpsAt,undefined);
  assert.equal((await request(review,{decision:"revoked",reason:"Test"},admin)).status,200);
  assert.equal((await request("gps",point,vendor)).status,401);
});
