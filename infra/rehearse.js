// Run only on a development machine. Never use an existing database or live services.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {spawnSync} = require("node:child_process");
const {randomUUID,randomInt} = require("node:crypto");
const {probe} = require("./probe");
const backend = path.resolve(__dirname,"../backend");
const windowsBin = "C:/Program Files/PostgreSQL/17/bin";
const bin = process.env.PG_BIN || (process.platform==="win32" && fs.existsSync(windowsBin) ? windowsBin : "");
const port = randomInt(50000,59000);
const password = randomUUID();
const env = {...process.env};
for (const k of Object.keys(env))
  if (/^(PG|DATABASE_URL|TEST_DATABASE_URL|REHEARSAL_DATABASE_URL|RAZORPAY_|VAPID_|ADMIN_|VENDOR_)/.test(k)) delete env[k];
Object.assign(env,{NODE_ENV:"test",PGUSER:"postgres",PGHOST:"127.0.0.1",PGPORT:String(port),PGPASSWORD:password,PG_BIN:bin});
const dbUrl = name=>"postgresql://postgres:"+password+"@127.0.0.1:"+port+"/"+name;
function run(cmd,args,capture=false) {
  const result=spawnSync(cmd,args,{env,cwd:backend,stdio:capture?"pipe":"inherit",encoding:"utf8",windowsHide:true});
  if (result.error) throw result.error;
  if (result.status!==0) throw Error(path.basename(cmd)+" failed. "+(result.stderr || ""));
  return result.stdout;
}
const pg=(name,...args)=>run(path.join(bin,name),args);
const node=(...args)=>run(process.execPath,args);
async function smoke() {
  // Only the restored copy is exposed to the production-mode application, on loopback.
  for (const k of Object.keys(process.env)) if (/^(RAZORPAY_|VAPID_|VENDOR_|PG)/.test(k)) delete process.env[k];
  Object.assign(process.env,{NODE_ENV:"production",DATABASE_URL:dbUrl("restored"),APP_ORIGIN:"https://rehearsal.invalid",
    ADMIN_EMAIL:"local@example.test",ADMIN_PASSWORD:randomUUID()});
  const {app}=require("../backend/server");
  const server=app.listen(0,"127.0.0.1");
  await require("node:events").once(server,"listening");
  try {
    const url="http://127.0.0.1:"+server.address().port;
    await probe(url);
    const login=await fetch(url+"/api/auth/login",{method:"POST",
      headers:{"Content-Type":"application/json","X-Refuel-Request":"1",Origin:process.env.APP_ORIGIN},
      body:JSON.stringify({email:process.env.ADMIN_EMAIL,password:process.env.ADMIN_PASSWORD})});
    assert.equal(login.status,200);
    const cookie=login.headers.get("set-cookie");
    assert.match(cookie,/; Secure/i);
    const r=await fetch(url+"/api/launch",{headers:{Cookie:cookie.split(";")[0]}});
    assert.equal(r.status,200);
    const report=await r.json();
    assert.equal(report.repeat,1);
    assert.equal(report.sessions.reduce((n,s)=>n+s.gmv,0),378);
    console.log("Restored admin report and production headers verified");
  } finally {
    await new Promise(resolve=>server.close(resolve));
    await require("../backend/store").close();
  }
}
async function main() {
  if (process.argv.includes("--full")) {
    node("--test");
    node(process.env.npm_execpath,"--prefix",path.resolve(backend,"../frontend"),"run","build");
    node("mobile-check.js");
  }
  const root=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"refuel-local-"));
  const data=path.join(root,"data"),dump=path.join(root,"pilot.dump"),pw=path.join(root,"pw");
  let started=false;
  try {
    fs.writeFileSync(pw,password+"\n",{mode:0o600});
    pg("initdb","-D",data,"-U","postgres","--pwfile="+pw,"-A","scram-sha-256","--locale=C","-E","UTF8","--no-sync");
    pg("pg_ctl","-D",data,"-l",path.join(root,"postgres.log"),"-o","-h 127.0.0.1 -p "+port,"-w","start");
    started=true;
    pg("createdb","refuel_rehearsal");
    env.DATABASE_URL=dbUrl("refuel_rehearsal");
    env.REHEARSAL_DATABASE_URL=env.DATABASE_URL;
    node("node_modules/prisma/build/index.js","migrate","deploy");
    node("initialize.js","ensure");
    node("--test","tests/rehearsal.test.js");
    node("initialize.js","ensure");
    node("backup.js",dump);
    pg("createdb","restored");
    pg("pg_restore","-e","--no-owner","-d","restored",dump);
    for (const table of ["Account","Provider","Product","Purchase","OrderLine","Payment","Ledger","Collection"]) {
      const sql='SELECT row_to_json(t)::text FROM "'+table+'" t ORDER BY 1';
      const rows=db=>run(path.join(bin,"psql"),["-XAt","-d",db,"-c",sql],true);
      const before=rows("refuel_rehearsal");
      assert.ok(before.trim() && before===rows("restored"),"Restore mismatch in "+table);
      console.log("Restored",table,before.trim().split("\n").length,"rows");
    }
    await smoke();
  } finally {
    if (started) pg("pg_ctl","-D",data,"-m","fast","-w","stop");
    if (!fs.existsSync(path.join(data,"postmaster.pid"))) fs.rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
}
main().catch(e=>{console.error(e.message.replaceAll(password,"[redacted]"));process.exitCode=1;});
