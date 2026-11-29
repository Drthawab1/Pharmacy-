import {deliverTelegram} from "./telegram-invoice.mjs";
const project = "ronza-pharmacy";
const documents = "https://firestore.googleapis.com/v1/projects/"+project+"/databases/(default)/documents";
const webOrigin = "https://drthawab1.github.io";
const identityKey = "AIzaSyBuBirTRgUUl9t0aJvyhssf3QYaDLmj228";
const vapid = "BC9ggsFL1Hd-Y6fM9BAw5CofoXq4_i3F0LUNK-U2n1Cerg7kgr_7lG2pa4IUL8O7twocrGpDwOnvI2BFleHUi0M";
const labels = {bluetooth_sent:"أُرسلت فاتورة للطابعة",system_completed:"اكتملت طباعة فاتورة",system_dialog_opened:"طُلبت طباعة فاتورة",whatsapp_opened:"فُتحت فاتورة للمشاركة عبر واتساب"};
const id = s => typeof s==="string" && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
const headers = token => ({Authorization:"Bearer "+token,"Content-Type":"application/json"});
function fail(status){throw Object.assign(new Error(),{status});}
async function json(url,options){const res=await fetch(url,options);if(!res.ok)fail(res.status===404?404:502);return res.json();}
function fields(doc){return Object.fromEntries(Object.entries(doc.fields||{}).map(([k,v])=>[k,Object.values(v)[0]]));}
function b64(bytes){return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
const enc=new TextEncoder();
let cached;
async function access(env){
  if(!env.FCM_SERVICE_ACCOUNT)fail(503);
  if(cached && cached.until>Date.now())return cached.token;
  const sa=JSON.parse(env.FCM_SERVICE_ACCOUNT);
  if(sa.project_id!==project)fail(503);
  const now=Math.floor(Date.now()/1000);
  const claims={iss:sa.client_email,scope:"https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600};
  const message=[{alg:"RS256",typ:"JWT"},claims].map(x=>b64(enc.encode(JSON.stringify(x)))).join(".");
  const key=Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----|\s/g,"")),c=>c.charCodeAt(0));
  const algo={name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"};
  const secret=await crypto.subtle.importKey("pkcs8",key,algo,false,["sign"]);
  const assertion=message+"."+b64(await crypto.subtle.sign(algo,secret,enc.encode(message)));
  const result=await json(claims.aud,{method:"POST",body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion})});
  cached={token:result.access_token,until:Date.now()+(result.expires_in-90)*1000};return cached.token;
}
async function find(token,path,collection,field,value){
  const body={structuredQuery:{from:[{collectionId:collection}],where:{fieldFilter:{field:{fieldPath:field},op:"EQUAL",value}}}};
  const result=await json(documents+path+":runQuery",{method:"POST",headers:headers(token),body:JSON.stringify(body)});
  return result.filter(x=>x.document).map(x=>x.document);
}
async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",enc.encode(s))),n=>n.toString(16).padStart(2,"0")).join("");}
async function send(token,device,data){
  const r=await fetch("https://fcm.googleapis.com/v1/projects/"+project+"/messages:send",{method:"POST",headers:headers(token),body:JSON.stringify({message:{token:device,data,android:{priority:"HIGH",ttl:"3600s"},webpush:{headers:{Urgency:"high",TTL:"3600"}}}})});
  if(r.ok)return;
  const problem=await r.json().catch(()=>({}));
  if(problem.error?.details?.some(x=>x.errorCode==="UNREGISTERED"))return "expired";
  fail(502);
}
async function handle(request,env){
  const url=new URL(request.url);
  if(request.method==="GET" && url.pathname==="/health"){
    const status=await env.DB.prepare("SELECT ready,checked FROM sender_status WHERE id=1").first();
    return {service:"ronza-notifications",telegramConfigured:!!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID),senderConfigured:!!env.FCM_SERVICE_ACCOUNT,
      senderAuthorized:!!status?.ready && Date.now()-status.checked<1200000};
  }
  if(request.method!=="POST" || !["/notifications","/telegram"].includes(url.pathname))fail(404);
  const bearer=request.headers.get("Authorization")||"";
  if(!bearer.startsWith("Bearer "))fail(401);
  const who=await fetch("https://identitytoolkit.googleapis.com/v1/accounts:lookup?key="+identityKey,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({idToken:bearer.slice(7)})});
  if(!who.ok)fail(401);
  const uid=(await who.json()).users?.[0]?.localId;if(!id(uid))fail(401);
  const profile=fields(await json(documents+"/users/"+uid,{headers:headers(bearer.slice(7))}));
  if(profile.disabled || !["admin","cashier"].includes(profile.role))fail(403);
  if(url.pathname==="/telegram"){
    if(!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID)fail(503);
    const saleId=url.searchParams.get("sale");
    if(!id(saleId) || request.headers.get("Content-Type")!=="image/jpeg")fail(400);
    const length=Number(request.headers.get("Content-Length"));
    if(!length || length>8000000)fail(413);
    const sale=fields(await json(documents+"/sales/"+saleId,{headers:headers(profile.role==="admin"?bearer.slice(7):await access(env))}));
    if(profile.role!=="admin" && sale.cashierUid!==uid)fail(403);
    return deliverTelegram(env,sale,saleId,new Uint8Array(await request.arrayBuffer()));
  }
  const raw=await request.text();if(raw.length>10000)fail(413);
  const input=JSON.parse(raw).data||{};
  if(input.action!=="receipt"){
    if(profile.role!=="admin")fail(403);
    if(input.action==="key")return {key:vapid};
    if(typeof input.token!=="string"||input.token.length<40||input.token.length>4096)fail(400);
    const db=env.DB, device=input.token;
    if(input.action==="enable")await db.prepare("INSERT INTO devices(token,uid) VALUES(?,?) ON CONFLICT(token) DO UPDATE SET uid=excluded.uid").bind(device,uid).run();
    else if(input.action==="stop")await db.prepare("DELETE FROM devices WHERE token=? AND uid=?").bind(device,uid).run();
    else if(input.action==="test"){
      if(!await db.prepare("SELECT 1 FROM devices WHERE token=? AND uid=?").bind(device,uid).first())fail(403);
      if(await send(await access(env),device,{recipientUid:uid,eventId:crypto.randomUUID(),title:"كاشير رونزا",body:"وصل إشعار الاختبار من الخادم."}))fail(410);
    }else fail(400);
    return {ok:true};
  }
  if(!id(input.saleId)||!id(input.eventId))fail(400);
  const token=await access(env);
  const sale=fields(await json(documents+"/sales/"+input.saleId,{headers:headers(token)}));
  if(sale.lastPrintedBy!==uid || (profile.role!=="admin"&&sale.cashierUid!==uid))fail(403);
  if(sale.lastPrintEventId!==input.eventId || !Object.hasOwn(labels,sale.printStatus))fail(409);
  const stamp=Date.parse(sale.printedAt);if(!Number.isFinite(stamp)||Math.abs(Date.now()-stamp)>3600000)fail(409);
  return dispatch(env,token,sale,input.saleId,input.eventId);
}
async function dispatch(env,token,sale,saleId,actionId){
  const eventId=await hash(saleId+"|"+actionId);
  const accounts=await find(token,"","users","role",{stringValue:"admin"});
  for(const account of accounts){
    if(fields(account).disabled)continue;
    const owner=account.name.split("/").pop();
    const android=await find(token,"/users/"+owner,"devices","enabled",{booleanValue:true});
    const web=await env.DB.prepare("SELECT token FROM devices WHERE uid=?").bind(owner).all();
    const targets=new Set([...android.map(fields).filter(x=>x.platform==="android"),...web.results].map(x=>x.token).filter(Boolean));
    for(const device of targets){
      const key=await hash(eventId+"|"+device), now=Date.now();
      const lock=await env.DB.prepare("INSERT INTO deliveries(id,until) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET until=excluded.until WHERE until < ?").bind(key,now+60000,now).run();
      if(!lock.meta.changes)continue;
      try{
        const result=await send(token,device,{recipientUid:owner,eventId,title:labels[sale.printStatus]+" رقم "+sale.no,body:"المبلغ "+Number(sale.total).toLocaleString("en-US")+" جنيه سوداني • "+String(sale.cashier||"")});
        if(result==="expired")await env.DB.prepare("DELETE FROM devices WHERE uid=? AND token=?").bind(owner,device).run();
        await env.DB.prepare("UPDATE deliveries SET until=? WHERE id=?").bind(now+7200000,key).run();
      }catch(e){await env.DB.prepare("DELETE FROM deliveries WHERE id=?").bind(key).run();throw e;}
    }
  }
  await env.DB.prepare("DELETE FROM deliveries WHERE until < ?").bind(Date.now()-7200000).run();
  return {ok:true};
}
async function poll(env){
  if(!env.FCM_SERVICE_ACCOUNT)return;
  const token=await access(env);
  const cutoff=new Date(Date.now()-180000).toISOString();
  const query={from:[{collectionId:"sales"}],where:{fieldFilter:{field:{fieldPath:"printedAt"},op:"GREATER_THAN",value:{timestampValue:cutoff}}},orderBy:[{field:{fieldPath:"printedAt"},direction:"DESCENDING"}],limit:50};
  const docs=await json(documents+":runQuery",{method:"POST",headers:headers(token),body:JSON.stringify({structuredQuery:query})});
  for(const row of docs){
    if(!row.document)continue;
    const sale=fields(row.document),saleId=row.document.name.split("/").pop();
    if(!id(sale.lastPrintedBy)||!id(sale.lastPrintEventId)||!Object.hasOwn(labels,sale.printStatus))continue;
    const done="poll-"+await hash(saleId+"|"+sale.lastPrintEventId);
    if(await env.DB.prepare("SELECT 1 FROM deliveries WHERE id=? AND until>?").bind(done,Date.now()).first())continue;
    const user=fields(await json(documents+"/users/"+sale.lastPrintedBy,{headers:headers(token)}));
    if(user.disabled||!(user.role==="admin"||(user.role==="cashier"&&sale.cashierUid===sale.lastPrintedBy)))continue;
    await dispatch(env,token,sale,saleId,sale.lastPrintEventId);
    await env.DB.prepare("INSERT OR REPLACE INTO deliveries(id,until) VALUES(?,?)").bind(done,Date.now()+7200000).run();
  }
}
async function tick(env){
  if(!env.FCM_SERVICE_ACCOUNT)return;
  const last=await env.DB.prepare("SELECT ready,checked FROM sender_status WHERE id=1").first();
  if(!last || Date.now()-last.checked>(last.ready?600000:120000)){
    let ready=false;
    try{
      const token=await access(env);
      await json(documents+":runQuery",{method:"POST",headers:headers(token),body:JSON.stringify({structuredQuery:{from:[{collectionId:"users"}],select:{fields:[{fieldPath:"__name__"}]},limit:1}})});
      await json("https://fcm.googleapis.com/v1/projects/"+project+"/messages:send",{method:"POST",headers:headers(token),body:JSON.stringify({validate_only:true,message:{topic:"ronza-service-probe",data:{test:"validation"}}})});
      ready=true;
    }catch{ready=false;}finally{
      await env.DB.prepare("INSERT OR REPLACE INTO sender_status(id,ready,checked) VALUES(1,?,?)").bind(ready?1:0,Date.now()).run();
    }
    if(!ready)return;
  }else if(!last.ready)return;
  await poll(env);
}
export default {async scheduled(_event,env,ctx){ctx.waitUntil(tick(env));},async fetch(req,env){
 const cors={"Access-Control-Allow-Origin":webOrigin,"Access-Control-Allow-Headers":"Authorization, Content-Type","Access-Control-Allow-Methods":"GET, POST, OPTIONS","Cache-Control":"no-store"};
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:cors});
 try{return Response.json({result:await handle(req,env)},{headers:cors});}
 catch(e){return Response.json({error:{message:"تعذر تنفيذ طلب الإشعار",status:e.status||500}},{status:e.status||500,headers:cors});}
}};
