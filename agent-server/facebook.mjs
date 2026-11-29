const apiVersion=env=>env.META_GRAPH_VERSION||"v25.0";
const callback="https://ronza-notifications.eljawaby.workers.dev/agent/facebook/connect";
const fail=status=>{throw Object.assign(Error("Facebook integration"),{status});};
const enc=new TextEncoder();
const stateId=()=>crypto.randomUUID().replaceAll("-","");
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const b64=data=>btoa(Array.from(new Uint8Array(data),n=>String.fromCharCode(n)).join(""));
async function tokenKey(env){
  const digest=await crypto.subtle.digest("SHA-256",enc.encode("ronza/page/v1/"+env.META_APP_SECRET));
  return crypto.subtle.importKey("raw",digest,"AES-GCM",false,["encrypt","decrypt"]);
}
async function seal(env,text){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  return b64(iv)+"."+b64(await crypto.subtle.encrypt({name:"AES-GCM",iv},await tokenKey(env),enc.encode(text)));
}
async function open(env,cipher){
  const [iv,body]=cipher.split(".");
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes(iv)},await tokenKey(env),bytes(body)));
}
async function graph(env,path,token,options={}){
  const res=await fetch("https://graph.facebook.com/"+apiVersion(env)+"/"+path,{...options,headers:{...options.headers,...(token?{Authorization:"Bearer "+token}:{})}});
  if(!res.ok)fail(502);
  const json=await res.json();if(json.error)fail(502);return json;
}
const pageRow=env=>env.DB.prepare("SELECT * FROM ronza_page WHERE id=1").first();
export async function pageCredentials(env){
  const p=await pageRow(env);
  if(p?.page_id && p.cipher && env.META_APP_SECRET)return {id:p.page_id,token:await open(env,p.cipher),phones:p.phones,replies:p.replies};
  if(env.META_PAGE_ID && env.META_PAGE_TOKEN)return {id:env.META_PAGE_ID,token:env.META_PAGE_TOKEN,phones:p?.phones||"",replies:p?.replies||0};
  return null;
}
export async function facebookAction(env,input,uid){
  const db=env.DB;
  if(["agentFacebookPhoto","agentFacebookSavePhoto"].includes(input.action)){
    if(typeof input.product!=="string"||!/^[A-Za-z0-9_-]{1,128}$/.test(input.product))fail(400);
    if(input.action==="agentFacebookPhoto"){
      const row=await db.prepare("SELECT jpeg FROM ronza_creative WHERE product=?").bind(input.product).first();return {jpeg:row?.jpeg||""};
    }
    if(!validJpeg(input.jpeg))fail(400);
    await db.prepare("INSERT INTO ronza_creative VALUES(?,?) ON CONFLICT(product) DO UPDATE SET jpeg=excluded.jpeg").bind(input.product,input.jpeg).run();return {ok:true};
  }
  if(input.action==="agentFacebookStatus"){
    const p=await pageRow(env);
    const opts=await db.prepare("SELECT page_id,name FROM ronza_page_option WHERE uid=? AND expires>? ORDER BY name").bind(uid,Date.now()).all();
    return {setup:!!(env.META_APP_ID && env.META_APP_SECRET),page:p?.name||"",phones:p?.phones||"",replies:!!p?.replies,options:opts.results,callback,webhook:callback.replace("/connect","/messages")};
  }
  if(input.action==="agentFacebookConnect"){
    if(!env.META_APP_ID || !env.META_APP_SECRET)fail(409);
    const state=stateId();
    await db.batch([db.prepare("DELETE FROM ronza_page_state WHERE expires<? OR uid=?").bind(Date.now(),uid),db.prepare("INSERT INTO ronza_page_state VALUES(?,?,?)").bind(state,uid,Date.now()+600000)]);
    const args=new URLSearchParams({client_id:env.META_APP_ID,redirect_uri:callback,state,response_type:"code",scope:"pages_show_list,pages_read_engagement,pages_manage_posts,pages_manage_metadata,pages_messaging"});
    return {url:"https://www.facebook.com/"+apiVersion(env)+"/dialog/oauth?"+args};
  }
  if(input.action==="agentFacebookSelect"){
    const p=await db.prepare("SELECT * FROM ronza_page_option WHERE uid=? AND page_id=? AND expires>?").bind(uid,String(input.page),Date.now()).first();if(!p)fail(409);
    const token=await open(env,p.cipher);
    await graph(env,p.page_id+"/subscribed_apps",token,{method:"POST",body:new URLSearchParams({subscribed_fields:"messages"})});
    await db.batch([db.prepare("INSERT INTO ronza_page(id,page_id,name,cipher) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET page_id=excluded.page_id,name=excluded.name,cipher=excluded.cipher").bind(p.page_id,p.name,p.cipher),db.prepare("DELETE FROM ronza_page_option WHERE uid=?").bind(uid)]);
    return {ok:true};
  }
  if(input.action==="agentFacebookSettings"){
    const phones=String(input.phones||"").split(/[,،\n]/).map(s=>s.trim().replace(/[ -]/g,"")).filter(Boolean);
    if(!phones.length||phones.length>4||phones.some(t=>!/^\+?\d{7,15}$/.test(t)))fail(400);
    await db.prepare("INSERT INTO ronza_page(id,phones,replies) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET phones=excluded.phones,replies=excluded.replies").bind(phones.join("، "),Number(input.replies===true)).run();
    return {ok:true};
  }
  if(input.action==="agentFacebookBackdrop"){
    const day=new Date().toISOString().slice(0,10);
    const claim=await db.prepare("INSERT INTO agent_quota(day,calls) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET calls=calls+1 WHERE calls<5").bind("art:"+day).run();
    if(!claim.meta.changes)fail(429);
    const r=await env.AI.run("@cf/black-forest-labs/flux-1-schnell",{prompt:"A refined mint and warm ivory studio set for a Khartoum beauty retail promotion. A single low travertine plinth, daylight and subtle botanical shadows. Empty display surface. No products, no packaging, no people, no words, no logos.",steps:4});
    if(!r.image)fail(502);return {image:"data:image/jpeg;base64,"+r.image};
  }
  fail(400);
}
export async function fbCallback(req,env){
  if(req.method!=="GET" || !env.META_APP_SECRET)fail(403);
  const u=new URL(req.url),state=u.searchParams.get("state")||"";
  const row=await env.DB.prepare("DELETE FROM ronza_page_state WHERE state=? AND expires>? RETURNING uid").bind(state,Date.now()).first();
  if(!row || !u.searchParams.get("code"))fail(403);
  const oauth=params=>graph(env,"oauth/access_token",null,{method:"POST",body:new URLSearchParams({client_id:env.META_APP_ID,client_secret:env.META_APP_SECRET,...params})});
  const short=await oauth({redirect_uri:callback,code:u.searchParams.get("code")});
  const long=await oauth({grant_type:"fb_exchange_token",fb_exchange_token:short.access_token});
  let after=null,pages=[];
  do{
    const result=await graph(env,"me/accounts?fields=id,name,access_token&limit=100"+(after?"&after="+encodeURIComponent(after):""),long.access_token);
    pages.push(...(result.data||[]));after=result.paging?.next?result.paging.cursors?.after:null;
  }while(after&&pages.length<500);
  const statements=[env.DB.prepare("DELETE FROM ronza_page_option WHERE uid=? OR expires<?").bind(row.uid,Date.now())];
  for(const p of pages.filter(p=>/^\d+$/.test(p.id)&&p.access_token).slice(0,90))statements.push(env.DB.prepare("INSERT INTO ronza_page_option VALUES(?,?,?,?,?)").bind(row.uid,p.id,String(p.name).slice(0,150),await seal(env,p.access_token),Date.now()+900000));
  await env.DB.batch(statements);
  return new Response("ارجع إلى كاشير رونزا واضغط «تحديث الصفحات» لاختيار صفحة الصيدلية.",{headers:{"Content-Type":"text/plain;charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
}
export function customerReply(text,phones){
  const tail=" تواصل مع الصيدلية على "+phones+".";
  if(/جرع|علاج|وجع|ألم|الم |حامل|حمل|رضاع|مرض|دواء|وصف|اعراض|أعراض|حساسي|dose|pain|medicine/i.test(text))return "سلامتك. الصيدلي يقدر يراجع استفسارك معك مباشرة."+tail;
  if(/سعر|بكم|عرض|توفر|متوفر|توصيل|price|deliver/i.test(text))return "يا مرحب بيك في رونزا! اكتب اسم الصنف أو أرسل صورته عشان الفريق يؤكد ليك السعر والتوفر والتوصيل."+tail;
  if(/شكرا|شكراً|تسلم|thanks/i.test(text))return "العفو يا زول، نورت رونزا 😊";
  return "يا مرحب بيك في صيدلية رونزا 😊 أنا مساعد الصفحة. كيف نقدر نخدمك؟"+tail;
}
export async function messenger(req,env){
  const url=new URL(req.url);
  if(req.method==="GET"){
    if(!env.META_WEBHOOK_VERIFY || url.searchParams.get("hub.verify_token")!==env.META_WEBHOOK_VERIFY || url.searchParams.get("hub.mode")!=="subscribe")fail(403);
    return new Response(url.searchParams.get("hub.challenge"));
  }
  if(req.method!=="POST"||!env.META_APP_SECRET)fail(403);
  const sig=req.headers.get("x-hub-signature-256")||"";if(!/^sha256=[a-f0-9]{64}$/.test(sig))fail(403);
  const raw=await req.arrayBuffer();if(raw.byteLength>1000000)fail(413);
  const key=await crypto.subtle.importKey("raw",enc.encode(env.META_APP_SECRET),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  if(!await crypto.subtle.verify("HMAC",key,Uint8Array.from(sig.slice(7).match(/../g),s=>parseInt(s,16)),raw))fail(403);
  const data=JSON.parse(new TextDecoder().decode(raw)),page=await pageCredentials(env);
  if(data.object!=="page"||!page?.replies||!page.phones)return new Response("ok");
  for(const e of data.entry||[])for(const m of e.messaging||[]){
    if(e.id!==page.id||m.recipient?.id!==page.id||!m.message?.mid||m.message.is_echo||!/^\d+$/.test(m.sender?.id)||!Number.isFinite(m.timestamp)||Date.now()-m.timestamp>23*3600000)continue;
    const lock=await env.DB.prepare("INSERT OR IGNORE INTO ronza_message(mid,created) VALUES(?,?)").bind(m.message.mid,Date.now()).run();
    if(!lock.meta.changes)continue;
    await graph(env,page.id+"/messages",page.token,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({recipient:{id:m.sender.id},messaging_type:"RESPONSE",message:{text:customerReply(String(m.message.text||""),page.phones)}})});
  }
  return new Response("ok");
}
export async function postBanner(env,page,caption,jpeg){
  if(!page||!jpeg || !page.phones)return "rejected";
  const form=new FormData();form.set("caption",caption);form.set("source",new Blob([bytes(jpeg)],{type:"image/jpeg"}),"ronza-offer.jpg");
  try{await graph(env,page.id+"/photos",page.token,{method:"POST",body:form});return "accepted";}catch{return "review";}
}

export const validJpeg=s=>typeof s==="string"&&s.length<700000&&s.startsWith("/9j/")&&/^[A-Za-z0-9+/]+={0,2}$/.test(s);
