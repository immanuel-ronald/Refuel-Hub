const crypto = require("node:crypto");
const push = require("web-push");
const store = require("./store");
const { VAPID_PUBLIC_KEY:publicKey, VAPID_PRIVATE_KEY:privateKey, VAPID_CONTACT:contact } = process.env;
if (publicKey || privateKey || contact) {
  if (!publicKey || !privateKey || !contact) throw Error("Configure all three VAPID variables");
  push.setVapidDetails(contact,publicKey,privateKey);
}

const positions = new Map();
function position(provider) {
  const point = positions.get(provider.id);
  if (!provider.isAvailable || !point || point.gpsAt <= Date.now()-90000) {
    positions.delete(provider.id);
    return provider;
  }
  return {...provider,...point};
}
function reject(status,message) { throw Object.assign(Error(message),{http:status}); }
function api(work) {
  return async (req,res,next) => {
    try { res.json(await work(req)); }
    catch (error) {
      if (error.http) return res.status(error.http).json({error:error.message});
      next(error);
    }
  };
}
function customer(req,users) {
  const account = users.find(u => u.id === req.user.id && !u.disabled);
  if (!account || req.user.role !== "customer") reject(403,"Customer account required");
  return account;
}
function text(value,max=80) {
  if (typeof value !== "string" || !value.trim() || value.length > max) reject(400,"Check application details");
  return value.trim();
}
function install(app) {
  app.post("/api/gps",api(async req => {
    const {providerId,lat,lng,accuracy,timestamp,stop} = req.body;
    if (req.user.role !== "admin" && providerId !== req.user.providerId) reject(403,"Wrong provider");
    if (stop === true) { positions.delete(providerId); return {sharing:false}; }
    if (![lat,lng,accuracy,timestamp].every(Number.isFinite) || Math.abs(lat)>90 || Math.abs(lng)>180 ||
        accuracy<=0 || accuracy>250 || timestamp<Date.now()-60000 || timestamp>Date.now()+10000)
      reject(400,"Waiting for a recent GPS fix within 250 metres");
    const provider = await store.run(["providers"],false,s=>s.providers.find(p=>p.id===providerId));
    if (!provider || !provider.isAvailable) reject(409,"Enable service before sharing GPS");
    if (timestamp <= (positions.get(providerId)?.gpsAt || 0)) reject(409,"Waiting for a newer GPS fix");
    positions.set(providerId,{lat,lng,accuracy:Math.ceil(accuracy),gpsAt:timestamp});
    return {sharing:true, timestamp};
  }));

  app.get("/api/vendor-application",api(req=>store.run(["users"],false,s=>customer(req,s.users).application || null)));
  app.post("/api/vendor-application",api(req=>store.run(["users","routeStops"],true,s=>{
    const u = customer(req,s.users);
    if (u.application && !["rejected","revoked"].includes(u.application.status)) reject(409,"Application already received");
    const {business,phone,stopId,registration} = req.body;
    const stop = s.routeStops.find(row=>row.id===stopId);
    if (!stop || typeof phone !== "string" || !/^[+0-9 ()-]{7,24}$/.test(phone)) reject(400,"Check the stop and phone number");
    u.application = {id:crypto.randomUUID(),business:text(business),phone,registration:text(registration,60),
      stopId,stopName:stop.name,status:"pending",submittedAt:Date.now()};
    return u.application;
  })));
  app.get("/api/vendor-applications",api(()=>store.run(["users"],false,s=>s.users
    .filter(u=>u.application).map(u=>({...u.application,applicant:u.name,email:u.email})))));
  app.post("/api/vendor-applications/:id",api(req=>store.run(["users","providers","routeStops"],true,s=>{
    const u=s.users.find(row=>row.application?.id===req.params.id);
    if (!u) reject(404,"Application not found");
    const a=u.application;
    const {decision,reason}=req.body;
    if (decision==="revoked" && a.status==="approved") {
      const provider=s.providers.find(p=>p.id===a.providerId);
      if (provider) Object.assign(provider,{status:"Offline",isAvailable:false});
      positions.delete(a.providerId);
    } else if (a.status==="pending" && decision==="approved") {
      const stop=s.routeStops.find(r=>r.id===a.stopId);
      if (!stop) reject(409,"Stop no longer exists");
      a.providerId="prov-"+crypto.randomUUID();
      s.providers.push({id:a.providerId,name:a.business,type:"Partner Kitchen",tagline:"Local nutrition partner",
        lat:stop.lat,lng:stop.lng,activeStopName:stop.name,activeStopId:stop.id,routeStopIds:[stop.id],
        status:"Offline",isAvailable:false,commissionRate:0.15,deliveryFee:25,operatingHours:stop.time || "",
        specialties:[],rating:0,reviewCount:0,prepTimeAvg:"",coldChainTemp:""});
    } else if (!(a.status==="pending" && decision==="rejected")) reject(409,"Invalid review decision");
    Object.assign(a,{status:decision,reason:decision==="approved" ? "" : text(reason,250),
      reviewedAt:Date.now(),reviewer:req.user.id});
    return a;
  })));

  app.get("/api/notifications",api(req=>store.run(["orders"],false,s=>{
    const alerts=s.orders.filter(o=>o.userId===req.user.id).flatMap(o=>(o.notices || []).map(n=>({
      id:n.id,orderId:o.id,message:n.message,at:n.at,read:Boolean(n.read)
    }))).sort((a,b)=>b.at-a.at);
    return {alerts:alerts.slice(0,50),publicKey:publicKey || null};
  })));
  app.post("/api/notifications/read",api(req=>store.run(["orders"],true,s=>{
    if (!Number.isFinite(req.body.through) || req.body.through>Date.now()) reject(400,"Invalid time");
    for (const o of s.orders) if (o.userId===req.user.id)
      for (const n of o.notices || []) if (n.at<=req.body.through) n.read=true;
    return {ok:true};
  })));
  app.post("/api/notifications/subscribe",api(req=>store.run(["users"],true,s=>{
    const u=customer(req,s.users);
    if (!publicKey) reject(503,"Push service not configured");
    const {endpoint,auth,p256dh}=req.body;
    let url;
    try { url=new URL(endpoint); } catch { reject(400,"Invalid subscription"); }
    if (url.protocol!=="https:" || url.port || url.username || url.password ||
        !/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(url.hostname) ||
        !/^[\w-]{22}$/.test(auth) || !/^[\w-]{87}$/.test(p256dh)) reject(400,"Unsupported push subscription");
    for (const user of s.users) user.devices=(user.devices || []).filter(d=>d.endpoint!==endpoint);
    u.devices=[...u.devices.slice(-3),{endpoint,keys:{auth,p256dh},since:Date.now()}];
    return {ok:true};
  })));
  app.post("/api/notifications/unsubscribe",api(req=>store.run(["users"],true,s=>{
    const u=customer(req,s.users);
    u.devices=(u.devices || []).filter(d=>d.endpoint!==req.body.endpoint);
    return {ok:true};
  })));
}

let sending=false;
async function deliver() {
  if (sending || !publicKey) return;
  sending=true;
  try {
    const jobs=await store.run(["users","orders"],false,s=>{
      const devices=new Map(s.users.filter(u=>!u.disabled).map(u=>[u.id,u.devices || []]));
      const queue=[];
      for (const o of s.orders) for (const n of o.notices || []) {
        if (n.read || n.at<Date.now()-3600000) continue;
        for (const device of devices.get(o.userId) || []) {
          const key=crypto.createHash("sha256").update(device.endpoint).digest("hex");
          if (n.at>=device.since && !n.sent?.includes(key)) queue.push({device,key,id:n.id,user:o.userId,message:n.message});
        }
      }
      return queue.slice(0,30);
    });
    for (const job of jobs) {
      let expired=false;
      try {
        await push.sendNotification(job.device,JSON.stringify({message:job.message,id:job.id}),{TTL:300,timeout:5000});
      } catch (e) {
        if (![404,410].includes(e.statusCode)) continue;
        expired=true;
      }
      await store.run(["users","orders"],true,s=>{
        const u=s.users.find(row=>row.id===job.user);
        if (expired && u) u.devices=(u.devices || []).filter(d=>d.endpoint!==job.device.endpoint);
        for (const o of s.orders) {
          const n=o.notices?.find(row=>row.id===job.id);
          if (n) (n.sent ||= []).push(job.key);
        }
      });
    }
  } finally { sending=false; }
}
function start() {
  setInterval(()=>{
    for (const [id,p] of positions) if (p.gpsAt<=Date.now()-90000) positions.delete(id);
    deliver().catch(()=>console.error("Notification delivery failed"));
  },15000).unref();
}
module.exports={install,position,start,deliver};
