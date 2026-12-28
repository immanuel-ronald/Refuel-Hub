const test = require("node:test");
const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const fs = require("node:fs");
const dir = fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(),"refuel-drill-"));
const password = randomUUID();
for (const key of Object.keys(process.env))
  if (/^(DATABASE_URL|RAZORPAY_|VAPID_|VENDOR_)/.test(key)) delete process.env[key];
if (process.env.REHEARSAL_DATABASE_URL) {
  const target = new URL(process.env.REHEARSAL_DATABASE_URL);
  assert.equal(target.hostname,"127.0.0.1");
  assert.equal(target.pathname,"/refuel_rehearsal");
  assert.equal(target.search,"");
  process.env.DATABASE_URL = target.href;
}
Object.assign(process.env,{NODE_ENV:"test",TRUST_PROXY:"0",ADMIN_EMAIL:"admin@example.test",ADMIN_PASSWORD:password,
  APP_ORIGIN:"http://localhost:3000",REFUELHUB_DB_FILE:dir+"/drill.db"});
const {app} = require("../server");
const store = require("../store");

test("pilot rehearsal from partner application to repeat pickup and reconciliation",async t=>{
  const server = app.listen(0,"127.0.0.1");
  await require("node:events").once(server,"listening");
  t.after(async ()=>{
    await new Promise(resolve=>server.close(resolve));
    await store.close();
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const origin="http://127.0.0.1:"+server.address().port;
  for (const endpoint of ["/livez","/readyz"]) assert.equal((await fetch(origin+endpoint)).status,200);
  // Four clients share one venue network and have separate cookie jars.
  function client() {
    let cookie="";
    return async (path,body,status=200,method=body?"POST":"GET",key=randomUUID())=>{
      const res=await fetch(origin+"/api/"+path,{method,headers:{Cookie:cookie,"X-Refuel-Request":"1",
        "Content-Type":"application/json","Idempotency-Key":key},body:JSON.stringify(body)});
      if (res.headers.has("set-cookie")) cookie=res.headers.get("set-cookie").split(";")[0];
      const raw=await res.text();
      assert.ok([status].flat().includes(res.status),method+" "+path+" "+res.status+" expected "+status);
      return res.headers.get("content-type")?.includes("json") ? JSON.parse(raw) : raw;
    };
  }
  const admin=client(),vendor=client(),buyers=[client(),client()];
  await admin("auth/login",{email:process.env.ADMIN_EMAIL,password});
  for (const [i,api] of [vendor,...buyers].entries())
    await api("auth/register",{email:randomUUID()+"@example.test",name:"Rehearsal "+i,password},201);
  const launch=body=>admin("launch",body);
  const lead=await launch({action:"lead",business:"Drill Kitchen",channel:"Club",stage:"Prospect",
    next:"Sample",follow:"2099-01-01"});
  const stop=(await vendor("routes")).stops[0];
  const application=await vendor("vendor-application",{business:"Drill Kitchen",phone:"9876543210",
    registration:"DRILL",stopId:stop.id});
  const review="vendor-applications/"+application.id;
  const {providerId}=await admin(review,{decision:"approved"});
  await launch({...lead.leads[0],action:"lead",stage:"Signed",next:"Check stock"});
  await vendor("auth/vendor-session",{});
  const toggle=isAvailable=>vendor("providers/"+providerId,{isAvailable,status:isAvailable?"Serving":"Offline"},200,"PATCH");
  await toggle(true);
  await vendor("gps",{providerId,lat:12.956,lng:77.615,timestamp:Date.now(),accuracy:10});
  const product=await admin("menu",{name:"Drill bowl",category:"Meals & Bowls",price:199,stockCount:3,
    protein:"15g",carbs:"35g",fat:"8g",calories:272,dietaryTags:[],providerIds:[providerId]},201);
  assert.equal(product.reviewCount,0);
  assert.equal(product.macroTag,"");
  assert.equal(product.prepTime,"");
  await admin("menu",{name:"No provider",price:100},400);
  const stock=async()=> (await admin("menu?providerId="+providerId)).find(i=>i.id===product.id).stockCount;
  const profile={action:"profile",operator:"Drill only",address:"Test",officer:"Operator",
    phone:"1234567890",email:"support@example.test",notice:"Test notice"};
  let version=(await launch(profile)).profile.version;
  const schedule=async(day,price)=>{
    const {sessions:[s]}=await launch({action:"schedule",providerId,productId:product.id,price,site:"Drill site",
      capacity:1,cost:6,fixed:10,day,start:"08:00",end:"09:00",seller:"Drill Kitchen",licence:"12345678901234",food:"Test only"});
    return s.id;
  };
  const publish=(id,open=true)=>launch({action:"release",id,open,reviewed:true,evidence:"Synthetic drill only"});
  const join=buyer=>buyer("pilot",{action:"join",source:"Club",version,accept:true});
  const cart=(pilotId,expectedTotal)=>({providerId,pilotId,version,expectedTotal,items:[{id:product.id,quantity:1}]});
  const first=await schedule("2099-01-01",179);
  await publish(first);
  await join(buyers[0]);
  const stale=cart(first,179);
  version=(await launch({...profile,notice:"Updated test notice"})).profile.version;
  assert.equal((await buyers[0]("pilot")).sessions.length,0);
  await publish(first);
  await buyers[0]("orders",stale,409);
  for (const b of buyers) await join(b);
  const order=cart(first,179);
  await toggle(false);
  await buyers[0]("orders",order,400);
  await toggle(true);
  await publish(first,false);
  await buyers[0]("orders",order,409);
  await publish(first);
  const key=randomUUID();
  const cancelled=await buyers[0]("orders",order,201,"POST",key);
  assert.equal((await buyers[0]("orders",order,200,"POST",key)).id,cancelled.id);
  assert.equal(await stock(),2);
  await vendor("orders/"+cancelled.id+"/collect",{},409);
  await buyers[0]("orders/"+cancelled.id+"/cancel",{});
  assert.equal(await stock(),3);
  const race=await Promise.all(buyers.map(b=>b("orders",order,[201,409])));
  assert.equal(race.filter(o=>o.id).length,1);
  const index=race.findIndex(o=>o.id);
  const winner=buyers[index],other=buyers[1-index];
  assert.equal(await stock(),2);
  async function fulfil(o) {
    const path="orders/"+o.id;
    assert.equal(o.providerId,providerId);
    assert.equal(o.pilotVersion,version);
    assert.ok((await vendor("orders")).some(row=>row.id===o.id));
    await other(path+"/pickup-code",{},403);
    for (const status of ["preparing","ready"]) await vendor(path,{status},200,"PATCH");
    const {code}=await winner(path+"/pickup-code",{});
    await vendor(path+"/pickup",{code},409);
    await vendor(path+"/collect",{});
    await vendor(path+"/pickup",{code});
    await vendor(path+"/pickup",{code},409);
    assert.ok((await winner("notifications")).alerts.some(a=>a.orderId===o.id && a.message==="Order collected"));
  }
  await fulfil(race[index]);
  const feedback={orderId:race[index].id,comment:"Drill",rating:4,providerId:"prov-truck-1"};
  const posted=await winner("feedback",feedback,201);
  assert.equal(posted.verifiedOrder,true);
  assert.equal(posted.providerId,providerId);
  await winner("feedback",feedback,409);
  const rate="menu/"+product.id+"/rate";
  await other(rate,{rating:5},409);
  assert.equal((await winner(rate,{rating:4})).rating,4);
  await winner(rate,{rating:5},409);
  const second=await schedule("2099-01-02",199);
  await publish(second);
  await fulfil(await winner("orders",cart(second,199),201));
  const {tickets:[ticket]}=await winner("pilot",{action:"ticket",category:"Order",message:"Check receipt"});
  assert.equal((await other("pilot")).tickets.length,0);
  await launch({action:"resolve",id:ticket.id,response:"Checked"});
  assert.equal((await winner("pilot")).tickets[0].response,"Checked");
  const result=await launch();
  assert.deepEqual([result.joined,result.buyers,result.repeat],[2,1,1]);
  const sum=k=>result.sessions.reduce((n,s)=>n+s[k],0);
  assert.deepEqual(["booked","cancelled","collected","gmv","commission","payout","contribution"].map(sum),
    [3,1,2,378,57,321,25]);
  assert.equal(await stock(),1);
  await admin(review,{decision:"revoked",reason:"End of exercise"});
  await vendor("orders",undefined,401);
  // A single account remains bounded, even on the shared connection.
  let limited=false;
  for (let n=0;n<61 && !limited;n++) {
    const res=await other("pilot",{action:"invalid"},[400,429]);
    limited=res.error.includes("Too many requests");
  }
  assert.ok(limited);
  await admin("launch",{action:"invalid"},400);
  console.log("Reconciled 2 paid pickups, 1 cancellation, INR 378 sales, INR 321 vendor, INR 57 commission, INR 25 modelled contribution");
});
