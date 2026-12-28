const express = require("express");
const { installSecurity } = require("./security");
const path = require("path");
const fs = require("fs");
const { v4: uuidv4 } = require("uuid");
const store = require("./store");
const checkout = require("./checkout");
const operations = require("./operations");

const app = express();
const manageShutdown = require("./runtime").install(app, store);


const SUBSCRIPTION_PLANS = {
  weekly: {
    id: "weekly",
    name: "RefuelPass Weekly",
    price: 399,
    durationDays: 7,
    routeDeliveryFeeWaived: true,
    shakeDiscountPct: 5,
    perks: ["Free route-side handoff", "5% off recovery shakes", "Streak multiplier (5th run free)"]
  },
  monthly: {
    id: "monthly",
    name: "RefuelPass Monthly Pro",
    price: 1499,
    durationDays: 30,
    routeDeliveryFeeWaived: true,
    shakeDiscountPct: 10,
    perks: ["Free route-side handoff on all orders", "10% off all shakes & macro bowls", "Priority prep queue", "5th run free shake"]
  }
};

checkout.installWebhook(app);
installSecurity(app, store);
checkout.install(app);
operations.install(app);
const pilot = require("./pilot");
pilot.install(app);

// Run synchronous domain handlers against a private transaction snapshot.
// Return a response only after the database has committed successfully.
function endpoint(keys, handler) {
  return async (req, res, next) => {
    try {
      const write = !["GET", "HEAD"].includes(req.method) && req.path !== "/api/routes/match";
      const result = await store.run(keys, write, state => {
        const reply = {
          code: 200,
          status(code) { this.code = code; return this; },
          sendStatus(code) { this.status(code).json({error:"Invalid request"}); },
          json(body) { this.body = body; }
        };
        if (state.providers && (!write || req.path === "/api/routes/match")) {
          state.providers = state.providers.map(operations.position);
          const truck = state.providers.find(p => p.id === "prov-truck-1");
          if (state.location && truck?.gpsAt) Object.assign(state.location, {
            lat:truck.lat, lng:truck.lng, gpsAt:truck.gpsAt, accuracy:truck.accuracy
          });
        }
        handler(req, reply, state);
        return {code:reply.code, body:reply.body, rejected:reply.code >= 400};
      });
      res.status(result.code).json(result.body);
    } catch (error) { next(error); }
  };
}

function isRevenue(order) {
  return order.paymentStatus === "paid" && order.status !== "cancelled";
}

function fields(body, keys) {
  return Object.fromEntries(keys.filter(key => Object.hasOwn(body, key)).map(key => [key, body[key]]));
}

// ── GEO & ROUTE MATCHING HELPERS ──────────────────────────────────────────

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function projectToKmXY(lat, lng, refLat) {
  const ky = 110.574;
  const kx = 111.320 * Math.cos(toRad(refLat));
  return { x: lng * kx, y: lat * ky };
}

function pointToSegmentMetrics(pLat, pLng, aLat, aLng, bLat, bLng) {
  const refLat = (aLat + bLat) / 2;
  const P = projectToKmXY(pLat, pLng, refLat);
  const A = projectToKmXY(aLat, aLng, refLat);
  const B = projectToKmXY(bLat, bLng, refLat);

  const abX = B.x - A.x;
  const abY = B.y - A.y;
  const abLenSq = abX * abX + abY * abY;

  let t = 0;
  if (abLenSq > 1e-9) {
    t = ((P.x - A.x) * abX + (P.y - A.y) * abY) / abLenSq;
    t = Math.max(0, Math.min(1, t));
  }

  const projX = A.x + t * abX;
  const projY = A.y + t * abY;
  const dx = P.x - projX;
  const dy = P.y - projY;
  const distKm = Math.sqrt(dx * dx + dy * dy);

  const nearestLat = aLat + t * (bLat - aLat);
  const nearestLng = aLng + t * (bLng - aLng);
  const segLenKm = haversineKm(aLat, aLng, bLat, bLng);

  return { distKm, t, segLenKm, nearestLat, nearestLng };
}

function pointToPolylineMetrics(pLat, pLng, waypoints) {
  if (!Array.isArray(waypoints) || waypoints.length === 0) {
    return { minDetourKm: 999, routeDistanceAtNearestKm: 0, totalRouteKm: 0, progressPct: 0, nearestLat: pLat, nearestLng: pLng };
  }
  if (waypoints.length === 1) {
    const d = haversineKm(pLat, pLng, waypoints[0].lat, waypoints[0].lng);
    return { minDetourKm: d, routeDistanceAtNearestKm: 0, totalRouteKm: 0, progressPct: 0, nearestLat: waypoints[0].lat, nearestLng: waypoints[0].lng };
  }

  let totalRouteKm = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    totalRouteKm += haversineKm(waypoints[i].lat, waypoints[i].lng, waypoints[i + 1].lat, waypoints[i + 1].lng);
  }

  let cumulativeKm = 0;
  let best = {
    minDetourKm: Infinity,
    routeDistanceAtNearestKm: 0,
    nearestLat: waypoints[0].lat,
    nearestLng: waypoints[0].lng
  };

  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const seg = pointToSegmentMetrics(pLat, pLng, a.lat, a.lng, b.lat, b.lng);
    if (seg.distKm < best.minDetourKm) {
      best = {
        minDetourKm: seg.distKm,
        routeDistanceAtNearestKm: cumulativeKm + seg.t * seg.segLenKm,
        nearestLat: seg.nearestLat,
        nearestLng: seg.nearestLng
      };
    }
    cumulativeKm += seg.segLenKm;
  }

  const progressPct = totalRouteKm > 0 ? Math.round((best.routeDistanceAtNearestKm / totalRouteKm) * 100) : 0;
  return {
    minDetourKm: Number(best.minDetourKm.toFixed(2)),
    routeDistanceAtNearestKm: Number(best.routeDistanceAtNearestKm.toFixed(2)),
    totalRouteKm: Number(totalRouteKm.toFixed(2)),
    progressPct,
    nearestLat: best.nearestLat,
    nearestLng: best.nearestLng
  };
}

function enrichProvider(menuItems, provider, refLat = null, refLng = null) {
  const providerMenu = menuItems.filter(item => !item.providerIds || item.providerIds.includes(provider.id));
  const availableItems = providerMenu.filter(item => item.availability !== "sold_out" && Number(item.stockCount ?? 1) > 0);
  const base = {
    ...provider,
    menuCount: providerMenu.length,
    availableItemsCount: availableItems.length
  };
  if (Number.isFinite(refLat) && Number.isFinite(refLng)) {
    const distanceKm = Number(haversineKm(refLat, refLng, provider.lat, provider.lng).toFixed(2));
    return {
      ...base,
      distanceKm,
      walkEtaMin: Math.max(1, Math.round((distanceKm / 5) * 60)),
      runEtaMin: Math.max(1, Math.round((distanceKm / 10) * 60)),
      cycleEtaMin: Math.max(1, Math.round((distanceKm / 22) * 60))
    };
  }
  return base;
}

// ── HEALTH & AUTH ─────────────────────────────────────────────────────────

app.get("/api/health", endpoint(["providers","athleteRoutes","menuItems"], (req, res, state) => {
  const { providers, athleteRoutes, menuItems } = state;
  res.json({
    status: "ok",
    service: "RefuelHub API",
    providersCount: providers.length,
    menuCount: menuItems.length,
    routesCount: athleteRoutes.length
  });
}));

app.get("/api/location", endpoint(["location","routeStops","providers"], (req, res, state) => {
  const { location, routeStops, providers } = state;
  res.json({ location, routes: routeStops, providers });
}));

app.patch("/api/location", endpoint(["location","routeStops","providers"], (req, res, state) => {
  let { location, routeStops, providers } = state;
  location = { ...location, ...fields(req.body, ["status","activeStopId","activeStopName","lat","lng","coldChainTemp","weatherCondition"]), lastUpdated: new Date().toISOString() };
  if (req.body.activeStopId) {
    routeStops = routeStops.map(stop => ({ ...stop, active: stop.id === req.body.activeStopId }));
  }
  // Keep primary truck provider synchronized with /api/location
  const truckIdx = providers.findIndex(p => p.id === "prov-truck-1");
  if (truckIdx !== -1) {
    providers[truckIdx] = {
      ...providers[truckIdx],
      lat: location.lat,
      lng: location.lng,
      activeStopId: location.activeStopId,
      activeStopName: location.activeStopName,
      status: location.status,
      isAvailable: location.status !== "Offline" && location.status !== "Paused",
      coldChainTemp: location.coldChainTemp
    };
  }
  Object.assign(state, { location, routeStops });
  res.json({ success: true, location, providers });
}));

app.get("/api/providers", endpoint(["providers","menuItems"], (req, res, state) => {
  const { providers, menuItems } = state;
  const lat = req.query.lat !== undefined ? Number(req.query.lat) : null;
  const lng = req.query.lng !== undefined ? Number(req.query.lng) : null;
  const enriched = providers.map(p => enrichProvider(menuItems, p, lat, lng));
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    enriched.sort((a, b) => a.distanceKm - b.distanceKm);
  }
  res.json(enriched);
}));

app.get("/api/providers/nearby", endpoint(["location","routeStops","providers","menuItems"], (req, res, state) => {
  const { location, routeStops, providers, menuItems } = state;
  const lat = Number(req.query.lat ?? location.lat ?? 12.9757);
  const lng = Number(req.query.lng ?? location.lng ?? 77.5929);
  const radiusKm = Number(req.query.radiusKm ?? 5);
  const category = req.query.category ? String(req.query.category).toLowerCase() : "";
  const onlyAvailable = req.query.onlyAvailable === "true";

  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return res.status(400).json({ error: "Valid latitude and longitude coordinates are required" });
  }
  if (!Number.isFinite(radiusKm) || radiusKm < 0 || radiusKm > 100) {
    return res.status(400).json({ error: "Radius must be between 0 and 100 km" });
  }

  let results = providers.map(p => {
    const item = enrichProvider(menuItems, p, lat, lng);
    return {
      ...item,
      withinRadius: item.distanceKm <= radiusKm
    };
  });

  if (onlyAvailable) {
    results = results.filter(p => p.isAvailable && p.status !== "Offline");
  }
  if (category) {
    results = results.filter(p =>
      menuItems.some(m =>
        (!m.providerIds || m.providerIds.includes(p.id)) &&
        m.availability !== "sold_out" &&
        Number(m.stockCount ?? 1) > 0 &&
        (String(m.category || "").toLowerCase().includes(category) || (m.macroTag || "").toLowerCase().includes(category))
      )
    );
  }

  results.sort((a, b) => a.distanceKm - b.distanceKm);

  const nearbyStops = routeStops
    .map(s => ({
      ...s,
      distanceKm: Number(haversineKm(lat, lng, s.lat, s.lng).toFixed(2))
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);

  res.json({
    origin: { lat, lng },
    radiusKm,
    totalMatches: results.filter(r => r.withinRadius).length,
    providers: results,
    nearbyStops
  });
}));

app.patch("/api/providers/:id", endpoint(["location","routeStops","providers","menuItems"], (req, res, state) => {
  let { location, routeStops, providers, menuItems } = state;
  const idx = providers.findIndex(p => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Provider not found" });

  const updates = fields(req.body, ["activeStopId", "isAvailable", "status", "coldChainTemp", "prepTimeAvg"]);
  if (("isAvailable" in updates && typeof updates.isAvailable !== "boolean") ||
      Object.keys(updates).some(k => k !== "isAvailable" && typeof updates[k] !== "string")) return res.sendStatus(400);
  if (updates.activeStopId) {
    const stop = routeStops.find(s => s.id === updates.activeStopId);
    if (!stop) return res.status(400).json({ error: "Selected route stop was not found" });
    updates.activeStopName = stop.name;
    updates.lat = stop.lat;
    updates.lng = stop.lng;
  }

  providers[idx] = { ...providers[idx], ...updates };

  // Sync primary truck to /api/location
  if (providers[idx].id === "prov-truck-1") {
    location = {
      ...location,
      lat: providers[idx].lat,
      lng: providers[idx].lng,
      activeStopId: providers[idx].activeStopId,
      activeStopName: providers[idx].activeStopName,
      status: providers[idx].status,
      coldChainTemp: providers[idx].coldChainTemp || location.coldChainTemp,
      lastUpdated: new Date().toISOString()
    };
    routeStops = routeStops.map(s => ({ ...s, active: s.id === providers[idx].activeStopId }));
  }

  Object.assign(state, { location, routeStops });
  res.json(enrichProvider(menuItems, providers[idx]));
}));

app.get("/api/routes", endpoint(["routeStops","athleteRoutes"], (req, res, state) => {
  const { routeStops, athleteRoutes } = state;
  res.json({ routes: athleteRoutes, stops: routeStops });
}));

app.post("/api/routes/stops", endpoint(["routeStops"], (req, res, state) => {
  const { routeStops } = state;
  const { name, area, lat, lng, time, expectedFootfall } = req.body;
  const parsedLat = lat === "" || lat === null || lat === undefined ? NaN : Number(lat);
  const parsedLng = lng === "" || lng === null || lng === undefined ? NaN : Number(lng);
  if (typeof name !== "string" || !name.trim() ||
      !Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90 ||
      !Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
    return res.status(400).json({ error: "Stop name and valid lat/lng coordinates are required" });
  }
  const stop = {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24) + "-" + uuidv4().slice(0, 4),
    name: name.trim(),
    area: area || "Bengaluru",
    lat: parsedLat,
    lng: parsedLng,
    time: time || "06:00 AM - 08:30 AM",
    expectedFootfall: expectedFootfall || "80-120 athletes",
    baseFootfall: 100,
    active: false
  };
  routeStops.push(stop);
  res.status(201).json(stop);
}));

function handleRouteMatch(params, res, {athleteRoutes, providers, menuItems, routeStops, location}) {
  const maxDetourKm = Number(params.maxDetourKm ?? 1.5);
  if (!Number.isFinite(maxDetourKm) || maxDetourKm < 0 || maxDetourKm > 50) {
    return res.status(400).json({ error: "Maximum detour must be between 0 and 50 km" });
  }
  let routeObj = null;

  if (params.routeId) {
    routeObj = athleteRoutes.find(r => r.id === params.routeId);
    if (!routeObj) return res.status(404).json({ error: "Route not found" });
  } else if (Array.isArray(params.waypoints)) {
    if (params.waypoints.length < 2) {
      return res.status(400).json({ error: "At least 2 route waypoints are required" });
    }
    const invalidWaypoint = params.waypoints.some(point =>
      !Number.isFinite(Number(point.lat)) || Number(point.lat) < -90 || Number(point.lat) > 90 ||
      !Number.isFinite(Number(point.lng)) || Number(point.lng) < -180 || Number(point.lng) > 180
    );
    if (invalidWaypoint) {
      return res.status(400).json({ error: "Every route waypoint must have valid latitude and longitude coordinates" });
    }
    routeObj = {
      id: "custom-route",
      name: params.name || "Custom Athlete Route",
      activityType: params.activityType || "Running",
      popularTime: params.pickupWindow || "Morning Session",
      waypoints: params.waypoints.map(point => ({
        ...point,
        lat: Number(point.lat),
        lng: Number(point.lng)
      }))
    };
  } else if (["originLat", "originLng", "destLat", "destLng"].some(key => params[key] !== undefined)) {
    const coordinates = [params.originLat, params.originLng, params.destLat, params.destLng].map(Number);
    if (!coordinates.every(Number.isFinite) || coordinates[0] < -90 || coordinates[0] > 90 ||
      coordinates[2] < -90 || coordinates[2] > 90 || coordinates[1] < -180 ||
      coordinates[1] > 180 || coordinates[3] < -180 || coordinates[3] > 180) {
      return res.status(400).json({ error: "Valid origin and destination coordinates are required" });
    }
    routeObj = {
      id: "custom-od",
      name: params.name || "Custom Route Corridor",
      activityType: params.activityType || "Running",
      popularTime: params.pickupWindow || "Flexible",
      waypoints: [
        { name: params.originName || "Start Point", lat: coordinates[0], lng: coordinates[1] },
        { name: params.destName || "Finish Point", lat: coordinates[2], lng: coordinates[3] }
      ]
    };
  } else {
    routeObj = athleteRoutes[0];
  }
  if (!routeObj) return res.status(503).json({ error: "No routes are available for matching" });

  const waypoints = routeObj.waypoints || [];
  let computedLength = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    computedLength += haversineKm(waypoints[i].lat, waypoints[i].lng, waypoints[i + 1].lat, waypoints[i + 1].lng);
  }
  const totalDistanceKm = routeObj.distanceKm || Number(computedLength.toFixed(2));

  const evaluatedProviders = providers.map(provider => {
    const metrics = pointToPolylineMetrics(provider.lat, provider.lng, waypoints);
    const providerMenu = menuItems.filter(
      item => (!item.providerIds || item.providerIds.includes(provider.id)) &&
        item.availability !== "sold_out" && Number(item.stockCount ?? 1) > 0
    );
    const onRoute = metrics.minDetourKm <= maxDetourKm;
    const availabilityBonus = provider.isAvailable && provider.status !== "Offline" ? 25 : 0;
    const detourPenalty = metrics.minDetourKm * 18;
    const matchScore = Math.max(0, Math.min(100, Math.round(75 + availabilityBonus - detourPenalty + (provider.rating - 4.5) * 10)));

    let matchReason = "Beyond max detour threshold";
    if (onRoute) {
      if (metrics.minDetourKm <= 0.25) {
        matchReason = `Directly on your route at km ${metrics.routeDistanceAtNearestKm}`;
      } else {
        matchReason = `${metrics.minDetourKm} km detour near km ${metrics.routeDistanceAtNearestKm} (${metrics.progressPct}% mark)`;
      }
    }

    return {
      ...enrichProvider(menuItems, provider),
      detourKm: metrics.minDetourKm,
      routeKmMark: metrics.routeDistanceAtNearestKm,
      progressPct: metrics.progressPct,
      nearestRoutePoint: { lat: metrics.nearestLat, lng: metrics.nearestLng },
      onRoute,
      matchScore,
      matchReason,
      recommendedItems: providerMenu.slice(0, 3)
    };
  });

  evaluatedProviders.sort((a, b) => {
    if (a.onRoute !== b.onRoute) return a.onRoute ? -1 : 1;
    return a.detourKm - b.detourKm;
  });

  const stopsOnRoute = routeStops
    .map(stop => {
      const m = pointToPolylineMetrics(stop.lat, stop.lng, waypoints);
      return {
        ...stop,
        detourKm: m.minDetourKm,
        routeKmMark: m.routeDistanceAtNearestKm,
        progressPct: m.progressPct,
        onRoute: m.minDetourKm <= maxDetourKm
      };
    })
    .filter(s => s.onRoute)
    .sort((a, b) => a.routeKmMark - b.routeKmMark);

  res.json({
    route: { ...routeObj, totalDistanceKm },
    maxDetourKm,
    matchedCount: evaluatedProviders.filter(p => p.onRoute).length,
    matchedProviders: evaluatedProviders.filter(p => p.onRoute),
    allProvidersRanked: evaluatedProviders,
    stopsOnRoute
  });
}

app.post("/api/routes/match", endpoint(["location","routeStops","providers","athleteRoutes","menuItems"], (req, res, state) => {
  const { location, routeStops, providers, athleteRoutes, menuItems } = state;
  handleRouteMatch(req.body || {}, res, state);
}));
app.get("/api/routes/match", endpoint(["location","routeStops","providers","athleteRoutes","menuItems"], (req, res, state) => {
  const { location, routeStops, providers, athleteRoutes, menuItems } = state;
  handleRouteMatch(req.query || {}, res, state);
}));

// ── NUTRITION CATALOGUE & INVENTORY ───────────────────────────────────────

app.get("/api/menu", endpoint(["menuItems"], (req, res, state) => {
  const { menuItems } = state;
  let result = [...menuItems];
  if (req.query.providerId) {
    result = result.filter(item => !item.providerIds || item.providerIds.includes(req.query.providerId));
  }
  if (req.query.category && req.query.category !== "all") {
    result = result.filter(item => item.category === req.query.category);
  }
  if (req.query.dietary && req.query.dietary !== "all") {
    result = result.filter(item => Array.isArray(item.dietaryTags) && item.dietaryTags.includes(req.query.dietary));
  }
  if (req.query.availableOnly === "true") {
    result = result.filter(item => item.availability !== "sold_out" && Number(item.stockCount ?? 1) > 0);
  }
  if (req.query.search) {
    const q = String(req.query.search).toLowerCase();
    result = result.filter(item =>
      item.name.toLowerCase().includes(q) ||
      (item.macroTag || "").toLowerCase().includes(q) ||
      String(item.category || "").toLowerCase().includes(q)
    );
  }
  res.json(result);
}));

app.post("/api/menu", endpoint(["menuItems","providers"], (req, res, state) => {
  const { menuItems } = state;
  const { name, price, category, calories, protein, carbs, fat, macroTag, dietaryTags, prepTime, providerIds, icon, stockCount } = req.body;
  if (typeof name !== "string" || !name.trim() || Number(price) > 100000 || !Number.isSafeInteger(Number(price)) || Number(price) <= 0) {
    return res.status(400).json({ error: "Item name and valid price are required" });
  }
  if (!Array.isArray(providerIds) || !providerIds.length || providerIds.some(id=>!state.providers.some(p=>p.id===id)))
    return res.status(400).json({error:"Select a listed provider"});
  if (calories != null && calories !== "" && (!Number.isFinite(Number(calories)) || Number(calories)<0))
    return res.status(400).json({error:"Check calories"});
  const nextId = menuItems.reduce((max, i) => Math.max(max, Number(i.id) || 0), 0) + 1;
  const parsedStock = stockCount === undefined ? 20 : Number(stockCount);
  if (!Number.isSafeInteger(parsedStock) || parsedStock < 0) {
    return res.status(400).json({ error: "Stock count must be a non-negative number" });
  }
  const item = {
    id: nextId,
    icon: icon || "🥤",
    name: name.trim(),
    price: Number(price),
    category: category || "Protein Options & Shakes",
    macroTag: macroTag || "",
    dietaryTags: Array.isArray(dietaryTags) ? dietaryTags : [],
    calories: calories == null || calories === "" ? null : Number(calories),
    protein: protein || "",
    carbs: carbs || "",
    fat: fat || "",
    rating: 0,
    reviewCount: 0,
    prepTime: prepTime || "",
    popular: false,
    stockCount: parsedStock,
    availability: parsedStock === 0 ? "sold_out" : "available",
    providerIds
  };
  menuItems.push(item);
  res.status(201).json(item);
}));

app.patch("/api/menu/:id", endpoint(["menuItems"], (req, res, state) => {
  const { menuItems } = state;
  const index = menuItems.findIndex(item => String(item.id) === String(req.params.id));
  if (index === -1) return res.status(404).json({ error: "Menu item not found" });
  const updates = fields(req.body, ["price", "stockCount", "availability", "providerIds", "popular"]);
  if (("price" in updates && (!Number.isSafeInteger(updates.price) || updates.price <= 0 || updates.price > 100000)) ||
      ("availability" in updates && !["available", "low_stock", "sold_out"].includes(updates.availability)) ||
      ("providerIds" in updates && !Array.isArray(updates.providerIds))) return res.sendStatus(400);
  if (updates.stockCount !== undefined) {
    updates.stockCount = Number(updates.stockCount);
    if (!Number.isSafeInteger(updates.stockCount) || updates.stockCount < 0) {
      return res.status(400).json({ error: "Stock count must be a non-negative number" });
    }
    if (updates.stockCount === 0) updates.availability = "sold_out";
    else if (updates.availability === undefined) {
      updates.availability = updates.stockCount <= 5 ? "low_stock" : "available";
    }
  }
  const resultingStock = updates.stockCount !== undefined ? updates.stockCount : Number(menuItems[index].stockCount ?? 0);
  if (resultingStock === 0 && updates.availability && updates.availability !== "sold_out") {
    return res.status(400).json({ error: "Restock item before marking it available" });
  }
  menuItems[index] = { ...menuItems[index], ...updates };
  res.json(menuItems[index]);
}));

app.post("/api/menu/:id/rate", endpoint(["menuItems","orders"], (req, res, state) => {
  const { menuItems } = state;
  const index = menuItems.findIndex(item => String(item.id) === req.params.id);
  if (index === -1) return res.status(404).json({ error: "Menu item not found" });
  const rating = Number(req.body.rating);
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: "Rating must be between 1 and 5" });
  }
  const item = menuItems[index];
  const purchase = state.orders.find(o => o.userId === req.user.id && o.status === "completed" &&
    o.paymentStatus === "paid" && o.lines?.some(l => l.productId === item.id) && !o.ratedItems?.includes(item.id));
  if (!purchase) return res.status(409).json({error:"You can rate an item once per paid, collected order."});
  (purchase.ratedItems ||= []).push(item.id);
  const reviewCount = (item.reviewCount || 0) + 1;
  item.rating = Number(((((item.rating || 0) * (reviewCount - 1)) + rating) / reviewCount).toFixed(1));
  item.reviewCount = reviewCount;
  res.json(item);
}));

// ── BUSINESS MODEL & SUBSCRIPTIONS ────────────────────────────────────────

app.get("/api/business-model", endpoint(["providers","orders","members"], (req, res, state) => {
  const { providers, orders, members } = state;
  const paid = orders.filter(isRevenue);
  const gmvTotal = paid.reduce((s, o) => s + (o.total || 0), 0);
  const commissionRevenue = paid.reduce((s, o) => s + (o.platformCommission ?? Math.round((o.total || 0) * 0.12)), 0);
  const deliveryFeeRevenue = paid.reduce((s, o) => s + (o.deliveryFee || 0), 0);
  const activeMembers = members.filter(m => m.status === "active");
  const subscriptionMRR = activeMembers.reduce((s, m) => {
    if (m.plan === "monthly") return s + 1499;
    if (m.plan === "weekly") return s + 399 * 4;
    return s;
  }, 0);

  res.json({
    onlinePayments: checkout.enabled,
    commissionTiers: [
      { label: "RefuelHub Fleet Hubs", rate: "12%", description: "Co-branded mobile trucks & hydration vans" },
      { label: "Partner Kitchens & Pods", rate: "15%", description: "Third-party sports nutrition providers along routes" }
    ],
    fulfillmentPricing: {
      hub_pickup: { fee: 0, label: "Hub Pickup (Scheduled Stop)" },
      route_handoff: { fee: 25, label: "Route-Side Handoff (₹0 with RefuelPass)" }
    },
    subscriptionPlans: Object.values(SUBSCRIPTION_PLANS),
    liveTotals: req.user?.role !== "admin" ? undefined : {
      gmvTotal,
      commissionRevenue,
      deliveryFeeRevenue,
      subscriptionMRR,
      activeSubscribers: activeMembers.length
    }
  });
}));

app.get("/api/members/me", endpoint(["members"], (req, res, state) => {
  const { members } = state;
  res.json(members.find(m => m.userId === req.user.id) || null);
}));

app.get("/api/orders", endpoint(["orders"], (req, res, state) => {
  const { orders } = state;
  let result = orders.filter(order => req.user.role === "admin" ||
    (req.user.role === "vendor" ? order.providerId === req.user.providerId : order.userId === req.user.id));
  if (req.query.date) result = result.filter(order => order.date === req.query.date);
  if (req.query.providerId) result = result.filter(order => order.providerId === req.query.providerId);
  if (req.query.customerName) {
    result = result.filter(order =>
      String(order.customerName || "").toLowerCase() === String(req.query.customerName).toLowerCase()
    );
  }
  res.json(result.map(checkout.present));
}));

app.post("/api/orders", endpoint(["providers","menuItems","orders","members","pilot"], (req, res, state) => {
  const { providers, menuItems, orders, members } = state;
  const { items, providerId, fulfillmentMode = "hub_pickup" } = req.body;
  const customer = req.user.role === "customer";
  if (req.user.role === "vendor" && providerId !== req.user.providerId) return res.sendStatus(403);
  const provider = providers.find(p => p.id === providerId);
  if (!provider?.isAvailable || provider.status === "Offline" ||
      !["hub_pickup", "route_handoff"].includes(fulfillmentMode) ||
      !Array.isArray(items) || !items.length || items.length > 40 ||
      (!customer && (typeof req.body.customerName !== "string" || !req.body.customerName.trim())) ||
      ["pickupStop","pickupTime","groupName","date","time","phone"].some(k =>
        req.body[k] !== undefined && (typeof req.body[k] !== "string" || req.body[k].length > 120))) {
    return res.status(400).json({ error: "Check provider, cart and pickup details" });
  }
  const attempt = checkout.attempt(req, orders);
  if (attempt.previous) return res.json(checkout.present(attempt.previous));
  if (attempt.error) return res.status(attempt.code).json({ error: attempt.error });
  const offer = pilot.booking(state,req);
  if (offer?.error) return res.status(409).json(offer);
  const stockReservations = new Map();
  const lines = [];
  let subtotal = 0;
  for (const line of items) {
    const item = menuItems.find(m => m.id === line?.id);
    if (!item || !item.providerIds?.includes(providerId) || !Number.isInteger(line.quantity) ||
        line.quantity < 1 || line.quantity > 100 || !Number.isSafeInteger(item.price) || item.price <= 0) {
      return res.status(400).json({ error: "Invalid menu item, provider or quantity" });
    }
    const quantity = (stockReservations.get(item.id) || 0) + line.quantity;
    if (item.availability === "sold_out" || !Number.isInteger(item.stockCount) || quantity > item.stockCount) {
      return res.status(409).json({ error: item.name + " is unavailable in the requested quantity" });
    }
    stockReservations.set(item.id, quantity);
    subtotal += (offer?.price ?? item.price) * line.quantity;
    lines.push(item.name + " (x" + line.quantity + ")");
  }
  const pass = !offer && members.find(m => m.userId === req.user.id && m.status === "active" &&
    ["weekly","monthly"].includes(m.plan) && Date.parse(m.expiryDate || m.nextBillingDate) > Date.now());
  const discountAmount = pass ? Math.round(subtotal * SUBSCRIPTION_PLANS[pass.plan].shakeDiscountPct / 100) : 0;
  const deliveryFee = fulfillmentMode === "route_handoff" && !pass ? (provider.deliveryFee ?? 25) : 0;
  const total = subtotal - discountAmount + deliveryFee;
  if (req.body.expectedTotal !== undefined && req.body.expectedTotal !== total) {
    return res.status(409).json({ error: "Price changed. Refresh the cart before ordering." });
  }
  const commissionRate = provider.commissionRate ?? 0.12;
  const netFoodTotal = Math.max(0, total - deliveryFee);
  const platformCommission = Math.round(netFoodTotal * commissionRate);
  const vendorNetEarnings = Math.max(0, netFoodTotal - platformCommission);

  const order = {
    id: "ord-" + uuidv4(),
    ...attempt,
    lines: Array.from(stockReservations, ([productId,quantity]) => ({
      productId, quantity, price:offer?.price ?? menuItems.find(m => m.id === productId).price
    })),
    ...fields(req.body, ["pickupStop", "pickupTime", "groupName"]),
    userId: customer ? req.user.id : null,
    customerName: customer ? req.user.name : req.body.customerName,
    phone: customer ? req.user.phone : req.body.phone,
    items: lines,
    type: "preorder",
    providerId: provider?.id || "prov-truck-1",
    providerName: provider?.name || "RefuelHub Flagship Truck #1",
    fulfillmentMode,
    subtotal,
    discountAmount,
    deliveryFee,
    total,
    platformCommission,
    vendorNetEarnings,
    date: (!customer && req.body.date) || new Date().toISOString().split("T")[0],
    time: (!customer && req.body.time) || new Date().toTimeString().slice(0, 5),
    status: "pending",
    paymentMethod: "Pay at collection",
    paymentStatus: "unpaid",
    isGroupOrder: Boolean(req.body.isGroupOrder),
    loyaltyPointsEarned: Math.round(total * 0.1)
  };

  if (offer) Object.assign(order,{pilotId:offer.id,pilotVersion:req.body.version,pickupStop:offer.site,date:offer.day,
    pickupTime:offer.start+" - "+offer.end+" IST",isGroupOrder:false});
  checkout.reserve(order, req.user);
  orders.unshift(order);
  for (const [itemId, quantity] of stockReservations) {
    const item = menuItems.find(menuItem => menuItem.id === itemId);
    item.stockCount -= quantity;
    item.availability = item.stockCount === 0 ? "sold_out" : item.stockCount <= 5 ? "low_stock" : "available";
  }

  res.status(201).json(checkout.present(order));
}));

const memberFields = ["name", "phone", "email", "preferredStop", "plan", "status", "userId", "expiryDate"];
const partnerFields = ["name", "contactPerson", "phone", "email", "type", "notes", "preferredStop", "discountRate"];
app.get("/api/members", endpoint(["members"], (req, res, state) => {
  const { members } = state;
  res.json(members);
}));

app.post("/api/members", endpoint(["members"], (req, res, state) => {
  const { members } = state;
  if (typeof req.body.name !== "string" || !req.body.name.trim()) return res.status(400).json({ error: "Member name is required" });
  const plan = ["weekly", "monthly", "event"].includes(req.body.plan) ? req.body.plan : "monthly";
  const planPrice = SUBSCRIPTION_PLANS[plan]?.price ?? 199;
  const member = {
    id: uuidv4(),
    ...fields(req.body, memberFields),
    name: req.body.name.trim(),
    plan,
    planPrice,
    joinDate: new Date().toISOString().split("T")[0],
    nextBillingDate: new Date(Date.now() + 30 * 86400000).toISOString().split("T")[0],
    status: "active",
    totalOrders: 0,
    streakCount: 1,
    loyaltyPoints: 50,
    freeRewardsAvailable: 0,
    referralCode: `${String(req.body.name).split(" ")[0].toUpperCase()}-REFUEL`
  };
  members.unshift(member);
  res.status(201).json(member);
}));

app.post("/api/members/:id/streak", endpoint(["members"], (req, res, state) => {
  const { members } = state;
  const index = members.findIndex(member => member.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: "Member not found" });
  const member = members[index];
  const streakCount = (member.streakCount || 0) + 1;
  members[index] = {
    ...member,
    streakCount,
    loyaltyPoints: (member.loyaltyPoints || 0) + 25,
    freeRewardsAvailable: (member.freeRewardsAvailable || 0) + (streakCount % 5 === 0 ? 1 : 0)
  };
  res.json(members[index]);
}));

app.patch("/api/members/:id", endpoint(["members"], (req, res, state) => {
  const { members } = state;
  const index = members.findIndex(member => member.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: "Member not found" });
  members[index] = { ...members[index], ...fields(req.body, memberFields) };
  res.json(members[index]);
}));

app.delete("/api/members/:id", endpoint(["members"], (req, res, state) => {
  let { members } = state;
  if (!members.some(member => member.id === req.params.id)) return res.status(404).json({ error: "Member not found" });
  members = members.filter(member => member.id !== req.params.id);
  Object.assign(state, { members });
  res.json({ success: true });
}));

app.get("/api/partners", endpoint(["partners"], (req, res, state) => {
  const { partners } = state;
  res.json(partners);
}));

app.post("/api/partners", endpoint(["partners"], (req, res, state) => {
  const { partners } = state;
  if (!req.body.name) return res.status(400).json({ error: "Partner name is required" });
  const partner = { id: uuidv4(), ...fields(req.body, partnerFields) };
  partners.unshift(partner);
  res.status(201).json(partner);
}));

app.patch("/api/partners/:id", endpoint(["partners"], (req, res, state) => {
  const { partners } = state;
  const index = partners.findIndex(partner => partner.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: "Partner not found" });
  partners[index] = { ...partners[index], ...fields(req.body, partnerFields) };
  res.json(partners[index]);
}));

app.delete("/api/partners/:id", endpoint(["partners"], (req, res, state) => {
  let { partners } = state;
  if (!partners.some(partner => partner.id === req.params.id)) return res.status(404).json({ error: "Partner not found" });
  partners = partners.filter(partner => partner.id !== req.params.id);
  Object.assign(state, { partners });
  res.json({ success: true });
}));

// ── ATHLETE VALIDATION FEEDBACK & ROUTE REQUESTS ──────────────────────────

const publicRequest = r => fields(r, ["id","hubName","routeName","preferredTime","votes"]);
app.get("/api/feedback", endpoint(["athleteFeedback","routeRequests"], (req, res, state) => {
  const { athleteFeedback, routeRequests } = state;
  const totalResponses = athleteFeedback.length;
  const avgRating = totalResponses
    ? Number((athleteFeedback.reduce((s, f) => s + Number(f.rating || 5), 0) / totalResponses).toFixed(2))
    : 0;
  const recommendCount = athleteFeedback.filter(f => f.wouldRecommend !== false).length;
  const recommendRatePct = totalResponses ? Math.round((recommendCount / totalResponses) * 100) : 0;
  const verifiedCount = athleteFeedback.filter(f => f.verifiedOrder).length;

  const categoryCounts = Object.create(null);
  const willingnessCounts = Object.create(null);
  for (const fb of athleteFeedback) {
    const cat = fb.category || "General";
    categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
    const wtp = fb.willingnessToPay || "₹150-₹250/session";
    willingnessCounts[wtp] = (willingnessCounts[wtp] || 0) + 1;
  }

  const sortedRequests = [...routeRequests].sort((a, b) => (b.votes || 0) - (a.votes || 0));

  res.json({
    summary: {
      totalResponses,
      avgRating,
      recommendRatePct,
      verifiedCount,
      categoryCounts,
      willingnessCounts
    },
    feedback: req.user?.role === "admin" ? athleteFeedback : [],
    routeRequests: req.user?.role === "admin" ? sortedRequests : sortedRequests.map(publicRequest)
  });
}));

app.post("/api/feedback", endpoint(["location","providers","orders","athleteFeedback"], (req, res, state) => {
  const { location, providers, orders, athleteFeedback } = state;
  const athleteName = req.user.name;
  const { activity, routeOrStop, providerId, rating, category, wouldRecommend, willingnessToPay, comment, orderId } = req.body;
  const numRating = Number(rating);
  if (typeof comment !== "string" || !comment.trim() || !Number.isFinite(numRating) || numRating < 1 || numRating > 5) {
    return res.status(400).json({ error: "Athlete name, comment, and a rating (1-5) are required" });
  }
  const matchingOrder = orders.find(order => order.userId === req.user.id && order.id === orderId);
  if (orderId && !matchingOrder) {
    return res.status(400).json({ error: "The supplied order does not belong to this athlete" });
  }
  const verified = matchingOrder?.status === "completed" && matchingOrder.paymentStatus === "paid";
  if (verified && athleteFeedback.some(f => f.orderId === orderId && f.verifiedOrder))
    return res.status(409).json({error:"This order already has verified feedback."});
  const provider = providers.find(p => p.id === (matchingOrder?.providerId ?? providerId));
  const entry = {
    id: `fb-${uuidv4().slice(0, 8)}`,
    athleteName: athleteName.trim(),
    activity: activity || "Runner",
    routeOrStop: routeOrStop || location.activeStopName,
    providerId: provider?.id || "prov-truck-1",
    providerName: provider?.name || "RefuelHub Flagship Truck #1",
    orderId: matchingOrder?.id || null,
    rating: numRating,
    category: category || "Product Quality",
    wouldRecommend: wouldRecommend !== false,
    willingnessToPay: willingnessToPay || "₹150-₹250/session",
    comment: comment.trim(),
    verifiedOrder: verified,
    createdAt: new Date().toISOString()
  };

  athleteFeedback.unshift(entry);

  // Update provider rating if tied to a provider
  if (provider) {
    const pIdx = providers.findIndex(p => p.id === provider.id);
    if (pIdx !== -1) {
      const count = (providers[pIdx].reviewCount || 0) + 1;
      providers[pIdx].rating = Number((((providers[pIdx].rating * (count - 1)) + numRating) / count).toFixed(2));
      providers[pIdx].reviewCount = count;
    }
  }

  res.status(201).json(entry);
}));

app.post("/api/route-requests", endpoint(["location","routeRequests"], (req, res, state) => {
  const { location, routeRequests } = state;
  const athleteName = req.user.name;
  const { hubName, routeName, preferredTime, lat, lng } = req.body;
  if (typeof hubName !== "string" || typeof routeName !== "string" || !hubName.trim() || !routeName.trim()) {
    return res.status(400).json({ error: "Hub name and route name are required" });
  }
  if ((lat === undefined) !== (lng === undefined)) {
    return res.status(400).json({ error: "Latitude and longitude must be provided together" });
  }
  const requestLat = lat === undefined ? location.lat : Number(lat);
  const requestLng = lng === undefined ? location.lng : Number(lng);
  if (!Number.isFinite(requestLat) || requestLat < -90 || requestLat > 90 ||
    !Number.isFinite(requestLng) || requestLng < -180 || requestLng > 180) {
    return res.status(400).json({ error: "Route request coordinates must be valid latitude and longitude values" });
  }
  const reqItem = {
    id: `req-${uuidv4().slice(0, 8)}`,
    athleteName: athleteName || "Community Athlete",
    hubName: hubName.trim(),
    routeName: routeName.trim(),
    preferredTime: preferredTime || "06:00 AM - 08:00 AM",
    lat: requestLat,
    lng: requestLng,
    votes: 1,
    createdAt: new Date().toISOString()
  };
  routeRequests.unshift(reqItem);
  res.status(201).json(reqItem);
}));

app.post("/api/route-requests/:id/vote", endpoint(["routeRequests"], (req, res, state) => {
  const { routeRequests } = state;
  const idx = routeRequests.findIndex(r => r.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Route request not found" });
  routeRequests[idx].votes = (routeRequests[idx].votes || 0) + 1;
  res.json(publicRequest(routeRequests[idx]));
}));

// ── CHAT ──────────────────────────────────────────────────────────────────

app.get("/api/chat", endpoint(["chatMessages"], (req, res, state) => {
  const { chatMessages } = state;
  res.json(chatMessages);
}));

app.post("/api/chat", endpoint(["chatMessages"], (req, res, state) => {
  const { chatMessages } = state;
  if (typeof req.body.text !== "string" || !req.body.text.trim()) return res.status(400).json({ error: "Message text is required" });
  const nextId = chatMessages.reduce((m, msg) => Math.max(m, Number(msg.id) || 0), 0) + 1;
  const allowedSenders = ["customer", "vendor", "admin"];
  const sender = req.user.role === "admin" && allowedSenders.includes(req.body.sender) ? req.body.sender : req.user.role;
  const name = req.user.role === "admin" && typeof req.body.name === "string" && req.body.name.trim()
    ? req.body.name.trim().slice(0, 80)
    : req.user.name;
  const message = {
    id: nextId,
    sender,
    name,
    text: req.body.text.trim(),
    time: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
  };
  chatMessages.push(message);
  res.status(201).json(message);
}));

// ── ANALYTICS, EARNINGS & FINANCIAL PROJECTIONS ───────────────────────────

app.get("/api/analytics", endpoint(["routeStops","providers","orders","members","spoilageLogs"], (req, res, state) => {
  const { routeStops, providers, orders, members, spoilageLogs } = state;
  const validOrders = orders.filter(isRevenue);
  const totalRevenue = validOrders.reduce((sum, order) => sum + (order.total || 0), 0);
  const totalCommission = validOrders.reduce((sum, o) => sum + (o.platformCommission ?? Math.round((o.total || 0) * 0.12)), 0);
  const totalDeliveryFees = validOrders.reduce((sum, o) => sum + (o.deliveryFee || 0), 0);
  const totalVendorNet = validOrders.reduce((sum, o) => sum + (o.vendorNetEarnings ?? Math.round((o.total || 0) * 0.88)), 0);
  const totalSpoilageCost = spoilageLogs.reduce((sum, log) => sum + log.cost, 0);

  const activeSubscribers = members.filter(m => m.status === "active");
  const subscriptionMRR = activeSubscribers.reduce((s, m) => {
    if (m.plan === "monthly") return s + 1499;
    if (m.plan === "weekly") return s + 399 * 4;
    return s;
  }, 0);

  const conversionByStop = routeStops.slice(0, 5).map(stop => {
    const stopOrders = validOrders.filter(o =>
      (o.pickupStop || "").toLowerCase().includes(stop.name.split(" ")[0].toLowerCase())
    );
    const totalStopOrders = stopOrders.length;
    const footfall = stop.baseFootfall || 120;
    const revenue = stopOrders.reduce((sum,o) => sum + o.total, 0);
    return {
      stop: stop.name,
      footfall,
      orders: totalStopOrders,
      liveDbOrders: stopOrders.length,
      conversion: `${((totalStopOrders / footfall) * 100).toFixed(1)}%`,
      revenue
    };
  });

  const providerEarnings = providers.map(p => {
    const pOrders = validOrders.filter(o => o.providerId === p.id);
    const grossSales = pOrders.reduce((s, o) => s + (o.total || 0), 0);
    const commissionPaid = pOrders.reduce((s, o) => s + (o.platformCommission ?? Math.round((o.total || 0) * (p.commissionRate || 0.12))), 0);
    const deliveryCollected = pOrders.reduce((s, o) => s + (o.deliveryFee || 0), 0);
    const netEarnings = pOrders.reduce((s, o) => s + (o.vendorNetEarnings ?? Math.round((o.total || 0) * (1 - (p.commissionRate || 0.12)))), 0);
    return {
      id: p.id,
      name: p.name,
      type: p.type,
      status: p.status,
      isAvailable: p.isAvailable,
      commissionRatePct: Math.round((p.commissionRate || 0.12) * 100),
      ordersCount: pOrders.length,
      grossSales,
      commissionPaid,
      deliveryCollected,
      netEarnings
    };
  });

  const avgOrderValue = Math.round(totalRevenue / (validOrders.length || 1));

  // 12-month & 3-phase financial projections
  const monthlyProjection = [
    { month: "M1", hubs: 1, orders: 320, gmv: 68800, platformRev: 18500, totalCosts: 44000, netProfit: -25500 },
    { month: "M2", hubs: 1, orders: 420, gmv: 90300, platformRev: 29800, totalCosts: 45500, netProfit: -15700 },
    { month: "M3", hubs: 2, orders: 640, gmv: 137600, platformRev: 54200, totalCosts: 62000, netProfit: -7800 },
    { month: "M4", hubs: 2, orders: 820, gmv: 180400, platformRev: 76800, totalCosts: 66000, netProfit: 10800 },
    { month: "M5", hubs: 3, orders: 1050, gmv: 231000, platformRev: 105400, totalCosts: 84000, netProfit: 21400 },
    { month: "M6", hubs: 3, orders: 1280, gmv: 281600, platformRev: 136800, totalCosts: 91000, netProfit: 45800 },
    { month: "M7", hubs: 4, orders: 1580, gmv: 355500, platformRev: 174200, totalCosts: 112000, netProfit: 62200 },
    { month: "M8", hubs: 5, orders: 1920, gmv: 432000, platformRev: 218000, totalCosts: 132000, netProfit: 86000 },
    { month: "M9", hubs: 6, orders: 2350, gmv: 528750, platformRev: 274500, totalCosts: 158000, netProfit: 116500 },
    { month: "M10", hubs: 7, orders: 2800, gmv: 644000, platformRev: 336000, totalCosts: 185000, netProfit: 151000 },
    { month: "M11", hubs: 8, orders: 3300, gmv: 759000, platformRev: 404000, totalCosts: 212000, netProfit: 192000 },
    { month: "M12", hubs: 10, orders: 4000, gmv: 920000, platformRev: 498000, totalCosts: 254000, netProfit: 244000 }
  ];

  const expansionPhases = [
    {
      phase: "Phase 1: Bengaluru Core Pilot (Months 1–4)",
      footprint: "2 Mobile Hubs + 2 Partner Pods (Cubbon, Kanteerava, Ulsoor, HSR)",
      capex: "₹14,00,000",
      monthlyOpEx: "₹66,000",
      projectedMonthlyGMV: "₹1,80,400",
      breakEvenPoint: "Month 4 (~760 orders/mo)"
    },
    {
      phase: "Phase 2: City-Wide Corridor Network (Months 5–8)",
      footprint: "5 Hubs + 6 Partner Kitchens across 10+ Run/Cycle Corridors",
      capex: "₹28,00,000",
      monthlyOpEx: "₹1,32,000",
      projectedMonthlyGMV: "₹4,32,000",
      breakEvenPoint: "Gross Margin 44% | Net +₹86,000/mo"
    },
    {
      phase: "Phase 3: Multi-City Athletic Fleet (Months 9–12+)",
      footprint: "10+ Hubs across Bengaluru, Mumbai (Marine Drive), Pune & Hyderabad",
      capex: "₹65,00,000",
      monthlyOpEx: "₹2,54,000",
      projectedMonthlyGMV: "₹9,20,000",
      breakEvenPoint: "Run-rate ARR ₹1.10 Cr GMV"
    }
  ];

  res.json({
    unitEconomics: {
      initialInvestment: 800000,
      monthlyTarget: 150000,
      currentRecordedGMV: totalRevenue,
      totalCommissionRevenue: totalCommission,
      totalDeliveryRevenue: totalDeliveryFees,
      totalVendorNetPayout: totalVendorNet,
      subscriptionMRR,
      breakEvenTransactionsPerMonth: 320,
      avgOrderValue,
      grossMargin: "44%",
      spoilageLossThisMonth: totalSpoilageCost,
      coldChainCompliance: "99.4%"
    },
    costStructure: {
      capexPerTruck: 800000,
      totalMonthlyFixedOpex: 67000
    },
    conversionByStop,
    providerEarnings,
    monthlyProjection,
    expansionPhases,
    spoilageLogs
  });
}));

app.get("/api/stats", endpoint(["location","providers","orders","members","partners","athleteFeedback","routeRequests"], (req, res, state) => {
  const { location, providers, orders, members, partners, athleteFeedback, routeRequests } = state;
  const today = new Date().toISOString().split("T")[0];
  const todayOrders = orders.filter(order => order.date === today);
  const validOrders = orders.filter(isRevenue);
  const totalGMV = validOrders.reduce((sum, o) => sum + (o.total || 0), 0);
  const totalVendorEarnings = validOrders.reduce((sum, o) => sum + (o.vendorNetEarnings ?? Math.round((o.total || 0) * 0.88)), 0);
  const totalCommission = validOrders.reduce((sum, o) => sum + (o.platformCommission ?? Math.round((o.total || 0) * 0.12)), 0);
  const avgFeedbackRating = athleteFeedback.length
    ? Number((athleteFeedback.reduce((s, f) => s + Number(f.rating || 5), 0) / athleteFeedback.length).toFixed(1))
    : 0;

  if (req.user?.role !== "admin") return res.json({ totalProviders: providers.length, avgFeedbackRating });
  res.json({
    totalOrders: orders.length,
    totalMembers: members.length,
    totalPartners: partners.length,
    totalProviders: providers.length,
    availableProviders: providers.filter(p => p.isAvailable && p.status !== "Offline").length,
    todayOrders: todayOrders.length,
    preordersCount: orders.filter(order => order.type === "preorder").length,
    todayRevenue: todayOrders.filter(isRevenue).reduce((sum, order) => sum + (order.total || 0), 0),
    totalGMV,
    totalVendorEarnings,
    totalCommission,
    activeMembers: members.filter(member => member.status === "active").length,
    activeLocation: location.activeStopName,
    weatherCondition: location.weatherCondition,
    fridgeTemperature: location.coldChainTemp,
    avgFeedbackRating,
    feedbackCount: athleteFeedback.length,
    routeRequestsCount: routeRequests.length
  });
}));

app.use("/api", (req, res) => res.status(404).json({ error: "Unknown endpoint" }));
app.use((err, req, res, next) => {
  const status = [400, 413, 415].includes(err.status) ? err.status : 500;
  res.status(status).json({ error: status === 500 ? "Internal server error" : "Invalid request" });
});

// Serve the SPA and API on one origin behind the managed TLS proxy.

const frontendBuildDir = path.join(__dirname, "..", "frontend", "build");
if (fs.existsSync(path.join(frontendBuildDir, "index.html"))) {
  app.use(express.static(frontendBuildDir));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/api")) return next();
    res.sendFile(path.join(frontendBuildDir, "index.html"));
  });
}

const PORT = Number(process.env.PORT) || 5000;
if (require.main === module) {
  operations.start();
  const release = () => checkout.expire().catch(e => console.error("Reservation expiry failed", e.code || e.name));
  const reconcile = () => checkout.reconcile().catch(e => console.error("Payment sync failed", e.code || e.name));
  release();
  reconcile();
  setInterval(release, 60000).unref();
  setInterval(reconcile, 60000).unref();
  manageShutdown(app.listen(PORT, "0.0.0.0", () =>
    console.log(JSON.stringify({event:"listening",port:PORT}))));
}

module.exports = {
  app,
  createApp: () => app
};
