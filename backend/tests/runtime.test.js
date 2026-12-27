const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const runtime = require("../runtime");

test("readiness tracks database health while liveness stays independent", async t => {
  const app = express();
  const store = {ready:async()=>true};
  process.env.NODE_ENV = "production";
  runtime.install(app,store);
  const server = await new Promise(resolve=>{
    const s = app.listen(0,"127.0.0.1",()=>resolve(s));
  });
  t.after(()=>server.close());
  const get = path=>fetch("http://127.0.0.1:"+server.address().port+path);
  const healthy = await get("/readyz");
  assert.equal(healthy.status,200);
  assert.equal(healthy.headers.get("cache-control"),"no-store");
  assert.match(healthy.headers.get("strict-transport-security"),/max-age=/);
  assert.match(healthy.headers.get("content-security-policy"),/frame-ancestors 'none'/);
  const requestId = healthy.headers.get("x-request-id");
  assert.ok(requestId);
  store.ready=async()=>false;
  assert.equal((await get("/readyz")).status,503);
  store.ready=async()=>{throw Error("sensitive database details");};
  assert.deepEqual(await (await get("/readyz")).json(),{status:"unavailable"});
  const live = await get("/livez");
  assert.notEqual(live.headers.get("x-request-id"),requestId);
  assert.equal(live.status,200);
});
