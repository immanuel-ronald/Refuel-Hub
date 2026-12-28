// Two independent app processes, a shared temporary directory and no real demo writes.
const fs=require("node:fs");
const path=require("node:path");
const {randomUUID}=require("node:crypto");
const assert=require("node:assert/strict");
const {spawnSync}=require("node:child_process");

async function exercise(home,first) {
  const {browser}=await require("./local-demo").run({home,port:0,headless:true});
  try {
    const [admin,vendor,customer]=browser.contexts().map(context=>context.pages()[0]);
    async function api(page,route,data,method=data?"POST":"GET"){
      const response=await page.request.fetch(new URL("/api/"+route,page.url()).href,
        {method,data,headers:{"X-Refuel-Request":"1","Idempotency-Key":randomUUID()}});
      assert.ok(response.ok(),route+" "+response.status());
      return response.json();
    }
    const store=require("./store");
    const initial=await api(admin,"launch");
    assert.equal(initial.sessions.length,1);
    const saved=path.join(home,"state.json");
    if(first) {
      await api(customer,"pilot",{action:"join",source:"Club",accept:true,version:initial.profile.version});
      await api(customer,"orders",{providerId:"prov-truck-1",items:[{id:1,quantity:1}]});
      await api(customer,"vendor-application",{business:"Persistence test",registration:"TEST-01",
        phone:"9876543210",stopId:(await api(customer,"routes")).stops[0].id});
      await api(vendor,"providers/prov-truck-1",{isAvailable:false,status:"Offline"},"PATCH");
      await api(admin,"launch",{action:"release",id:initial.sessions[0].id,open:false});
      await store.run(["menuItems","routeRequests"],true,s=>{
        s.menuItems=s.menuItems.filter(item=>item.id!==2);
        s.routeRequests=[];
      });
      fs.writeFileSync(saved,JSON.stringify(require("./db").snapshot()));
    } else {
      const before=JSON.parse(fs.readFileSync(saved,"utf8"));
      assert.ok(JSON.stringify(require("./db").snapshot())===JSON.stringify(before),"SQLite records changed during restart");
      assert.equal(initial.sessions[0].open,false);
      assert.equal((await api(customer,"pilot")).joined,true);
      assert.equal((await api(customer,"orders")).length,1);
      assert.equal((await api(customer,"vendor-application")).business,"Persistence test");
      assert.equal((await api(vendor,"providers")).find(p=>p.id==="prov-truck-1").isAvailable,false);
      console.log("Restart verified. All saved records unchanged and accessible.");
    }
  } finally { await browser.close(); }
}
if(process.argv[2]==="child") {
  exercise(process.argv[3],process.argv[4]==="first").catch(e=>{console.error(e.message);process.exit(1);});
} else {
  const home=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"refuel-restart-"));
  try {
    for(const stage of ["first","restart"]){
      const result=spawnSync(process.execPath,[__filename,"child",home,stage],{stdio:"inherit",timeout:90000});
      if(result.error) throw result.error;
      assert.equal(result.status,0);
    }
  } finally { fs.rmSync(home,{recursive:true,force:true,maxRetries:3}); }
}
