const {chromium}=require("playwright-core");
const crypto=require("node:crypto");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const http=require("node:http");
const assert=require("node:assert/strict");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"rh-browser-"));
const server=http.createServer();
const password=crypto.randomUUID();
let browser;
async function run() {
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  const origin="http://127.0.0.1:"+server.address().port;
  for (const name of Object.keys(process.env)) if (/^(DATABASE_URL|RAZORPAY_|VAPID_|VENDOR_)/.test(name)) delete process.env[name];
  Object.assign(process.env,{NODE_ENV:"development",APP_ORIGIN:origin,REFUELHUB_DB_FILE:path.join(dir,"test.db"),
    ADMIN_EMAIL:"ops@example.test",ADMIN_PASSWORD:password});
  server.on("request",require("./server").app);
  browser=await chromium.launch({channel:"chrome",headless:true});
  const errors=[];
  async function phone() {
    const context=await browser.newContext({viewport:{width:375,height:812},isMobile:true,hasTouch:true,
      geolocation:{latitude:12.9757,longitude:77.5929,accuracy:12},permissions:["geolocation"]});
    await context.route("**/*",route=>route.request().url().startsWith(origin+"/")?route.continue():route.abort());
    const page=await context.newPage();
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(7000);
    return page;
  }
  const user=await phone(), admin=await phone();
  async function send(page,url,body,method="POST") {
    const r=await page.request.fetch(origin+"/api/"+url,{method,data:body,headers:{"X-Refuel-Request":"1","Idempotency-Key":crypto.randomUUID()}});
    assert.ok(r.ok(),url+" "+r.status());
    return r.json();
  }
  const fits=async (page,label)=>{
    const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
    assert.ok(overflow<=1,label+" horizontal overflow "+overflow);
    console.log(label,"fits");
  };
  await send(user,"auth/register",{email:"runner@example.test",name:"Mobile Runner",password});
  await send(admin,"auth/login",{email:process.env.ADMIN_EMAIL,password});
  const o=await send(user,"orders",{providerId:"prov-truck-1",items:[{id:1,quantity:1}]});
  for(const status of ["preparing","ready"]) await send(admin,"orders/"+o.id,{status},"PATCH");
  await send(admin,"orders/"+o.id+"/collect",{});
  await user.goto(origin+"/athlete?tab=orders");
  await user.getByText("Show pickup QR").click();
  await fits(user,"customer orders");
  const code=await user.locator(".pickup-pass strong").innerText();
  const image=await user.locator(".pickup-pass svg").screenshot();
  await admin.goto(origin+"/vendor");
  await admin.locator(".sidebar-nav").getByText("Orders & Pre-Orders").click();
  await admin.getByText("Verify pickup",{exact:true}).waitFor();
  await fits(admin,"crew orders");
  await admin.getByText("Verify pickup",{exact:true}).click();
  await admin.evaluate(async data=>{
    const image=new Image();
    image.src="data:image/png;base64,"+data;
    await image.decode();
    const canvas=document.createElement("canvas");
    canvas.width=canvas.height=420;
    const ctx=canvas.getContext("2d");
    navigator.mediaDevices.getUserMedia=async ()=>{
      const stream=canvas.captureStream(12);
      const paint=()=>{ctx.drawImage(image,0,0,420,420);if(stream.active)requestAnimationFrame(paint);};
      paint();
      return stream;
    };
  },image.toString("base64"));
  await admin.getByText("Scan with camera").click();
  await admin.getByText(/QR read/).waitFor();
  assert.equal(await admin.locator(".ops-dialog input").inputValue(),code);
  await admin.getByText("Verify and complete pickup").click();
  await admin.locator(".ops-dialog").waitFor({state:"detached"});
  const orders=await send(user,"orders",undefined,"GET");
  assert.equal(orders[0].status,"completed");
  console.log("QR scan and pickup verified");
  await admin.locator(".sidebar-nav").getByText("Live GPS & Route").click();
  await admin.getByText("Share live GPS").click();
  await admin.getByText(/Shared at/).waitFor();
  await admin.getByText("Stop sharing").click();
  await user.locator(".customer-app-actions").getByText(/Alerts/).click();
  await user.getByText("Mark all read").click();
  await user.getByText("Close",{exact:true}).click();
  for (const button of await user.locator(".athlete-mobile-nav button").all()) {
    const label=await button.innerText();
    await button.click();
    await fits(user,label);
  }
  await admin.locator(".sidebar-nav").getByText("Pilot & launch").click();
  await admin.getByText("Compliance",{exact:true}).click();
  for (const [field,value] of Object.entries({operator:"Example",address:"Test",officer:"Test",phone:"1234567890",
    email:"help@example.test",notice:"Test only"})) await admin.locator("[name="+field+"]").fill(value);
  await admin.getByText("Publish notice and pause windows").click();
  await admin.getByText("Saved",{exact:true}).waitFor();
  await fits(admin,"pilot compliance");
  await send(admin,"launch",{action:"schedule",providerId:"prov-truck-1",productId:1,price:69,
    site:"Test site",capacity:1,cost:3,fixed:10,day:"2099-01-01",start:"08:00",end:"09:00",
    seller:"Fixture",licence:"12345678901234",food:"Test"});
  await admin.getByText("Refresh",{exact:true}).click();
  await admin.getByText("Results",{exact:true}).click();
  await admin.locator("[name=evidence]").fill("Private review");
  await admin.locator("[name=reviewed]").check();
  await admin.getByText("Publish window",{exact:true}).click();
  await admin.getByText("Pause reservations").waitFor();
  await user.goto(origin+"/athlete?tab=pilot");
  await user.locator("[name=source]").selectOption("Club");
  await user.locator("[name=accept]").check();
  await user.getByText("Join the pilot",{exact:true}).click();
  await fits(user,"pilot enrolment");
  await user.getByText(/Reserve for/).click();
  await user.locator(".athlete-mobile-nav button.active").filter({hasText:"Orders"}).waitFor();
  await user.locator(".athlete-mobile-nav button").last().click();
  await user.getByText("Become a vendor").waitFor();
  await user.locator('[name=business]').fill("Mobile Kitchen");
  await user.locator('[name=phone]').fill("9876543210");
  await user.locator('[name=registration]').fill("FIXTURE-01");
  await user.getByText("Submit for review").click();
  await user.getByText(/Mobile Kitchen · pending/).waitFor();
  await admin.locator(".sidebar-nav").getByText("Vendor applications").click();
  admin.once("dialog",dialog=>dialog.accept());
  await admin.getByText("Approve",{exact:true}).click();
  await admin.getByText("Revoke access").waitFor();
  await user.locator(".athlete-mobile-nav button").first().click();
  await user.locator(".athlete-mobile-nav button").last().click();
  await user.getByText("Enter vendor console").click();
  await user.getByText("Start service",{exact:true}).waitFor();
  await fits(user,"approved vendor");
  assert.deepEqual(errors,[]);
  console.log("GPS, alerts and onboarding verified");
}
run().catch(error=>{console.error(error);process.exitCode=1;}).finally(async()=>{
  await browser?.close();
  server.closeAllConnections();
  server.close();
  fs.rmSync(dir,{recursive:true,force:true});
});
