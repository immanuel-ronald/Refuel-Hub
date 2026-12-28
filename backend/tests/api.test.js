const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refuelhub-test-"));
const dbFile = path.join(tmpDir, "test-refuelhub.db");
process.env.REFUELHUB_DB_FILE = dbFile;
delete process.env.DATABASE_URL;
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
delete process.env.RAZORPAY_WEBHOOK_SECRET;

const password = require("node:crypto").randomUUID();
Object.assign(process.env, {
  NODE_ENV: "production", APP_ORIGIN: "https://test.example",
  ADMIN_EMAIL: "admin@example.test", ADMIN_PASSWORD: password,
  VENDOR_EMAIL: "vendor@example.test", VENDOR_PASSWORD: password, VENDOR_PROVIDER_ID: "prov-truck-1"
});
let admin, customer, vendor;
function request(url, options = {}, cookie = customer) {
  return fetch(url, { ...options, headers: { "X-Refuel-Request": "1", "Idempotency-Key": require("node:crypto").randomUUID(), Cookie: cookie || "", ...options.headers } });
}
function post(path, body, cookie) {
  return request(baseUrl + "/api/" + path, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body) }, cookie);
}
async function signIn(email, register = false) {
  const response = await post(register ? "auth/register" : "auth/login", { email, password, name: "Demo Validation Athlete" }, "");
  assert.equal(response.status, register ? 201 : 200);
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly; Secure; SameSite=Strict/);
  assert.equal((await response.json()).user.passwordHash, undefined);
  return cookie.split(";")[0];
}

const { createApp } = require("../server");
const { haversineKm, matchProvidersAlongRoute } = require("../geo");

let server;
let baseUrl;

test.before(async () => {
  await new Promise(resolve => {
    server = createApp().listen(0, "127.0.0.1", () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
  admin = await signIn(process.env.ADMIN_EMAIL);
  vendor = await signIn(process.env.VENDOR_EMAIL);
  customer = await signIn("validation@example.test", true);
});

test.after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("health endpoint serves the demo API", async () => {
  const res = await request(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, "ok");
});

test("Haversine distance computes realistic Bengaluru hub separation", () => {
  const km = haversineKm(12.9757, 77.5929, 12.9698, 77.5935);
  assert.ok(km > 0.5 && km < 0.9, `Expected ~0.66 km, got ${km}`);
});

test("nearby discovery returns providers sorted by distance and validates location input", async () => {
  const res = await request(`${baseUrl}/api/providers/nearby?lat=12.9757&lng=77.5929&radiusKm=3`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.totalMatches >= 2);
  assert.equal(body.providers[0].id, "prov-truck-1");
  for (let i = 1; i < body.providers.length; i++) {
    assert.ok(body.providers[i].distanceKm >= body.providers[i - 1].distanceKm);
  }

  const invalidRes = await request(`${baseUrl}/api/providers/nearby?lat=95&lng=77.59`);
  assert.equal(invalidRes.status, 400);
});

test("route matching connects saved and custom routes and rejects malformed waypoints", async () => {
  const savedRes = await request(`${baseUrl}/api/routes/match`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ routeId: "route-kanteerava-lalbagh-10k", maxDetourKm: 1 })
  });
  assert.equal(savedRes.status, 200);
  const saved = await savedRes.json();
  assert.ok(saved.route.totalDistanceKm > 2.5);
  assert.ok(saved.matchedProviders.some(provider => provider.id === "prov-truck-1"));

  const customRes = await request(`${baseUrl}/api/routes/match`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      originLat: 12.9817,
      originLng: 77.6285,
      destLat: 12.9784,
      destLng: 77.6408,
      maxDetourKm: 0.5
    })
  });
  assert.equal(customRes.status, 200);
  const custom = await customRes.json();
  assert.ok(custom.matchedProviders.some(provider => provider.id === "prov-van-2"));

  const invalidRes = await request(`${baseUrl}/api/routes/match`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ waypoints: [{ lat: 12.97, lng: 77.59 }] })
  });
  assert.equal(invalidRes.status, 400);
});

test("order checkout records commission, handoff fees, and vendor net earnings", async () => {
  const res = await request(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customerName: "Demo API Runner",
      providerId: "prov-truck-1",
      fulfillmentMode: "route_handoff",
      items: [{ id: 1, quantity: 3 }],
      subtotal: 200,
      deliveryFee: 25,
      total: 200,
      paymentStatus: "paid"
    })
  });
  assert.equal(res.status, 201);
  const order = await res.json();
  assert.equal(order.platformCommission, 18);
  assert.equal(order.vendorNetEarnings, 129);
  assert.equal(order.deliveryFee, 25);
  assert.equal(order.total, 172);
  assert.equal(order.paymentStatus, "unpaid");
  assert.equal(order.customerName, "Demo Validation Athlete");

  const statusRes = await request(`${baseUrl}/api/orders/${order.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "preparing" })
  }, vendor);
  assert.equal(statusRes.status, 200);
  assert.equal((await statusRes.json()).status, "preparing");

  const collection = await post("orders/" + order.id + "/collect", {}, vendor);
  assert.equal(collection.status, 200);
  const modelRes = await request(`${baseUrl}/api/business-model`, {}, admin);
  const model = await modelRes.json();
  assert.ok(model.liveTotals.commissionRevenue > 0);
  assert.ok(model.liveTotals.deliveryFeeRevenue >= 25);
});

test("zero stock removes menu items from availability and restocking restores them", async () => {
  const zeroRes = await request(`${baseUrl}/api/menu/1`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stockCount: 0 })
  }, admin);
  assert.equal(zeroRes.status, 200);
  assert.equal((await zeroRes.json()).availability, "sold_out");

  const availableRes = await request(`${baseUrl}/api/menu?availableOnly=true`);
  const availableItems = await availableRes.json();
  assert.ok(!availableItems.some(item => item.id === 1));

  const restockRes = await request(`${baseUrl}/api/menu/1`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stockCount: 30 })
  }, admin);
  assert.equal(restockRes.status, 200);
  const restocked = await restockRes.json();
  assert.equal(restocked.availability, "available");
  assert.equal(restocked.stockCount, 30);
});

test("athlete pre-orders reserve vendor inventory and reject quantities that exceed stock", async () => {
  const beforeRes = await request(`${baseUrl}/api/menu`);
  const before = (await beforeRes.json()).find(item => item.id === 1);
  const res = await request(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customerName: "Inventory Test Athlete",
      providerId: "prov-truck-1",
      type: "preorder",
      items: [{ id: 1, quantity: 3 }],
      total: 147
    })
  });
  assert.equal(res.status, 201);

  const afterRes = await request(`${baseUrl}/api/menu`);
  const after = (await afterRes.json()).find(item => item.id === 1);
  assert.equal(after.stockCount, before.stockCount - 3);

  const overStockRes = await request(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customerName: "Inventory Test Athlete",
      providerId: "prov-truck-1",
      type: "preorder",
      items: [{ id: 1, quantity: after.stockCount + 1 }],
      total: 999
    })
  });
  assert.equal(overStockRes.status, 409);
});

test("simulated subscriptions are blocked, athlete feedback, and route demand are stored in SQLite", async () => {
  const subscriptionRes = await request(`${baseUrl}/api/subscriptions/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Demo Validation Athlete",
      email: "validation@example.test",
      plan: "monthly"
    })
  });
  assert.equal(subscriptionRes.status, 403);

  const feedbackRes = await request(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      athleteName: "Demo Validation Athlete",
      activity: "Runner",
      routeOrStop: "Cubbon Park Main Gate",
      rating: 5,
      comment: "The post-run pickup was ready on arrival.",
      willingnessToPay: "₹150-₹250/session"
    })
  });
  assert.equal(feedbackRes.status, 201);
  const feedback = await feedbackRes.json();
  assert.equal(feedback.verifiedOrder, false);

  const verifiedOrderRes = await request(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customerName: "Demo Validation Athlete",
      providerId: "prov-truck-1",
      items: [{ id: 1, quantity: 1 }],
      total: 60
    })
  });
  assert.equal(verifiedOrderRes.status, 201);
  const verifiedOrder = await verifiedOrderRes.json();

  const invalidOrderFeedbackRes = await request(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      athleteName: "Demo Validation Athlete",
      rating: 5,
      comment: "Order verification must validate ownership.",
      orderId: "not-this-athletes-order"
    })
  });
  assert.equal(invalidOrderFeedbackRes.status, 400);

  const verifiedFeedbackRes = await request(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      athleteName: "Demo Validation Athlete",
      rating: 5,
      comment: "This order is still pending.",
      orderId: verifiedOrder.id
    })
  });
  assert.equal(verifiedFeedbackRes.status, 201);
  const verifiedFeedback = await verifiedFeedbackRes.json();
  assert.equal(verifiedFeedback.verifiedOrder, false, "A pending order is not a verified pickup");
  assert.equal(verifiedFeedback.orderId, verifiedOrder.id);

  const routeRes = await request(`${baseUrl}/api/route-requests`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      athleteName: "Demo Validation Athlete",
      hubName: "Sankey Tank",
      routeName: "Sankey 5K Loop"
    })
  });
  assert.equal(routeRes.status, 201);
  const routeRequest = await routeRes.json();
  assert.ok(Number.isFinite(routeRequest.lat));
  assert.ok(Number.isFinite(routeRequest.lng));

  const invalidRouteRequestRes = await request(`${baseUrl}/api/route-requests`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      athleteName: "Demo Validation Athlete",
      hubName: "Invalid Coordinates",
      routeName: "Bad Route",
      lat: 95,
      lng: 77.59
    })
  });
  assert.equal(invalidRouteRequestRes.status, 400);

  const database = new DatabaseSync(dbFile);
  try {
    assert.ok(database.prepare("SELECT 1 FROM feedback WHERE id = ?").get(feedback.id));
    assert.ok(database.prepare("SELECT 1 FROM route_requests WHERE id = ?").get(routeRequest.id));
  } finally {
    database.close();
  }

  const feedbackResAfter = await request(`${baseUrl}/api/feedback`);
  const validationData = await feedbackResAfter.json();
  assert.ok(validationData.summary.totalResponses >= 6);
  assert.ok(validationData.routeRequests.some(item => item.id === routeRequest.id));
});

test("route matching helper includes vendors directly on the route", () => {
  const result = matchProvidersAlongRoute(
    [{ id: "p1", name: "Exact Stop", lat: 12.97, lng: 77.59, status: "Open" }],
    [],
    {
      waypoints: [
        { lat: 12.97, lng: 77.59, label: "Start" },
        { lat: 12.98, lng: 77.6, label: "End" }
      ],
      maxDetourKm: 0.5
    }
  );
  assert.equal(result.matchedProviders.length, 1);
  assert.equal(result.matchedProviders[0].detourKm, 0);
});

test("anonymous and customer requests cannot administer the API", async () => {
  for (const path of ["orders", "members", "analytics", "partners", "chat"]) {
    const url = baseUrl + "/api/" + path;
    assert.equal((await request(url, {}, "")).status, 401);
    if (path !== "orders") assert.equal((await request(url)).status, 403);
    assert.equal((await request(url, {}, admin)).status, 200);
  }
  assert.equal((await post("auth/register", { role: "vendor", name: "Test", email: "staff@example.test", password })).status, 400);
  assert.equal((await post("auth/register", { name: "Test", email: "staff@example.test", password: "short" })).status, 400);
  assert.equal((await post("payments/verify", { paymentStatus: "paid" })).status, 403);
  assert.equal((await request(baseUrl + "/api/menu/1", {method:"PATCH"})).status, 403);
  assert.equal((await request(baseUrl + "/api/providers/prov-van-2", {method:"PATCH"}, vendor)).status, 403);
  const stats = await (await request(baseUrl + "/api/stats")).json();
  assert.equal(stats.totalGMV, undefined);
});

test("same-name users have separate orders, feedback and revocable sessions", async () => {
  const other = await signIn("other@example.test", true);
  const own = await (await request(baseUrl + "/api/orders")).json();
  assert.ok(own.length > 0);
  assert.deepEqual(await (await request(baseUrl + "/api/orders", {}, other)).json(), []);
  assert.equal((await post("feedback", { orderId: own[0].id, rating: 4, comment: "Test" }, other)).status, 400);
  const url = baseUrl + "/api/orders/" + own[0].id;
  const patch = { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({status:"ready",total:1}) };
  assert.equal((await request(url, patch, other)).status, 403);
  assert.equal((await request(url, patch, vendor)).status, 400);
  const second = await post("orders", {providerId:"prov-van-2",items:[{id:1,quantity:1}]}, other);
  assert.equal(second.status, 201);
  const secondId = (await second.json()).id;
  assert.equal((await request(baseUrl + "/api/orders/" + secondId, patch, vendor)).status, 403);
  assert.ok((await (await request(baseUrl + "/api/orders", {}, vendor)).json()).every(o => o.providerId === "prov-truck-1"));
  assert.equal((await post("auth/logout", {}, other)).status, 204);
  assert.equal((await request(baseUrl + "/api/orders", {}, other)).status, 401);
  const session = await signIn("other@example.test");
  assert.notEqual(session, other);
  const db = new DatabaseSync(dbFile);
  try {
    const rows = db.prepare("SELECT data FROM users").all().map(r => JSON.parse(r.data));
    assert.equal(rows.length, 2);
    assert.ok(rows.every(u => !u.password && !u.passwordHash.includes(password)));
    assert.notEqual(rows[0].passwordHash, rows[1].passwordHash);
  } finally { db.close(); }
});

test("invalid carts, origins and oversized writes are rejected", async () => {
  for (const quantity of [-1, 0, 1.5, "1"]) {
    assert.equal((await post("orders", {providerId:"prov-truck-1",items:[{id:1,quantity}]})).status, 400);
  }
  assert.equal((await post("orders", {providerId:"prov-truck-1",items:[{id:1,quantity:1}],expectedTotal:1})).status, 409);
  const url = baseUrl + "/api/auth/logout";
  assert.equal((await request(url, {method:"POST",headers:{Origin:"https://wrong.example"}})).status, 403);
  assert.equal((await fetch(url, {method:"POST",headers:{Cookie:customer}})).status, 403);
  assert.equal((await post("feedback", {comment:"x".repeat(34000)})).status, 413);
  assert.equal((await request(baseUrl + "/api/orders")).status, 200);
});

test("session expires after eight hours", async t => {
  const now = Date.now();
  const clock = t.mock.method(Date, "now", () => now + 8 * 3600000 + 1);
  try {
    assert.equal((await request(baseUrl + "/api/orders")).status, 401);
    assert.deepEqual(await (await request(baseUrl + "/api/auth/session")).json(), { user: null });
  } finally { clock.mock.restore(); }
});

test("legacy staff credentials are disabled on database upgrade", () => {
  const database = new DatabaseSync(dbFile);
  try {
    database.prepare("INSERT INTO users (id, data) VALUES (?, ?)").run("legacy",
      JSON.stringify({ id: "legacy", role: "vendor", password: "old", passwordHash: "old" }));
  } finally { database.close(); }
  const data = require("../db").getDB();
  const legacy = data.users.find(u => u.id === "legacy");
  assert.equal(legacy.disabled, true);
  assert.equal(legacy.passwordHash, undefined);
  assert.equal(legacy.password, undefined);
  assert.equal(data.users.filter(u => u.authVersion === 2 && !u.disabled).length, 2);
});

test("menu availability, stops, provider stop and chat validation enforce constraints", async () => {
  assert.equal((await request(baseUrl + "/api/menu/1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stockCount: 0 })
  }, admin)).status, 200);
  assert.equal((await request(baseUrl + "/api/menu/1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ availability: "available" })
  }, admin)).status, 400);
  assert.equal((await request(baseUrl + "/api/menu/1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stockCount: 4 })
  }, admin)).status, 200);
  const lowItem = (await (await request(baseUrl + "/api/menu")).json()).find(i => i.id === 1);
  assert.equal(lowItem.availability, "low_stock");

  assert.equal((await post("routes/stops", { name: "Bad", lat: "", lng: "" }, admin)).status, 400);
  assert.equal((await post("routes/stops", { name: "Bad", lat: 95, lng: 77 }, admin)).status, 400);
  assert.equal((await request(baseUrl + "/api/providers/prov-truck-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ activeStopId: "does-not-exist" })
  }, admin)).status, 400);

  const chatRes = await post("chat", { sender: "vendor", name: "Crew Test", text: "Ready at gate" }, admin);
  assert.equal(chatRes.status, 201);
  const msg = await chatRes.json();
  assert.equal(msg.sender, "vendor");
  assert.equal(msg.name, "Crew Test");
});

test("authentication requests are rate limited", async () => {
  let result;
  for (let i = 0; i < 16; i++) result = await post("auth/login", {});
  assert.equal(result.status, 429);
});
