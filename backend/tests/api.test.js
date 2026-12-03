const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "refuelhub-test-"));
const dbFile = path.join(tmpDir, "test-refuelhub.db");
process.env.REFUELHUB_DB_FILE = dbFile;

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
});

test.after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("health endpoint serves the demo API", async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, "ok");
});

test("Haversine distance computes realistic Bengaluru hub separation", () => {
  const km = haversineKm(12.9757, 77.5929, 12.9698, 77.5935);
  assert.ok(km > 0.5 && km < 0.9, `Expected ~0.66 km, got ${km}`);
});

test("nearby discovery returns providers sorted by distance and validates location input", async () => {
  const res = await fetch(`${baseUrl}/api/providers/nearby?lat=12.9757&lng=77.5929&radiusKm=3`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.totalMatches >= 2);
  assert.equal(body.providers[0].id, "prov-truck-1");
  for (let i = 1; i < body.providers.length; i++) {
    assert.ok(body.providers[i].distanceKm >= body.providers[i - 1].distanceKm);
  }

  const invalidRes = await fetch(`${baseUrl}/api/providers/nearby?lat=95&lng=77.59`);
  assert.equal(invalidRes.status, 400);
});

test("route matching connects saved and custom routes and rejects malformed waypoints", async () => {
  const savedRes = await fetch(`${baseUrl}/api/routes/match`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ routeId: "route-kanteerava-lalbagh-10k", maxDetourKm: 1 })
  });
  assert.equal(savedRes.status, 200);
  const saved = await savedRes.json();
  assert.ok(saved.route.totalDistanceKm > 2.5);
  assert.ok(saved.matchedProviders.some(provider => provider.id === "prov-truck-1"));

  const customRes = await fetch(`${baseUrl}/api/routes/match`, {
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

  const invalidRes = await fetch(`${baseUrl}/api/routes/match`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ waypoints: [{ lat: 12.97, lng: 77.59 }] })
  });
  assert.equal(invalidRes.status, 400);
});

test("order checkout records commission, handoff fees, and vendor net earnings", async () => {
  const res = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customerName: "Demo API Runner",
      providerId: "prov-kitchen-4",
      fulfillmentMode: "route_handoff",
      items: ["Recovery Bowl (x1)"],
      subtotal: 200,
      deliveryFee: 25,
      total: 200,
      paymentStatus: "paid"
    })
  });
  assert.equal(res.status, 201);
  const order = await res.json();
  assert.equal(order.platformCommission, 26);
  assert.equal(order.vendorNetEarnings, 149);
  assert.equal(order.deliveryFee, 25);

  const statusRes = await fetch(`${baseUrl}/api/orders/${order.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "preparing" })
  });
  assert.equal(statusRes.status, 200);
  assert.equal((await statusRes.json()).status, "preparing");

  const modelRes = await fetch(`${baseUrl}/api/business-model`);
  const model = await modelRes.json();
  assert.ok(model.liveTotals.commissionRevenue > 0);
  assert.ok(model.liveTotals.deliveryFeeRevenue >= 25);
});

test("zero stock removes menu items from availability and restocking restores them", async () => {
  const zeroRes = await fetch(`${baseUrl}/api/menu/1`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stockCount: 0 })
  });
  assert.equal(zeroRes.status, 200);
  assert.equal((await zeroRes.json()).availability, "sold_out");

  const availableRes = await fetch(`${baseUrl}/api/menu?availableOnly=true`);
  const availableItems = await availableRes.json();
  assert.ok(!availableItems.some(item => item.id === 1));

  const restockRes = await fetch(`${baseUrl}/api/menu/1`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stockCount: 30 })
  });
  assert.equal(restockRes.status, 200);
  const restocked = await restockRes.json();
  assert.equal(restocked.availability, "available");
  assert.equal(restocked.stockCount, 30);
});

test("athlete pre-orders reserve vendor inventory and reject quantities that exceed stock", async () => {
  const beforeRes = await fetch(`${baseUrl}/api/menu`);
  const before = (await beforeRes.json()).find(item => item.id === 1);
  const res = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customerName: "Inventory Test Athlete",
      providerId: "prov-truck-1",
      type: "preorder",
      items: ["Protein Energy Ball (2 pcs) (x3)"],
      total: 147
    })
  });
  assert.equal(res.status, 201);

  const afterRes = await fetch(`${baseUrl}/api/menu`);
  const after = (await afterRes.json()).find(item => item.id === 1);
  assert.equal(after.stockCount, before.stockCount - 3);

  const overStockRes = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customerName: "Inventory Test Athlete",
      providerId: "prov-truck-1",
      type: "preorder",
      items: [`Protein Energy Ball (2 pcs) (x${after.stockCount + 1})`],
      total: 999
    })
  });
  assert.equal(overStockRes.status, 409);
});

test("subscription, athlete feedback, and route demand are stored in SQLite", async () => {
  const subscriptionRes = await fetch(`${baseUrl}/api/subscriptions/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Demo Validation Athlete",
      email: "validation@example.test",
      plan: "monthly"
    })
  });
  assert.equal(subscriptionRes.status, 201);

  const feedbackRes = await fetch(`${baseUrl}/api/feedback`, {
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

  const verifiedOrderRes = await fetch(`${baseUrl}/api/orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      customerName: "Demo Validation Athlete",
      providerId: "prov-truck-1",
      items: ["Electrolyte Mix (x1)"],
      total: 60
    })
  });
  assert.equal(verifiedOrderRes.status, 201);
  const verifiedOrder = await verifiedOrderRes.json();

  const invalidOrderFeedbackRes = await fetch(`${baseUrl}/api/feedback`, {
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

  const verifiedFeedbackRes = await fetch(`${baseUrl}/api/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      athleteName: "Demo Validation Athlete",
      rating: 5,
      comment: "This feedback is linked to my completed order.",
      orderId: verifiedOrder.id
    })
  });
  assert.equal(verifiedFeedbackRes.status, 201);
  const verifiedFeedback = await verifiedFeedbackRes.json();
  assert.equal(verifiedFeedback.verifiedOrder, true);
  assert.equal(verifiedFeedback.orderId, verifiedOrder.id);

  const routeRes = await fetch(`${baseUrl}/api/route-requests`, {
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

  const invalidRouteRequestRes = await fetch(`${baseUrl}/api/route-requests`, {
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

  const feedbackResAfter = await fetch(`${baseUrl}/api/feedback`);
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
