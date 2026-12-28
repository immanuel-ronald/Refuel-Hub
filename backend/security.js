const crypto = require("node:crypto");
const { promisify } = require("node:util");
const express = require("express");
const derive = promisify(crypto.scrypt);
const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const validPassword = value => typeof value === "string" && value.length >= 15 && value.length <= 128;
const salt = () => crypto.randomBytes(16).toString("hex");
const hour = 3600000;

function installSecurity(app, store) {
  const production = process.env.NODE_ENV === "production";
  const origin = process.env.APP_ORIGIN || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000";
  const url = new URL(origin);
  if (url.origin !== origin || (production && !origin.startsWith("https://"))) {
    throw Error("Set APP_ORIGIN to the exact HTTPS origin without a trailing slash");
  }
  const staff = [];
  for (const role of ["admin", "vendor"]) {
    const prefix = role.toUpperCase();
    const email = process.env[prefix + "_EMAIL"]?.trim().toLowerCase();
    const password = process.env[prefix + "_PASSWORD"];
    if (!email && !password && !(production && role === "admin")) continue;
    const providerId = role === "vendor" ? process.env.VENDOR_PROVIDER_ID : undefined;
    if (!email || !emailPattern.test(email) || !validPassword(password) ||
        staff.some(u => u.email === email) ||
        (role === "vendor" && !providerId)) {
      throw Error("Invalid " + role + " credentials or provider configuration");
    }
    const randomSalt = salt();
    staff.push({ id: "staff-" + role, role, email, name: prefix, providerId,
      passwordHash: randomSalt + ":" + crypto.scryptSync(password, randomSalt, 64, options).toString("hex") });
  }

  const sessions = new Map();
  const buckets = new Map();
  const cookie = production ? "__Host-refuel" : "refuel";
  const flags = { path: "/", httpOnly: true, sameSite: "strict", secure: production };
  const safe = ({ id, role, name, email, phone, providerId }) => ({ id, role, name, email, phone, providerId });
  function issue(req, res, user, status) {
    sessions.delete(req.token);
    const token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, { user, expires: Date.now() + 8 * hour });
    res.cookie(cookie, token, { ...flags, maxAge: 8 * hour });
    res.status(status).json({ user: safe(user) });
  }
  function limited(key, limit, duration) {
    let entry = buckets.get(key);
    if (!entry || entry.expires <= Date.now()) {
      if (buckets.size >= 50000) return true;
      entry = { count: 0, expires: Date.now() + duration };
      buckets.set(key, entry);
    }
    return ++entry.count > limit;
  }
  setInterval(() => {
    for (const map of [sessions, buckets]) {
      for (const [key, value] of map) if (value.expires <= Date.now()) map.delete(key);
    }
  }, 60000).unref();

  app.disable("x-powered-by");
  app.set("case sensitive routing", true);
  app.set("strict routing", true);
  if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
  app.use("/api", (req, res, next) => {
    res.set({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer" });
    const write = !["GET", "HEAD"].includes(req.method);
    // CRA changes Origin to its API target during local development.
    const devOrigins = ["http://localhost:5000", "http://127.0.0.1:3000", "http://127.0.0.1:5000"];
    const localProxy = !production && origin === "http://localhost:3000" &&
      devOrigins.includes(req.headers.origin) && req.get("X-Refuel-Request") === "1";
    if ((req.headers.origin && req.headers.origin !== origin && !localProxy) ||
        (write && (req.headers["sec-fetch-site"] === "cross-site" ||
        (!req.headers.origin && req.get("X-Refuel-Request") !== "1")))) {
      return res.status(403).json({ error: "Untrusted request origin" });
    }
    req.token = req.headers.cookie?.split(/;\s*/).find(c => c.startsWith(cookie + "="))?.slice(cookie.length + 1);
    const session = sessions.get(req.token);
    if (session?.expires > Date.now()) req.user = session.user;
    // Signed-in customers and vendors can share the same venue Wi-Fi.
    // Keep the aggregate IP and sign-in limits independent of account identity.
    const writer = req.user ? "account:"+req.user.id : "anonymous:"+req.ip;
    if (limited(req.ip, 240, 60000) ||
        (write && limited("writes:" + writer, 60, 60000)) ||
        (/^\/auth\/(register|login)$/.test(req.path) && limited("auth:" + req.ip, 15, 900000))) {
      return res.status(429).json({ error: "Too many requests. Try again later." });
    }
    if (write && (req.headers["transfer-encoding"] || Number(req.headers["content-length"]) > 0)
        && !req.is("application/json")) return res.status(415).json({ error: "JSON required" });
    if (req.user?.role === "vendor" && req.user.id !== "staff-vendor") {
      const user = req.user;
      return store.findAccount(user.email).then(account => {
        if (!account || account.disabled || account.id !== user.id || account.application?.status !== "approved" ||
            account.application.providerId !== user.providerId) {
          sessions.delete(req.token);
          return res.status(401).json({error:"Vendor access ended"});
        }
        next();
      }).catch(next);
    }
    next();
  }, express.json({ limit: "32kb", inflate: false }), (req, res, next) => {
    const body = req.body || {};
    if (Array.isArray(body) || Object.keys(body).length > 50 ||
        Object.entries(body).some(([key, value]) =>
          ["__proto__", "prototype", "constructor"].includes(key) ||
          (typeof value === "string" && value.length > 1000) ||
          (value && typeof value === "object" && (!Array.isArray(value) ||
            value.length > 200 || !["items", "waypoints", "dietaryTags", "providerIds", "specialties", "routeStopIds"].includes(key) ||
            (!["items", "waypoints"].includes(key) && value.some(v => typeof v !== "string")))))) {
      return res.status(400).json({ error: "Invalid request fields" });
    }
    const strings = ["name","email","phone","status","activeStopId","activeStopName","activity","routeOrStop",
      "category","willingnessToPay","preferredTime","text","sender","plan","preferredStop","userId","expiryDate","contactPerson",
      "type","notes","discountRate","groupName","orderId"];
    if (strings.some(key => body[key] != null && typeof body[key] !== "string") ||
        (body.waypoints && (!Array.isArray(body.waypoints) || body.waypoints.some(w => !w || typeof w !== "object")))) {
      return res.status(400).json({ error: "Invalid field type" });
    }
    req.body = body;
    next();
  });

  let pending = 0;
  const authenticate = register => async (req, res, next) => {
    const { password, name, phone = "", role } = req.body;
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    if (!emailPattern.test(email) || email.length > 254 || !validPassword(password) ||
        (register && (typeof name !== "string" || !name.trim() || name.length > 80 ||
          typeof phone !== "string" || !/^[+0-9 ()-]{0,24}$/.test(phone) || (role && role !== "customer")))) {
      return res.status(400).json({ error: "Check account details. Passwords must contain 15–128 characters." });
    }
    if (pending >= 4 || limited("account:" + email, 10, 900000)) {
      return res.status(429).json({ error: "Try again later" });
    }
    pending++;
    try {
      const account = await store.findAccount(email);
      const existing = staff.find(u => u.email === email) ||
        (account?.authVersion === 2 && !account.disabled && account.role === "customer" ? account : null);
      const [randomSalt, expected] = existing?.passwordHash.split(":") || [salt()];
      const hash = await derive(password, randomSalt, 64, options);
      if (!register) {
        if (!existing || !crypto.timingSafeEqual(hash, Buffer.from(expected, "hex"))) {
          return res.status(401).json({ error: "Invalid email or password" });
        }
        return issue(req, res, existing, 200);
      }
      if (existing) return res.status(409).json({ error: "Account unavailable" });
      const user = { id: crypto.randomUUID(), role: "customer", authVersion: 2,
        email, name: name.trim(), phone, passwordHash: randomSalt + ":" + hash.toString("hex") };
      const created = await store.run(["users"], true, ({users}) => {
        if (users.some(u => !u.disabled && u.email === email)) return false;
        users.push(user);
        return true;
      });
      if (!created) return res.status(409).json({ error: "Account unavailable" });
      issue(req, res, user, 201);
    } catch (error) { next(error); }
    finally { pending--; }
  };
  app.post("/api/auth/register", authenticate(true));
  app.post("/api/auth/login", authenticate(false));
  app.get("/api/auth/session", (req, res) => res.json({ user: req.user ? safe(req.user) : null }));
  app.post("/api/auth/vendor-session", async (req,res,next) => {
    if (req.user?.role !== "customer") return res.status(403).json({error:"Customer sign-in required"});
    try {
      const account = await store.findAccount(req.user.email);
      if (account?.application?.status !== "approved" || account.disabled || account.id !== req.user.id)
        return res.status(403).json({error:"Vendor approval required"});
      issue(req,res,{...safe(account), role:"vendor",providerId:account.application.providerId},200);
    } catch (error) { next(error); }
  });
  app.post("/api/auth/logout", (req, res) => {
    sessions.delete(req.token);
    res.clearCookie(cookie, flags).sendStatus(204);
  });

  app.use("/api", (req, res, next) => {
    const path = req.path;
    const read = ["GET", "HEAD"].includes(req.method);
    if ((read && /^\/(health|pilot|location|providers(\/nearby)?|routes(\/match)?|menu|business-model|feedback|stats)$/.test(path))
        || (req.method === "POST" && path === "/routes/match")) return next();
    if (!req.user) return res.status(401).json({ error: "Sign in required" });
    const { role, providerId } = req.user;
    if (role === "admin") return next();
    if (role === "vendor" && req.method === "POST" && (path === "/gps" || /^\/orders\/[^/]+\/pickup$/.test(path))) return next();
    if (role === "customer" && ((read && ["/vendor-application","/notifications"].includes(path)) ||
        (req.method === "POST" && ["/vendor-application","/notifications/read","/notifications/subscribe","/notifications/unsubscribe"].includes(path)))) return next();
    if (req.method === "POST" && role === "customer" &&
        /^\/orders\/[^/]+\/(cancel|checkout|verify|pickup-code)$/.test(path)) return next();
    if (req.method === "POST" && role === "vendor" &&
        /^\/orders\/[^/]+\/collect$/.test(path)) return next();
    if (role === "customer" && ((read && ["/orders", "/members/me"].includes(path)) ||
        (req.method === "POST" && /^\/(pilot|orders|feedback|route-requests(\/[^/]+\/vote)?|menu\/[^/]+\/rate)$/.test(path)))) return next();
    if (role === "vendor" && ((path === "/orders" && (read || req.method === "POST")) ||
        (req.method === "PATCH" && (/^\/orders\/[^/]+$/.test(path) || path === "/providers/" + providerId)))) return next();
    res.status(403).json({ error: "Access denied" });
  });
}
module.exports = { installSecurity };
