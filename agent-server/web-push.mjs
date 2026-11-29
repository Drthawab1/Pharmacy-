import {registerDevice,wakePersonalDevices} from "./personal-push.mjs";
const utf=new TextEncoder();
const pack=(...parts)=>Uint8Array.from(parts.flatMap(x=>Array.from(x)));
const base=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const unbase=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),x=>x.charCodeAt(0));
const fail=status=>{throw Object.assign(Error("Push"),{status});};
const b64json=o=>base(utf.encode(JSON.stringify(o)));
const epoch=()=>Math.floor(Date.now()/1000);
async function hkdf(ikm,salt,info,size){
  const key=await crypto.subtle.importKey("raw",ikm,"HKDF",false,["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({name:"HKDF",hash:"SHA-256",salt,info},key,size*8));
}
// RFC 8291 section 3.4 and RFC 8188 single record.
export async function encryptedPush(sub,message){
  const receiver=unbase(sub.p256dh),auth=unbase(sub.auth);
  const recipient=await crypto.subtle.importKey("raw",receiver,{name:"ECDH",namedCurve:"P-256"},false,[]);
  const pair=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  const publicKey=new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey));
  const shared=await crypto.subtle.deriveBits({name:"ECDH",public:recipient},pair.privateKey,256);
  const ikm=await hkdf(shared,auth,pack(utf.encode("WebPush: info\0"),receiver,publicKey),32),salt=crypto.getRandomValues(new Uint8Array(16));
  const contentKey=await hkdf(ikm,salt,utf.encode("Content-Encoding: aes128gcm\0"),16);
  const iv=await hkdf(ikm,salt,utf.encode("Content-Encoding: nonce\0"),12);
  const key=await crypto.subtle.importKey("raw",contentKey,"AES-GCM",false,["encrypt"]);
  const plaintext=pack(utf.encode(JSON.stringify(message)),[2]);
  const ciphertext=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,plaintext);
  return pack(salt,[0,0,16,0,65],publicKey,new Uint8Array(ciphertext));
}
function allowed(endpoint){
  try{const u=new URL(endpoint);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&u.pathname.length>2&&
    (u.hostname==="web.push.apple.com"||u.hostname.endsWith(".push.apple.com")||u.hostname==="fcm.googleapis.com"||u.hostname==="updates.push.services.mozilla.com");}catch{return false;}
}
function publicVapid(jwk){return base(pack([4],unbase(jwk.x),unbase(jwk.y)));}
export async function sendWebPush(env,sub,payload){
  if(!allowed(sub.endpoint))return 400;
  const jwk=JSON.parse(env.RONZA_WEB_PUSH_JWK);
  const signing=await crypto.subtle.importKey("jwk",jwk,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const jwt=b64json({typ:"JWT",alg:"ES256"})+"."+b64json({aud:new URL(sub.endpoint).origin,exp:epoch()+3600,sub:"https://drthawab1.github.io/Pharmacy-/"});
  const sig=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},signing,utf.encode(jwt));
  // Workers supports manual redirect handling. Never forward a signed push to another origin.
  const res=await fetch(sub.endpoint,{method:"POST",redirect:"manual",headers:{Authorization:"vapid t="+jwt+"."+base(sig)+", k="+publicVapid(jwk),"Content-Encoding":"aes128gcm","Content-Type":"application/octet-stream",TTL:"86400",Urgency:"high",...(payload.sync?{Topic:"ronza-inbox"}:{})},body:await encryptedPush(sub,payload)});
  return res.status;
}
export async function pushAction(env,input,uid){
  if(!env.RONZA_WEB_PUSH_JWK)fail(503);
  const db=env.DB;
  if(input.action==="agentPushKey")return {key:publicVapid(JSON.parse(env.RONZA_WEB_PUSH_JWK))};
  if(input.action==="agentPushRegister"){
    const {endpoint,keys}=input.subscription||{};
    if(typeof endpoint!=="string"||endpoint.length>2048||!allowed(endpoint)||!/^[A-Za-z0-9_-]{87}$/.test(keys?.p256dh)||!/^[A-Za-z0-9_-]{22}$/.test(keys?.auth))fail(400);
    await crypto.subtle.importKey("raw",unbase(keys.p256dh),{name:"ECDH",namedCurve:"P-256"},false,[]);
    const upsert=db.prepare("INSERT INTO ronza_push_device(endpoint,uid,p256dh,auth,created) VALUES(?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET uid=excluded.uid,p256dh=excluded.p256dh,auth=excluded.auth").bind(endpoint,uid,keys.p256dh,keys.auth,Date.now());
    await registerDevice(db,upsert,endpoint,uid,input.personalKey);
    return {registered:true,personal:input.personalKey!==undefined};
  }
  if(typeof input.endpoint!=="string")fail(400);
  const row=await db.prepare("SELECT * FROM ronza_push_device WHERE uid=? AND endpoint=?").bind(uid,input.endpoint).first();
  if(input.action==="agentPushStatus")return {registered:!!row};
  if(input.action==="agentPushStop"){
    await db.batch([db.prepare("DELETE FROM ronza_push_job WHERE endpoint=? AND uid=?").bind(input.endpoint,uid),db.prepare("DELETE FROM ronza_push_device WHERE endpoint=? AND uid=?").bind(input.endpoint,uid)]);
    return {stopped:true};
  }
  if(input.action!=="agentPushTest"||!row)fail(409);
  const status=await sendWebPush(env,row,{uid,title:"إشعار تجريبي من صيدلية رونزا",body:"هذا الجهاز يستقبل إشعارات فواتير الصيادلة.",tag:"ronza-push-test"});
  if(status===410||status===404){
    await db.prepare("DELETE FROM ronza_push_device WHERE endpoint=? AND uid=?").bind(row.endpoint,uid).run();
    fail(410);
  }
  if(status<200||status>=300)fail(502);return {accepted:true};
}
export async function sendPendingWebPush(env){
  if(!env.RONZA_WEB_PUSH_JWK)return;
  const db=env.DB,now=Date.now();
  await wakePersonalDevices(env,sendWebPush,now);
  const {results}=await db.prepare("SELECT j.*,d.p256dh,d.auth FROM ronza_push_job j JOIN ronza_push_device d ON j.endpoint=d.endpoint AND j.uid=d.uid WHERE j.due<=? AND j.created>=? AND NOT EXISTS (SELECT 1 FROM ronza_push_personal p WHERE p.endpoint=j.endpoint AND p.uid=j.uid) ORDER BY j.created LIMIT 10").bind(now,now-86400000).all();
  for(const j of results){
    const claim=await db.prepare("UPDATE ronza_push_job SET due=?,attempts=attempts+1 WHERE sale=? AND endpoint=? AND due=?").bind(now+90000,j.sale,j.endpoint,j.due).run();if(!claim.meta.changes)continue;
    let status=503;
    try{status=await sendWebPush(env,j,{uid:j.uid,title:"فاتورة بيع رقم "+j.no,body:String(j.cashier||"صيدلي رونزا").slice(0,80)+" • "+Number(j.total).toLocaleString("ar-EG")+" جنيه",tag:"ronza-sale-"+j.sale});}catch{}
    if(status===404||status===410)await db.prepare("DELETE FROM ronza_push_device WHERE endpoint=? AND uid=?").bind(j.endpoint,j.uid).run();
    if(status>=200&&status<300||status===404||status===410)await db.prepare("DELETE FROM ronza_push_job WHERE sale=? AND endpoint=?").bind(j.sale,j.endpoint).run();
    else await db.prepare("UPDATE ronza_push_job SET due=? WHERE sale=? AND endpoint=?").bind(now+Math.min(1800000,30000*2**Math.min(j.attempts,6)),j.sale,j.endpoint).run();
  }
  await db.prepare("DELETE FROM ronza_push_job WHERE created<? AND NOT EXISTS (SELECT 1 FROM ronza_push_personal p WHERE p.endpoint=ronza_push_job.endpoint AND p.uid=ronza_push_job.uid)").bind(now-86400000).run();
}

// Native Android registers its FCM device with the cashier's existing session.
export async function sendNativeSales(env,sendSale){
  const now=Date.now(),db=env.DB;
  await db.prepare("DELETE FROM ronza_native_sale WHERE created<?").bind(now-3600000).run();
  const ready=await db.prepare("SELECT ready,checked FROM sender_status WHERE id=1").first();
  if(!ready?.ready||ready.checked<now-1200000)return;
  const rows=await db.prepare("SELECT * FROM ronza_native_sale WHERE due<=? ORDER BY created LIMIT 3").bind(now).all();
  for(const row of rows.results){
    const claim=await db.prepare("UPDATE ronza_native_sale SET due=? WHERE sale=? AND due=?").bind(now+90000,row.sale,row.due).run();
    if(!claim.meta.changes)continue;
    await sendSale({printStatus:"sale_committed",no:row.no,cashier:row.cashier,total:row.total},row.sale);
    await db.prepare("DELETE FROM ronza_native_sale WHERE sale=?").bind(row.sale).run();
  }
}
