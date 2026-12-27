// No cookies, API keys or customer information are used by this check.
const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");

async function probe(base) {
  const target = new URL(base);
  const local = ["localhost","127.0.0.1"].includes(target.hostname);
  if ((!local && target.protocol !== "https:") || target.origin !== base)
    throw Error("Set an exact HTTPS origin without credentials, paths or trailing slash");
  const request = async path => {
    const response = await fetch(base+path,{redirect:"error",signal:AbortSignal.timeout(8000)});
    assert.equal(response.status,200,path+" unavailable");
    assert.ok(response.headers.get("strict-transport-security"),"Missing HSTS");
    return response;
  };
  const start=performance.now();
  assert.equal((await (await request("/readyz")).json()).status,"ready");
  assert.equal((await (await request("/api/health")).json()).status,"ok");
  const html = await (await request("/")).text();
  const asset = html.match(/src="(\/static\/js\/main\.[a-f0-9]+\.js)"/)?.[1];
  assert.ok(asset && html.includes('id="root"'),"Frontend is missing");
  const js=await request(asset);
  assert.match(js.headers.get("content-type") || "",/javascript/);
  await js.body.cancel();
  if (!local) {
    const insecure = new URL(base);
    insecure.protocol = "http:";
    const redirect = await fetch(insecure,{redirect:"manual",signal:AbortSignal.timeout(8000)});
    assert.ok([301,302,307,308].includes(redirect.status) &&
      new URL(redirect.headers.get("location"),insecure).origin === base,"Expected HTTPS redirect");
  }
  console.log("Readiness, API and frontend passed in",Math.round(performance.now()-start),"ms");
}

async function main() {
  for (let attempt=1;attempt<=4;attempt++) {
    try { await probe(process.env.REFUEL_URL); return; }
    catch (error) {
      if (attempt===4) throw error;
      await delay(5000);
    }
  }
}
if (require.main===module) main().catch(e=>{console.error("Probe failed:",e.message);process.exitCode=1;});
module.exports={probe};
