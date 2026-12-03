const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const { v4: uuidv4 } = require("uuid");
const { getDB, saveDB } = require("./db");

const app = express();
app.use(cors());
app.use(express.json());

let data = getDB();
let location = data.location;
let users = data.users || [];
let routeStops = data.routeStops || [];
let providers = data.providers || [];
let athleteRoutes = data.athleteRoutes || [];
let menuItems = data.menuItems || [];
let orders = data.orders || [];
let members = data.members || [];
let partners = data.partners || [];
let athleteFeedback = data.athleteFeedback || [];
let routeRequests = data.routeRequests || [];
let chatMessages = data.chatMessages || [];
let spoilageLogs = data.spoilageLogs || [];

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

function persist() {
  saveDB({
    location,
    users,
    routeStops,
    providers,
    athleteRoutes,
    menuItems,
    orders,
    members,
    partners,
    athleteFeedback,
    routeRequests,
    chatMessages,
    spoilageLogs
  });
}

function publicUser(user) {
  if (!user) return null;
  const safe = { ...user };
  delete safe.password;
  delete safe.passwordHash;
  return safe;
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

function enrichProvider(provider, refLat = null, refLng = null) {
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

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    service: "RefuelHub API",
    providersCount: providers.length,
    menuCount: menuItems.length,
    routesCount: athleteRoutes.length
  });
});

app.post("/api/auth/register", (req, res) => {
  const { name, email, password, phone, role } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: "Name, email and password are required" });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "Enter a valid email address" });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }
  if (users.some(user => (user.email || "").toLowerCase() === email.toLowerCase())) {
    return res.status(409).json({ error: "An account with this email already exists" });
  }
  const user = {
    id: uuidv4(),
    name: name.trim(),
    email: email.toLowerCase(),
    passwordHash: password,
    phone: phone || "",
    role: role === "vendor" ? "vendor" : "customer"
  };
  users.push(user);
  persist();
  res.status(201).json({ token: `demo-token-${user.id}`, user: publicUser(user) });
});

app.post("/api/auth/login", (req, res) => {
  const email = String(req.body.email || req.body.username || "").toLowerCase();
  const password = req.body.password;
  const user = users.find(entry =>
    ((entry.email || "").toLowerCase() === email || (entry.username || "").toLowerCase() === email) &&
    (entry.passwordHash === password || entry.password === password)
  );
  if (!user) return res.status(401).json({ error: "Invalid email or password" });
  res.json({ token: `demo-token-${user.id}`, user: publicUser(user) });
});

// ── LOCATION, PROVIDERS & ROUTE MATCHING ──────────────────────────────────

app.get("/api/location", (req, res) => {
  res.json({ location, routes: routeStops, providers });
});

app.patch("/api/location", (req, res) => {
  location = { ...location, ...req.body, lastUpdated: new Date().toISOString() };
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
  persist();
  res.json({ success: true, location, providers });
});

app.post("/api/location/simulate", (req, res) => {
  const currentIndex = routeStops.findIndex(stop => stop.id === location.activeStopId);
  const nextIndex = (currentIndex + 1) % routeStops.length;
  const nextStop = routeStops[nextIndex];
  routeStops = routeStops.map((stop, index) => ({ ...stop, active: index === nextIndex }));
  location = {
    ...location,
    lat: nextStop.lat,
    lng: nextStop.lng,
    activeStopId: nextStop.id,
    activeStopName: nextStop.name,
    status: nextIndex % 2 === 0 ? "Serving" : "In Transit",
    speed: nextIndex % 2 === 0 ? "0 km/h" : "24 km/h",
    lastUpdated: new Date().toISOString()
  };
  const truckIdx = providers.findIndex(p => p.id === "prov-truck-1");
  if (truckIdx !== -1) {
    providers[truckIdx] = {
      ...providers[truckIdx],
      lat: nextStop.lat,
      lng: nextStop.lng,
      activeStopId: nextStop.id,
      activeStopName: nextStop.name,
      status: location.status,
      isAvailable: true
    };
  }
  persist();
  res.json({ success: true, location, nextStop });
});

app.get("/api/providers", (req, res) => {
  const lat = req.query.lat !== undefined ? Number(req.query.lat) : null;
  const lng = req.query.lng !== undefined ? Number(req.query.lng) : null;
  const enriched = providers.map(p => enrichProvider(p, lat, lng));
  if (Number.isFinite(lat) && Number.isFinite(lng)) {
    enriched.sort((a, b) => a.distanceKm - b.distanceKm);
  }
  res.json(enriched);
});

app.get("/api/providers/nearby", (req, res) => {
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
    const item = enrichProvider(p, lat, lng);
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
});

app.patch("/api/providers/:id", (req, res) => {
  const idx = providers.findIndex(p => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Provider not found" });

  const updates = { ...req.body };
  if (updates.activeStopId) {
    const stop = routeStops.find(s => s.id === updates.activeStopId);
    if (stop) {
      updates.activeStopName = stop.name;
      updates.lat = stop.lat;
      updates.lng = stop.lng;
    }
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

  persist();
  res.json(enrichProvider(providers[idx]));
});

app.get("/api/routes", (req, res) => {
  res.json({ routes: athleteRoutes, stops: routeStops });
});

app.post("/api/routes/stops", (req, res) => {
  const { name, area, lat, lng, time, expectedFootfall } = req.body;
  if (!name || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
    return res.status(400).json({ error: "Stop name and valid lat/lng coordinates are required" });
  }
  const stop = {
    id: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24) + "-" + uuidv4().slice(0, 4),
    name: name.trim(),
    area: area || "Bengaluru",
    lat: Number(lat),
    lng: Number(lng),
    time: time || "06:00 AM - 08:30 AM",
    expectedFootfall: expectedFootfall || "80-120 athletes",
    baseFootfall: 100,
    active: false
  };
  routeStops.push(stop);
  persist();
  res.status(201).json(stop);
});

function handleRouteMatch(params, res) {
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
      ...enrichProvider(provider),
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

app.post("/api/routes/match", (req, res) => handleRouteMatch(req.body || {}, res));
app.get("/api/routes/match", (req, res) => handleRouteMatch(req.query || {}, res));

// ── NUTRITION CATALOGUE & INVENTORY ───────────────────────────────────────

app.get("/api/menu", (req, res) => {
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
});

app.post("/api/menu", (req, res) => {
  const { name, price, category, calories, protein, carbs, fat, macroTag, dietaryTags, prepTime, providerIds, icon, stockCount } = req.body;
  if (!name || !Number.isFinite(Number(price)) || Number(price) <= 0) {
    return res.status(400).json({ error: "Item name and valid price are required" });
  }
  const nextId = menuItems.reduce((max, i) => Math.max(max, Number(i.id) || 0), 0) + 1;
  const parsedStock = stockCount === undefined ? 20 : Number(stockCount);
  if (!Number.isFinite(parsedStock) || parsedStock < 0) {
    return res.status(400).json({ error: "Stock count must be a non-negative number" });
  }
  const item = {
    id: nextId,
    icon: icon || "🥤",
    name: name.trim(),
    price: Number(price),
    category: category || "Protein Options & Shakes",
    macroTag: macroTag || "Athlete Fuel",
    dietaryTags: Array.isArray(dietaryTags) ? dietaryTags : ["High-Protein"],
    calories: Number(calories) || 250,
    protein: protein || "20g",
    carbs: carbs || "25g",
    fat: fat || "6g",
    rating: 4.8,
    reviewCount: 1,
    prepTime: prepTime || "2 min",
    popular: false,
    stockCount: parsedStock,
    availability: parsedStock === 0 ? "sold_out" : "available",
    providerIds: Array.isArray(providerIds) && providerIds.length > 0 ? providerIds : ["prov-truck-1"]
  };
  menuItems.push(item);
  persist();
  res.status(201).json(item);
});

app.patch("/api/menu/:id", (req, res) => {
  const index = menuItems.findIndex(item => String(item.id) === String(req.params.id));
  if (index === -1) return res.status(404).json({ error: "Menu item not found" });
  const updates = { ...req.body };
  if (updates.stockCount !== undefined) {
    updates.stockCount = Number(updates.stockCount);
    if (!Number.isFinite(updates.stockCount) || updates.stockCount < 0) {
      return res.status(400).json({ error: "Stock count must be a non-negative number" });
    }
    if (updates.stockCount === 0) updates.availability = "sold_out";
    else if (menuItems[index].stockCount === 0 && menuItems[index].availability === "sold_out" && updates.availability === undefined) {
      updates.availability = "available";
    }
  }
  menuItems[index] = { ...menuItems[index], ...updates };
  persist();
  res.json(menuItems[index]);
});

app.post("/api/menu/:id/rate", (req, res) => {
  const index = menuItems.findIndex(item => String(item.id) === req.params.id);
  if (index === -1) return res.status(404).json({ error: "Menu item not found" });
  const rating = Number(req.body.rating);
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: "Rating must be between 1 and 5" });
  }
  const item = menuItems[index];
  const reviewCount = (item.reviewCount || 0) + 1;
  item.rating = Number(((((item.rating || 0) * (reviewCount - 1)) + rating) / reviewCount).toFixed(1));
  item.reviewCount = reviewCount;
  persist();
  res.json(item);
});

// ── BUSINESS MODEL & SUBSCRIPTIONS ────────────────────────────────────────

app.get("/api/business-model", (req, res) => {
  const gmvTotal = orders.reduce((s, o) => s + (o.total || 0), 0);
  const commissionRevenue = orders.reduce((s, o) => s + (o.platformCommission ?? Math.round((o.total || 0) * 0.12)), 0);
  const deliveryFeeRevenue = orders.reduce((s, o) => s + (o.deliveryFee || 0), 0);
  const activeMembers = members.filter(m => m.status === "active");
  const subscriptionMRR = activeMembers.reduce((s, m) => {
    if (m.plan === "monthly") return s + 1499;
    if (m.plan === "weekly") return s + 399 * 4;
    return s;
  }, 0);

  res.json({
    commissionTiers: [
      { label: "RefuelHub Fleet Hubs", rate: "12%", description: "Co-branded mobile trucks & hydration vans" },
      { label: "Partner Kitchens & Pods", rate: "15%", description: "Third-party sports nutrition providers along routes" }
    ],
    fulfillmentPricing: {
      hub_pickup: { fee: 0, label: "Hub Pickup (Scheduled Stop)" },
      route_handoff: { fee: 25, label: "Route-Side Handoff (₹0 with RefuelPass)" }
    },
    subscriptionPlans: Object.values(SUBSCRIPTION_PLANS),
    liveTotals: {
      gmvTotal,
      commissionRevenue,
      deliveryFeeRevenue,
      subscriptionMRR,
      activeSubscribers: activeMembers.length
    }
  });
});

app.post("/api/subscriptions/checkout", (req, res) => {
  const { name, email, phone, plan, preferredStop, paymentMethod, paymentTxnId } = req.body;
  const planConfig = SUBSCRIPTION_PLANS[plan];
  if (!planConfig) return res.status(400).json({ error: "Valid subscription plan (weekly or monthly) is required" });
  if (!name) return res.status(400).json({ error: "Athlete name is required" });

  const existingIndex = members.findIndex(m =>
    (email && (m.email || "").toLowerCase() === email.toLowerCase()) ||
    m.name.toLowerCase() === name.trim().toLowerCase()
  );

  const nextBillingDate = new Date(Date.now() + planConfig.durationDays * 86400000).toISOString().split("T")[0];
  let member;

  if (existingIndex !== -1) {
    member = {
      ...members[existingIndex],
      plan: planConfig.id,
      planPrice: planConfig.price,
      status: "active",
      preferredStop: preferredStop || members[existingIndex].preferredStop,
      nextBillingDate,
      loyaltyPoints: (members[existingIndex].loyaltyPoints || 0) + 100,
      lastPaymentTxnId: paymentTxnId || `sub_${uuidv4().slice(0, 8)}`,
      lastPaymentMethod: paymentMethod || "Razorpay UPI"
    };
    members[existingIndex] = member;
  } else {
    member = {
      id: `mem-${uuidv4().slice(0, 8)}`,
      name: name.trim(),
      phone: phone || "",
      email: email || "",
      plan: planConfig.id,
      planPrice: planConfig.price,
      joinDate: new Date().toISOString().split("T")[0],
      nextBillingDate,
      status: "active",
      totalOrders: 0,
      streakCount: 1,
      loyaltyPoints: 100,
      freeRewardsAvailable: 0,
      referralCode: `${name.trim().split(" ")[0].toUpperCase()}-REFUEL`,
      totalReferrals: 0,
      preferredStop: preferredStop || "Cubbon Park Main Gate",
      lastPaymentTxnId: paymentTxnId || `sub_${uuidv4().slice(0, 8)}`
    };
    members.unshift(member);
  }

  persist();
  res.status(201).json({ success: true, member, plan: planConfig });
});

// ── ORDERS ────────────────────────────────────────────────────────────────

app.get("/api/orders", (req, res) => {
  let result = [...orders];
  if (req.query.date) result = result.filter(order => order.date === req.query.date);
  if (req.query.providerId) result = result.filter(order => order.providerId === req.query.providerId);
  if (req.query.customerName) {
    result = result.filter(order =>
      String(order.customerName || "").toLowerCase() === String(req.query.customerName).toLowerCase()
    );
  }
  res.json(result);
});

app.post("/api/orders", (req, res) => {
  if (!req.body.customerName || !Array.isArray(req.body.items) || req.body.items.length === 0) {
    return res.status(400).json({ error: "Customer name and at least one item are required" });
  }
  const total = Number(req.body.total);
  if (!Number.isFinite(total) || total <= 0) {
    return res.status(400).json({ error: "A valid order total is required" });
  }

  const stockReservations = new Map();
  if (req.body.type === "preorder") {
    for (const orderLine of req.body.items) {
      const match = String(orderLine).match(/^(.*?)\s+\(x(\d+)\)$/i);
      const itemName = (match ? match[1] : String(orderLine)).trim().toLowerCase();
      const quantity = match ? Number(match[2]) : 1;
      if (!Number.isInteger(quantity) || quantity < 1) {
        return res.status(400).json({ error: "Order item quantities must be positive whole numbers" });
      }
      const menuItem = menuItems.find(item => item.name.trim().toLowerCase() === itemName);
      if (!menuItem) {
        return res.status(400).json({ error: `Nutrition item "${itemName}" was not found` });
      }
      const availableStock = Number(menuItem.stockCount ?? 0) - (stockReservations.get(menuItem.id) || 0);
      if (menuItem.availability === "sold_out" || availableStock < quantity) {
        return res.status(409).json({ error: `${menuItem.name} is unavailable in the requested quantity` });
      }
      stockReservations.set(menuItem.id, (stockReservations.get(menuItem.id) || 0) + quantity);
    }
  }

  const provider = providers.find(p => p.id === req.body.providerId) || providers[0];
  const commissionRate = provider ? provider.commissionRate : 0.12;
  const fulfillmentMode = req.body.fulfillmentMode || "hub_pickup";
  const deliveryFee = Number.isFinite(Number(req.body.deliveryFee))
    ? Number(req.body.deliveryFee)
    : (fulfillmentMode === "route_handoff" ? (provider?.deliveryFee || 25) : 0);

  const subtotal = Number.isFinite(Number(req.body.subtotal)) ? Number(req.body.subtotal) : total;
  const discountAmount = Number(req.body.discountAmount || 0);
  const netFoodTotal = Math.max(0, total - deliveryFee);
  const platformCommission = Math.round(netFoodTotal * commissionRate);
  const vendorNetEarnings = Math.max(0, netFoodTotal - platformCommission);

  const order = {
    id: `ord-${uuidv4().slice(0, 8)}`,
    ...req.body,
    providerId: provider?.id || "prov-truck-1",
    providerName: provider?.name || "RefuelHub Flagship Truck #1",
    fulfillmentMode,
    subtotal,
    discountAmount,
    deliveryFee,
    total,
    platformCommission,
    vendorNetEarnings,
    date: req.body.date || new Date().toISOString().split("T")[0],
    time: req.body.time || new Date().toTimeString().slice(0, 5),
    status: req.body.status || "pending",
    paymentMethod: req.body.paymentMethod || "Razorpay UPI",
    paymentStatus: req.body.paymentStatus || "paid",
    isGroupOrder: Boolean(req.body.isGroupOrder),
    loyaltyPointsEarned: Math.round(total * 0.1)
  };

  orders.unshift(order);
  for (const [itemId, quantity] of stockReservations) {
    const item = menuItems.find(menuItem => menuItem.id === itemId);
    item.stockCount -= quantity;
    item.availability = item.stockCount === 0 ? "sold_out" : item.stockCount <= 5 ? "low_stock" : "available";
  }

  // Sync member loyalty points & order count if customer is a member
  const memberIdx = members.findIndex(m => m.name.toLowerCase() === String(order.customerName).toLowerCase());
  if (memberIdx !== -1) {
    const m = members[memberIdx];
    const nextStreak = (m.streakCount || 0) + 1;
    members[memberIdx] = {
      ...m,
      totalOrders: (m.totalOrders || 0) + 1,
      streakCount: nextStreak,
      loyaltyPoints: (m.loyaltyPoints || 0) + order.loyaltyPointsEarned,
      freeRewardsAvailable: (m.freeRewardsAvailable || 0) + (nextStreak % 5 === 0 ? 1 : 0)
    };
  }

  persist();
  res.status(201).json(order);
});

app.patch("/api/orders/:id", (req, res) => {
  const index = orders.findIndex(order => order.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: "Order not found" });
  orders[index] = { ...orders[index], ...req.body };
  persist();
  res.json(orders[index]);
});

app.delete("/api/orders/:id", (req, res) => {
  const exists = orders.some(order => order.id === req.params.id);
  if (!exists) return res.status(404).json({ error: "Order not found" });
  orders = orders.filter(order => order.id !== req.params.id);
  persist();
  res.json({ success: true });
});

// ── PAYMENTS (DEMO GATEWAY) ───────────────────────────────────────────────

app.post("/api/payments/create-order", (req, res) => {
  const amount = Number(req.body.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: "A valid payment amount is required" });
  }
  res.status(201).json({
    razorpayOrderId: `order_${uuidv4().replace(/-/g, "").slice(0, 16)}`,
    amount,
    currency: "INR",
    status: "created"
  });
});

app.post("/api/payments/verify", (req, res) => {
  if (!req.body.razorpayOrderId) return res.status(400).json({ error: "Payment order is required" });
  res.json({
    success: true,
    transactionId: `txn_${uuidv4().replace(/-/g, "").slice(0, 16)}`,
    paymentStatus: "paid",
    paymentMethod: req.body.paymentMethod || "Razorpay UPI"
  });
});

// ── MEMBERS & PARTNERS ────────────────────────────────────────────────────

app.get("/api/members", (req, res) => res.json(members));

app.post("/api/members", (req, res) => {
  if (!req.body.name) return res.status(400).json({ error: "Member name is required" });
  const plan = req.body.plan || "monthly";
  const planPrice = SUBSCRIPTION_PLANS[plan]?.price || 1499;
  const member = {
    id: uuidv4(),
    ...req.body,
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
  persist();
  res.status(201).json(member);
});

app.post("/api/members/:id/streak", (req, res) => {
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
  persist();
  res.json(members[index]);
});

app.patch("/api/members/:id", (req, res) => {
  const index = members.findIndex(member => member.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: "Member not found" });
  members[index] = { ...members[index], ...req.body };
  persist();
  res.json(members[index]);
});

app.delete("/api/members/:id", (req, res) => {
  if (!members.some(member => member.id === req.params.id)) return res.status(404).json({ error: "Member not found" });
  members = members.filter(member => member.id !== req.params.id);
  persist();
  res.json({ success: true });
});

app.get("/api/partners", (req, res) => res.json(partners));

app.post("/api/partners", (req, res) => {
  if (!req.body.name) return res.status(400).json({ error: "Partner name is required" });
  const partner = { id: uuidv4(), ...req.body };
  partners.unshift(partner);
  persist();
  res.status(201).json(partner);
});

app.patch("/api/partners/:id", (req, res) => {
  const index = partners.findIndex(partner => partner.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: "Partner not found" });
  partners[index] = { ...partners[index], ...req.body };
  persist();
  res.json(partners[index]);
});

app.delete("/api/partners/:id", (req, res) => {
  if (!partners.some(partner => partner.id === req.params.id)) return res.status(404).json({ error: "Partner not found" });
  partners = partners.filter(partner => partner.id !== req.params.id);
  persist();
  res.json({ success: true });
});

// ── ATHLETE VALIDATION FEEDBACK & ROUTE REQUESTS ──────────────────────────

app.get("/api/feedback", (req, res) => {
  const totalResponses = athleteFeedback.length;
  const avgRating = totalResponses
    ? Number((athleteFeedback.reduce((s, f) => s + Number(f.rating || 5), 0) / totalResponses).toFixed(2))
    : 0;
  const recommendCount = athleteFeedback.filter(f => f.wouldRecommend !== false).length;
  const recommendRatePct = totalResponses ? Math.round((recommendCount / totalResponses) * 100) : 0;
  const verifiedCount = athleteFeedback.filter(f => f.verifiedOrder).length;

  const categoryCounts = {};
  const willingnessCounts = {};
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
    feedback: athleteFeedback,
    routeRequests: sortedRequests
  });
});

app.post("/api/feedback", (req, res) => {
  const { athleteName, activity, routeOrStop, providerId, rating, category, wouldRecommend, willingnessToPay, comment, orderId } = req.body;
  const numRating = Number(rating);
  if (!athleteName || !comment || !Number.isFinite(numRating) || numRating < 1 || numRating > 5) {
    return res.status(400).json({ error: "Athlete name, comment, and a rating (1-5) are required" });
  }
  const normalizedAthleteName = athleteName.trim().toLowerCase();
  const matchingOrder = orders.find(order =>
    String(order.customerName || "").trim().toLowerCase() === normalizedAthleteName &&
    (!orderId || order.id === orderId)
  );
  if (orderId && !matchingOrder) {
    return res.status(400).json({ error: "The supplied order does not belong to this athlete" });
  }
  const provider = providers.find(p => p.id === providerId);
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
    verifiedOrder: Boolean(matchingOrder),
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

  persist();
  res.status(201).json(entry);
});

app.post("/api/route-requests", (req, res) => {
  const { athleteName, hubName, routeName, preferredTime, lat, lng } = req.body;
  if (!hubName || !routeName) {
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
  persist();
  res.status(201).json(reqItem);
});

app.post("/api/route-requests/:id/vote", (req, res) => {
  const idx = routeRequests.findIndex(r => r.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: "Route request not found" });
  routeRequests[idx].votes = (routeRequests[idx].votes || 0) + 1;
  persist();
  res.json(routeRequests[idx]);
});

// ── CHAT ──────────────────────────────────────────────────────────────────

app.get("/api/chat", (req, res) => res.json(chatMessages));

app.post("/api/chat", (req, res) => {
  if (!req.body.text) return res.status(400).json({ error: "Message text is required" });
  const nextId = chatMessages.reduce((m, msg) => Math.max(m, Number(msg.id) || 0), 0) + 1;
  const message = {
    id: nextId,
    sender: req.body.sender || "customer",
    name: req.body.name || "Runner",
    text: req.body.text,
    time: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })
  };
  chatMessages.push(message);
  persist();
  res.status(201).json(message);
});

// ── ANALYTICS, EARNINGS & FINANCIAL PROJECTIONS ───────────────────────────

app.get("/api/analytics", (req, res) => {
  const validOrders = orders.filter(o => o.status !== "cancelled");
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
    const baselineOrders = stop.id === "cubbon" ? 39 : stop.id === "kanteerava" ? 30 : stop.id === "ulsoor" ? 23 : stop.id === "hsr" ? 21 : 18;
    const totalStopOrders = baselineOrders + stopOrders.length;
    const footfall = stop.baseFootfall || 120;
    const avgTicket = stopOrders.length > 0
      ? Math.round(stopOrders.reduce((s, o) => s + o.total, 0) / stopOrders.length)
      : 215;
    return {
      stop: stop.name,
      footfall,
      orders: totalStopOrders,
      liveDbOrders: stopOrders.length,
      conversion: `${((totalStopOrders / footfall) * 100).toFixed(1)}%`,
      revenue: totalStopOrders * avgTicket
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
});

app.get("/api/stats", (req, res) => {
  const today = new Date().toISOString().split("T")[0];
  const todayOrders = orders.filter(order => order.date === today);
  const validOrders = orders.filter(o => o.status !== "cancelled");
  const totalGMV = validOrders.reduce((sum, o) => sum + (o.total || 0), 0);
  const totalVendorEarnings = validOrders.reduce((sum, o) => sum + (o.vendorNetEarnings ?? Math.round((o.total || 0) * 0.88)), 0);
  const totalCommission = validOrders.reduce((sum, o) => sum + (o.platformCommission ?? Math.round((o.total || 0) * 0.12)), 0);
  const avgFeedbackRating = athleteFeedback.length
    ? Number((athleteFeedback.reduce((s, f) => s + Number(f.rating || 5), 0) / athleteFeedback.length).toFixed(1))
    : 0;

  res.json({
    totalOrders: orders.length,
    totalMembers: members.length,
    totalPartners: partners.length,
    totalProviders: providers.length,
    availableProviders: providers.filter(p => p.isAvailable && p.status !== "Offline").length,
    todayOrders: todayOrders.length,
    preordersCount: orders.filter(order => order.type === "preorder").length,
    todayRevenue: todayOrders.reduce((sum, order) => sum + (order.total || 0), 0),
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
});

// ── OPTIONAL STATIC FRONTEND SERVING (SINGLE-PORT DEMO DEPLOY) ────────────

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
  app.listen(PORT, () => console.log(`RefuelHub API running on http://localhost:${PORT}`));
}

module.exports = {
  app,
  createApp: () => app
};
