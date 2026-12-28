const { randomUUID } = require("node:crypto");
const store = require("./store");

function check(ok, message = "Check the required fields") {
  if (!ok) throw Object.assign(Error(message), {http:400});
}
function text(value, max = 120) {
  check(typeof value === "string" && value.trim() && value.length <= max);
  return value.trim();
}
function number(value, min = 0) {
  check(Number.isSafeInteger(value) && value >= min && value <= 1000000);
  return value;
}
function clock(day, time) {
  check(/^\d{4}-\d\d-\d\d$/.test(day) && /^([01]\d|2[0-3]):[0-5]\d$/.test(time));
  const ms = Date.parse(day+"T"+time+":00+05:30");
  check(Number.isFinite(ms) && new Date(ms+19800000).toISOString().slice(0,10) === day);
  return ms;
}
function available(state, session) {
  const p = state.providers.find(v => v.id === session.providerId);
  const item = state.menuItems.find(i => i.id === session.productId);
  if (!session.open || Date.now() >= session.cutoff || !p?.isAvailable || p.status === "Offline" ||
      p.name !== session.vendor || (p.commissionRate ?? 0.12) !== session.rate ||
      !item?.providerIds?.includes(p.id) || item.name !== session.product || item.availability === "sold_out") return 0;
  const held = state.orders.filter(o => o.pilotId === session.id && o.status !== "cancelled").length;
  return Math.max(0, Math.min(item.stockCount || 0,session.capacity-held));
}
function booking(state, req) {
  const b = req.body;
  if (b.pilotId === undefined) return;
  const pilot = state.pilot[0];
  const s = pilot?.sessions.find(x => x.id === b.pilotId);
  if (!s || req.user.role !== "customer" || !available(state,s) ||
      !pilot.joins.some(j => j.userId === req.user.id && j.version === pilot.profile.version) ||
      b.version !== pilot.profile.version || b.providerId !== s.providerId || b.expectedTotal !== s.price ||
      b.online || (b.fulfillmentMode && b.fulfillmentMode !== "hub_pickup") ||
      b.items.length !== 1 || b.items[0]?.id !== s.productId || b.items[0].quantity !== 1 ||
      state.orders.some(o => o.pilotId === s.id && o.userId === req.user.id && o.status !== "cancelled"))
    return {error:"Check your existing orders, pilot agreement and remaining slots. Refresh before retrying."};
  return s;
}
function update(p,state,user,b,admin) {
  if (!admin) {
    check(user.role === "customer");
    if (b.action === "join") {
      check(p.profile && b.version === p.profile.version && b.accept === true,"Review the current pilot notice first");
      check(["Club","Vendor","Gym","Direct"].includes(b.source));
      if (!p.joins.some(j => j.userId === user.id && j.version === b.version))
        p.joins.push({userId:user.id,source:b.source,version:b.version,at:Date.now()});
    } else {
      check(b.action === "ticket" && ["Privacy","Food safety","Order","Other"].includes(b.category));
      p.tickets.unshift({id:randomUUID(),userId:user.id,at:Date.now(),category:b.category,message:text(b.message,500)});
    }
    return;
  }
  if (b.action === "profile") {
    check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email));
    const profile = {operator:text(b.operator),address:text(b.address),officer:text(b.officer),
      phone:text(b.phone),email:text(b.email),notice:text(b.notice,900),version:randomUUID()};
    p.versions.push({...profile,at:Date.now(),by:user.id});
    p.profile = profile;
    for (const s of p.sessions) s.open = false;
  } else if (b.action === "lead") {
    check(["Prospect","Contacted","Tasting","Applied","Signed","Lost"].includes(b.stage));
    clock(b.follow,"00:00");
    const lead = b.id ? p.leads.find(l => l.id === b.id) : {id:randomUUID()};
    check(lead);
    Object.assign(lead,{business:text(b.business),channel:text(b.channel),stage:b.stage,next:text(b.next),follow:b.follow});
    if (!b.id) p.leads.unshift(lead);
  } else if (b.action === "schedule") {
    const vendor = state.providers.find(v => v.id === b.providerId);
    const item = state.menuItems.find(i => i.id === b.productId);
    check(vendor && item?.providerIds?.includes(vendor.id),"Choose an item listed by this provider");
    const cutoff = clock(b.day,b.start);
    check(cutoff > Date.now() && clock(b.day,b.end) > cutoff,"Choose a future pickup window in IST");
    check(/^\d{14}$/.test(b.licence),"Enter the seller's 14 digit FSSAI number");
    p.sessions.unshift({id:randomUUID(),open:false,providerId:vendor.id,vendor:vendor.name,productId:item.id,
      product:item.name,rate:vendor.commissionRate ?? 0.12,site:text(b.site),day:b.day,start:b.start,end:b.end,cutoff,
      capacity:number(b.capacity,1),price:number(b.price,1),cost:number(b.cost),fixed:number(b.fixed),
      seller:text(b.seller,300),licence:b.licence,food:text(b.food,500),reviews:[]});
  } else if (b.action === "release") {
    const s = p.sessions.find(x => x.id === b.id);
    check(s && typeof b.open === "boolean");
    if (b.open) {
      check(p.profile && b.reviewed === true && s.cutoff > Date.now(),"Save operator details and confirm all checks before opening");
      s.reviews.push({by:user.id,at:Date.now(),version:p.profile.version,evidence:text(b.evidence,300)});
    }
    s.open = b.open;
  } else {
    const t = p.tickets.find(x => x.id === b.id);
    check(b.action === "resolve" && t && !t.closed);
    Object.assign(t,{response:text(b.response,500),closed:Date.now(),by:user.id});
  }
}
function report(p,state) {
  const buyers = new Set(), repeat = new Set();
  const sessions = p.sessions.map(s => {
    const orders = state.orders.filter(o => o.pilotId === s.id);
    const paid = orders.filter(o => o.status === "completed" && o.paymentStatus === "paid");
    for (const o of paid) {
      if (buyers.has(o.userId)) repeat.add(o.userId);
      buyers.add(o.userId);
    }
    const sum = key => paid.reduce((n,o) => n+o[key],0);
    const unit = Math.round(s.price*s.rate)-s.cost;
    return {...s,available:available(state,s),booked:orders.length,cancelled:orders.filter(o => o.status === "cancelled").length,
      collected:paid.length,gmv:sum("total"),commission:sum("platformCommission"),payout:sum("vendorNetEarnings"),
      contribution:sum("platformCommission")-paid.length*s.cost-s.fixed,unit,
      breakEven:unit > 0 ? Math.ceil(s.fixed/unit) : null};
  });
  const joins = [...new Map(p.joins.map(j => [j.userId,j])).values()];
  return {profile:p.profile,leads:p.leads,tickets:p.tickets,sessions,joined:joins.length,buyers:buyers.size,repeat:repeat.size,
    sources:["Club","Vendor","Gym","Direct"].map(source => {
      const group = joins.filter(j => j.source === source);
      return {source,joined:group.length,buyers:group.filter(j => buyers.has(j.userId)).length};
    }),providers:state.providers.map(({id,name})=>({id,name})),
    products:state.menuItems.map(({id,name,providerIds})=>({id,name,providerIds}))};
}
function install(app) {
  for (const admin of [true,false]) for (const method of ["get","post"]) {
    app[method](admin ? "/api/launch" : "/api/pilot",async (req,res,next) => {
      try {
        if (admin && req.user?.role !== "admin") return res.sendStatus(403);
        res.set("Cache-Control","private, no-store");
        res.json(await store.run(["pilot","orders","providers","menuItems"],method === "post",state => {
          const p = state.pilot[0] ??= {id:"pilot",sessions:[],leads:[],versions:[],tickets:[],joins:[]};
          if (method === "post") update(p,state,req.user,req.body,admin);
          if (admin) return report(p,state);
          const uid = req.user?.id;
          return {profile:p.profile,joined:p.joins.some(j => j.userId === uid && j.version === p.profile?.version),
            tickets:p.tickets.filter(t => t.userId === uid).map(({by,userId,...t})=>t),
            sessions:p.sessions.filter(s => s.open && s.cutoff > Date.now()).map(s => {
              const {cost,fixed,rate,reviews,...offer} = s;
              return {...offer,available:available(state,s)};
            })};
        }));
      } catch (e) { if (e.http) res.status(e.http).json({error:e.message}); else next(e); }
    });
  }
}
module.exports = {install,booking};
