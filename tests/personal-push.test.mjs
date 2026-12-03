import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {DatabaseSync} from "node:sqlite";
import {registerDevice,deviceInbox,wakePersonalDevices} from "../agent-server/personal-push.mjs";
import {sendPendingWebPush} from "../agent-server/web-push.mjs";

function database() {
  const sql=new DatabaseSync(":memory:");
  sql.exec("CREATE TABLE invoice_outbox(id TEXT PRIMARY KEY,no TEXT,payload TEXT,created TEXT)");
  sql.exec(readFileSync(new URL("../agent-server/web-push-schema.sql",import.meta.url),"utf8"));
  const prepare = (query, args=[]) => ({
    bind:(...args)=>prepare(query,args),
    all:()=>({results:sql.prepare(query).all(...args)}),
    run:()=>({meta:sql.prepare(query).run(...args)})
  });
  const db={prepare,batch:qs=>qs.map(q=>q.all())};
  return {sql,db,env:{DB:db}};
}
async function enroll(db,endpoint,uid,key) {
  const upsert=db.prepare("INSERT OR REPLACE INTO ronza_push_device VALUES(?,?,?, ?,?)").bind(endpoint,uid,"public","auth",0);
  await registerDevice(db,upsert,endpoint,uid,key);
}
const secret="ab".repeat(32);
const headers={"Cache-Control":"no-store"};
const request=(key,seen=[])=>new Request("https://example.org/sales-inbox",{method:"POST",
  headers:{Authorization:"Bearer "+key},body:JSON.stringify({seen})});

test("offline personal sales survive cleanup and provider acceptance until this device acknowledges",async()=>{
  const {db,env,sql}=database();
  await enroll(db,"device1","manager",secret);
  await enroll(db,"device2","manager","cd".repeat(32));
  await enroll(db,"shared","manager");
  for(let i=1;i<=40;i++)sql.prepare("INSERT INTO invoice_outbox VALUES(?,?,?,?)").run("sale-"+i,String(i),JSON.stringify({cashier:"Gedo",total:1200*i}),"2026-01-01T01:00:00Z");
  let wakes=0;
  await wakePersonalDevices(env,async()=>{wakes++;return 201;},Date.now());
  assert.equal(wakes,2);
  await sendPendingWebPush({...env,RONZA_WEB_PUSH_JWK:"{}"});
  assert.equal(sql.prepare("SELECT count(*) n FROM ronza_push_job").get().n,80);
  assert.equal((await deviceInbox(request("00".repeat(32)),env,headers)).status,403);
  let page=await (await deviceInbox(request(secret),env,headers)).json();
  assert.equal(page.count,40);assert.equal(page.items.length,32);
  assert.equal(page.items[0].no,"1");assert.equal(page.items.at(-1).no,"32");
  const seen=page.items.map(i=>i.sale);
  page=await (await deviceInbox(request(secret,seen),env,headers)).json();
  assert.equal(page.count,8);assert.equal(page.items[0].no,"33");
  assert.equal((await (await deviceInbox(request(secret,seen),env,headers)).json()).count,8);
  assert.equal((await (await deviceInbox(request("cd".repeat(32)),env,headers)).json()).count,40);
  sql.prepare("DELETE FROM ronza_push_device WHERE endpoint=?").run("device1");
  assert.equal((await deviceInbox(request(secret),env,headers)).status,403);
  sql.close();
});

test("a signed-out device replays sales in order, resumes a broken acknowledgement, and suppresses repeats",async()=>{
  const data=new Map();
  const cache={match:async k=>data.has(k)?Response.json(data.get(k)):undefined,
    put:async(k,v)=>data.set(k,await v.json()),delete:async k=>data.delete(k)};
  const self={location:{href:"https://example.org/cashier/sw.js"}};
  const pending=new Map([5,6,7].map(no=>[String(no),{sale:String(no),no,cashier:"Gedo",total:136000}]));
  let offline=true,interrupt=false;
  const fetch=async(_,opts)=>{
    if(offline)throw Error("offline");
    const {seen}=JSON.parse(opts.body);
    if(interrupt && seen.length){interrupt=false;throw Error("lost acknowledgement");}
    for(const id of seen)pending.delete(id);
    return Response.json({items:[...pending.values()],count:pending.size});
  };
  vm.runInNewContext(readFileSync(new URL("../personal-inbox.js",import.meta.url),"utf8"),
    {self,fetch,caches:{open:async()=>cache},URL,Response});
  const printed=[];
  const reg={showNotification:async(t,p)=>printed.push([t,p.body,p.tag])};
  await self.RonzaInbox.setDevice({uid:"manager",key:secret});
  await assert.rejects(self.RonzaInbox.sync(reg));
  offline=false;interrupt=true;
  await assert.rejects(self.RonzaInbox.sync(reg));
  await Promise.all([self.RonzaInbox.sync(reg),self.RonzaInbox.sync(reg)]);
  assert.deepEqual(printed.map(n=>n[2]),["ronza-sale-5","ronza-sale-6","ronza-sale-7"]);
  assert.ok(printed[2][1].endsWith("3 من 3"));assert.equal(pending.size,0);
  await self.RonzaInbox.clear();
  assert.equal(await self.RonzaInbox.sync(reg),0);
});

test("an expired subscription retains new sales and moves only this installation's pending invoices",async()=>{
  const {db,env,sql}=database(),now=Date.now();
  await enroll(db,"old","manager",secret);
  await enroll(db,"second","manager","cd".repeat(32));
  const sale=id=>sql.prepare("INSERT INTO invoice_outbox VALUES(?,?,?,?)")
    .run(String(id),String(id),JSON.stringify({cashier:"Test",total:250}),new Date(now).toISOString());
  sale(1); sale(2);
  await deviceInbox(request(secret,["1"]),env,headers);
  await wakePersonalDevices(env,async(_,d,p)=>{
    if(d.endpoint==="old")assert.equal(p.tag,"ronza-sale-2");
    return d.endpoint==="old"?410:201;
  },now);
  sale(3);
  assert.equal(sql.prepare("SELECT wake_after FROM ronza_push_personal WHERE endpoint='old'").get().wake_after,-1);
  await enroll(db,"new","manager",secret);
  const page=async key=>(await (await deviceInbox(request(key),env,headers)).json()).items.map(i=>i.sale);
  assert.deepEqual(await page(secret),["2","3"]);
  assert.deepEqual(await page("cd".repeat(32)),["1","2","3"]);
  assert.equal(sql.prepare("SELECT count(*) n FROM ronza_push_device WHERE endpoint='old'").get().n,0);
  await deviceInbox(request(secret,["2","3"]),env,headers);
  await enroll(db,"new","manager",secret);
  assert.deepEqual(await page(secret),[]);
  sql.close();
});

test("background rotation requires the old device credential and can retry after a lost response",async()=>{
  const {db,env,sql}=database();
  const old="https://web.push.apple.com/previous",endpoint="https://web.push.apple.com/renewed";
  await enroll(db,old,"manager",secret);
  sql.prepare("INSERT INTO invoice_outbox VALUES(?,?,?,?)").run("abc","2",'{"total":15}',new Date().toISOString());
  const kp=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  const keys={p256dh:Buffer.from(await crypto.subtle.exportKey("raw",kp.publicKey)).toString("base64url"),auth:Buffer.alloc(16,1).toString("base64url")};
  const rotate=key=>deviceInbox(new Request("https://example.org/sales-inbox",{method:"POST",headers:{Authorization:"Bearer "+key},body:JSON.stringify({previousEndpoint:old,subscription:{endpoint,keys}})}),env,headers);
  assert.equal((await rotate("bc".repeat(32))).status,403);
  assert.equal((await rotate(secret)).status,204);
  assert.equal((await rotate(secret)).status,204);
  assert.equal(sql.prepare("SELECT endpoint FROM ronza_push_job").get().endpoint,endpoint);
  const page=await (await deviceInbox(request(secret),env,headers)).json();
  assert.equal(page.items[0].no,"2");
  sql.close();
});
