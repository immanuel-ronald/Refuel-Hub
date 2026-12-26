const crypto = require("node:crypto");
const express = require("express");
const store = require("./store");
const { RAZORPAY_KEY_ID:key, RAZORPAY_KEY_SECRET:secret, RAZORPAY_WEBHOOK_SECRET:webhook } = process.env;
const enabled = Boolean(key && secret && webhook);
if ((key || secret || webhook) && (!enabled || secret === webhook ||
    (key.startsWith("rzp_live_") && (process.env.RAZORPAY_LIVE !== "true" || !process.env.DATABASE_URL || process.env.NODE_ENV !== "production")))) {
  throw Error("Check Razorpay credentials, distinct webhook secret and live-mode settings");
}
function fail(status, message) { throw Object.assign(new Error(message), { http:status }); }
function endpoint(fn) {
  return async (req,res,next) => {
    try { res.json(await fn(req)); }
    catch (e) { if (e.http) res.status(e.http).json({error:e.message}); else next(e); }
  };
}
function present(order) {
  const { requestKey,fingerprint,history,lines,gatewayOrder,gatewayPayment,eventIds,refundId,...result } = order;
  return result;
}
function attempt(req, orders) {
  const token = req.get("Idempotency-Key");
  if (!token || !/^[\w-]{12,100}$/.test(token)) return {code:400,error:"Idempotency-Key required"};
  const requestKey = req.user.id + ":" + token;
  const fingerprint = crypto.createHash("sha256").update(JSON.stringify(req.body)).digest("hex");
  const previous = orders.find(o => o.requestKey === requestKey);
  if (previous) return previous.fingerprint === fingerprint ? {previous} : {code:409,error:"Checkout key already used"};
  const online = req.body.online === true;
  if (online && (!enabled || req.user.role !== "customer")) return {code:400,error:"Online checkout unavailable"};
  return { requestKey, fingerprint, online };
}
function record(o, kind, actor) {
  (o.history ||= []).push({id:crypto.randomUUID(),kind,actor,createdAt:new Date().toISOString()});
}
function reserve(o, user) {
  if (o.online) {
    o.paymentMethod = "Razorpay";
    o.expiresAt = Date.now() + 15 * 60000;
  }
  record(o,"reserved",user.id);
}
function cancel(o, menu, actor) {
  if (o.status === "cancelled") return;
  if (o.status === "completed" || !o.lines?.length) fail(409,"Order cannot be cancelled automatically");
  if (o.paymentStatus === "paid" && !o.gatewayPayment) fail(409,"Reconcile collected payment first");
  for (const line of o.lines) {
    const item = menu.find(m => m.id === line.productId);
    if (!item) fail(409,"Missing inventory record");
    item.stockCount += line.quantity;
    item.availability = item.stockCount <= 5 ? "low_stock" : "available";
  }
  o.status = "cancelled";
  if (o.paymentStatus === "paid") o.paymentStatus = "refund_due";
  record(o,"cancelled",actor);
}
function owned(orders, req) {
  const order = orders.find(o => o.id === req.params.id);
  if (!order) fail(404,"Order not found");
  if ((req.user.role === "customer" && order.userId !== req.user.id) ||
      (req.user.role === "vendor" && order.providerId !== req.user.providerId)) fail(403,"Access denied");
  return order;
}
function change(req, work) {
  return store.run(["orders","menuItems"],true,({orders,menuItems}) => {
    const o = owned(orders,req);
    work(o,menuItems);
    return present(o);
  });
}
function validMac(body, signature, password) {
  return typeof signature === "string" && /^[a-f0-9]{64}$/.test(signature) &&
    crypto.timingSafeEqual(crypto.createHmac("sha256",password).update(body).digest(),Buffer.from(signature,"hex"));
}
async function gateway(path, body, refundKey) {
  if (!enabled) fail(503,"Razorpay is not configured");
  try {
    const response = await fetch("https://api.razorpay.com/v1/" + path, {
      method:body ? "POST" : "GET", redirect:"error", signal:AbortSignal.timeout(8000),
      headers: {Authorization:"Basic " + Buffer.from(key + ":" + secret).toString("base64"),
        "Content-Type":"application/json", ...(refundKey && {"X-Refund-Idempotency":refundKey})},
      body:body && JSON.stringify(body)
    });
    if (response.ok) return await response.json();
  } catch { /* Never expose provider payloads or credentials. */ }
  fail(502,"Gateway unavailable. Check order status before retrying.");
}
async function checkout(req) {
  const order = await store.run(["orders"],false,({orders}) => owned(orders,req));
  if (!order.online || order.status !== "pending" || order.paymentStatus !== "unpaid" ||
      order.expiresAt <= Date.now()) fail(409,"Checkout no longer available");
  const amount = order.total * 100;
  let id = order.gatewayOrder;
  if (!id) {
    const result = await gateway("orders",{amount,currency:"INR",receipt:order.id});
    if (!/^order_[a-zA-Z0-9]+$/.test(result.id) || result.amount !== amount || result.currency !== "INR")
      fail(502,"Invalid gateway order");
    id = await store.run(["orders"],true,({orders}) => {
      const o = owned(orders,req);
      if (o.status !== "pending" || o.expiresAt <= Date.now()) fail(409,"Reservation expired");
      if (!o.gatewayOrder) {
        o.gatewayOrder = result.id;
        record(o,"gateway_order",req.user.id);
      }
      return o.gatewayOrder;
    });
  }
  return { key, order_id:id, amount, currency:"INR", name:"RefuelHub" };
}
function capture(o, payment, menu) {
  if (!o.gatewayOrder || payment.order_id !== o.gatewayOrder || !/^pay_[a-zA-Z0-9]+$/.test(payment.id) ||
      payment.amount !== o.total * 100 || payment.currency !== "INR" ||
      payment.status !== "captured" || payment.captured !== true) fail(409,"Payment capture not confirmed");
  if (o.gatewayPayment && o.gatewayPayment !== payment.id) fail(409,"Payment conflict");
  if (o.gatewayPayment) return;
  if (o.expiresAt <= Date.now()) cancel(o,menu,"expiry");
  o.gatewayPayment = payment.id;
  o.paymentStatus = o.status === "cancelled" ? "refund_due" : "paid";
  record(o,"captured","razorpay");
}
async function verify(req) {
  const order = await store.run(["orders"],false,({orders}) => owned(orders,req));
  const {razorpay_payment_id:id,razorpay_order_id:remote,razorpay_signature:signature} = req.body;
  if (!enabled || !order.gatewayOrder || order.gatewayOrder !== remote || !/^pay_[a-zA-Z0-9]+$/.test(id) ||
      !validMac(order.gatewayOrder + "|" + id,signature,secret)) fail(400,"Invalid payment signature");
  const payment = await gateway("payments/" + id);
  if (payment.id !== id) fail(409,"Payment mismatch");
  return change(req,(o,menu) => capture(o,payment,menu));
}
function applyRefund(o, refund) {
  if (!o.gatewayPayment || refund.payment_id !== o.gatewayPayment || refund.amount !== o.total * 100 ||
      refund.currency !== "INR" || !/^rfnd_[a-zA-Z0-9]+$/.test(refund.id)) fail(409,"Refund mismatch");
  if (o.paymentStatus === "refunded") return;
  if (o.refundId && o.refundId !== refund.id) fail(409,"Refund conflict");
  o.refundId = refund.id;
  o.paymentStatus = refund.status === "processed" ? "refunded" :
    refund.status === "failed" ? "refund_failed" : "refund_pending";
  record(o,o.paymentStatus,"razorpay");
}
async function refund(req) {
  const o = await store.run(["orders"],false,({orders}) => owned(orders,req));
  if (o.paymentStatus === "refunded") return present(o);
  if (o.status !== "cancelled" || !o.gatewayPayment || !["refund_due","refund_pending"].includes(o.paymentStatus))
    fail(409,"No eligible refund");
  const result = o.refundId ? await gateway("refunds/" + o.refundId) :
    await gateway("payments/" + o.gatewayPayment + "/refund",
      {amount:o.total * 100,receipt:o.id,speed:"normal"},o.id.slice(4));
  return change(req,order => applyRefund(order,result));
}
function installWebhook(app) {
  app.post("/api/razorpay/webhook",express.raw({type:"application/json",limit:"128kb",inflate:false}),endpoint(async req => {
    const id = req.get("x-razorpay-event-id");
    if (!enabled || !id || id.length > 150 || !Buffer.isBuffer(req.body) ||
        !validMac(req.body,req.get("x-razorpay-signature"),webhook)) fail(400,"Invalid webhook");
    let event;
    try { event = JSON.parse(req.body); } catch { fail(400,"Invalid JSON"); }
    if (!["payment.captured","order.paid","refund.processed","refund.failed"].includes(event.event)) return {ignored:true};
    const isRefund = event.event.startsWith("refund.");
    const entity = event.payload?.[isRefund ? "refund" : "payment"]?.entity;
    if (!entity || !(isRefund ? entity.payment_id : entity.order_id)) fail(400,"Missing gateway reference");
    return store.run(["orders","menuItems"],true,({orders,menuItems}) => {
      const o = orders.find(row => isRefund ? row.gatewayPayment === entity.payment_id : row.gatewayOrder === entity.order_id);
      if (!o) fail(409,"Unknown payment reference");
      if (o.eventIds?.includes(id)) return {duplicate:true};
      if (isRefund) applyRefund(o,entity);
      else capture(o,entity,menuItems);
      (o.eventIds ||= []).push(id);
      return {accepted:true};
    });
  }));
}
async function expire() {
  return store.run(["orders","menuItems"],true,({orders,menuItems}) => {
    for (const o of orders) if (o.online && o.status === "pending" && o.paymentStatus === "unpaid" &&
        o.expiresAt <= Date.now()) cancel(o,menuItems,"expiry");
  });
}
function install(app) {
  app.post("/api/orders/:id/checkout",endpoint(checkout));
  app.post("/api/orders/:id/verify",endpoint(verify));
  app.post("/api/orders/:id/refund",endpoint(refund));
  app.post("/api/orders/:id/cancel",endpoint(req => change(req,(o,menu) => {
    if (!["pending","cancelled"].includes(o.status)) fail(409,"Contact the vendor after preparation starts");
    cancel(o,menu,req.user.id);
  })));
  app.post("/api/orders/:id/collect",endpoint(req => change(req,o => {
    if (o.online || o.status === "cancelled") fail(409,"Cannot collect this payment");
    if (o.paymentStatus === "paid") return;
    o.paymentStatus = "paid";
    record(o,"collected",req.user.id);
  })));
  app.patch("/api/orders/:id",endpoint(req => change(req,(o,menu) => {
    const {status} = req.body;
    if (Object.keys(req.body).length !== 1 || !["pending","preparing","ready","completed","cancelled"].includes(status))
      fail(400,"Invalid update");
    if (status === o.status) return;
    if (status === "cancelled") return cancel(o,menu,req.user.id);
    if ({pending:"preparing",preparing:"ready",ready:"completed"}[o.status] !== status ||
        ((o.online || status === "completed") && o.paymentStatus !== "paid")) fail(409,"Check payment and order sequence");
    o.status = status;
    record(o,status,req.user.id);
  })));
  app.delete("/api/orders/:id",(req,res) => res.status(405).json({error:"Cancel instead of deleting transaction records"}));
}
module.exports = {attempt,reserve,present,installWebhook,install,expire,enabled};
