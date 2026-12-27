const {randomUUID} = require("node:crypto");

const csp = [
  "default-src 'self'",
  "frame-src https://*.razorpay.com",
  "connect-src 'self' https://*.razorpay.com https://*.razorpay.in",
  "script-src 'self' https://checkout.razorpay.com https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: https:",
  "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'"
].join("; ");

function install(app, store) {
  let draining = false;
  const production = process.env.NODE_ENV === "production";
  const logging = production && !process.env.NODE_TEST_CONTEXT;
  app.use((req,res,next) => {
    const requestId = randomUUID();
    const start = performance.now();
    res.set({
      "X-Request-Id":requestId, "X-Content-Type-Options":"nosniff",
      "X-Frame-Options":"DENY", "Referrer-Policy":"no-referrer",
      "Permissions-Policy":"camera=(self), geolocation=(self), microphone=()",
      "Content-Security-Policy":csp
    });
    if (production) res.set("Strict-Transport-Security","max-age=31536000");
    if (logging) res.once("finish",()=>{
      const ms = Math.round(performance.now()-start);
      if (res.statusCode < 400 && ms < 1000 && !req.originalUrl.startsWith("/api/")) return;
      // Only log the route pattern, never parameters, location queries or headers.
      const log = {event:"http", requestId, method:req.method, route:req.route?.path || "other",
        status:res.statusCode, ms, level:res.statusCode >= 500 ? "error" : ms >= 1000 ? "warn" : "info"};
      console.log(JSON.stringify(log));
    });
    next();
  });
  app.get("/livez", (req,res)=>res.set("Cache-Control","no-store").json({status:"ok"}));
  app.get("/readyz", async (req,res)=>{
    res.set("Cache-Control","no-store");
    let timer;
    try {
      const available = !draining && await Promise.race([
        store.ready(),
        new Promise(resolve=>{timer=setTimeout(()=>resolve(false),2500);})
      ]);
      if (available && !draining) return res.json({status:"ready"});
    } catch { /* Report only availability to public health probes. */ }
    finally { clearTimeout(timer); }
    res.status(503).json({status:"unavailable"});
  });
  return server=>{
    function stop() {
      if (draining) return;
      draining=true;
      console.log(JSON.stringify({event:"shutdown"}));
      setTimeout(()=>process.exit(1),25000).unref();
      server.close(async error=>{
        try { await store.close(); } catch { process.exitCode=1; }
        if (error) process.exitCode=1;
      });
    }
    process.once("SIGTERM",stop);
    process.once("SIGINT",stop);
  };
}
module.exports={install};
