import {pageCredentials,postBanner,validJpeg} from "./facebook.mjs";
const bad=s=>{throw Object.assign(Error(),{status:s});};
const digits=v=>typeof v==="string" && /^\d{6,20}$/.test(v);
const version=env=>env.META_GRAPH_VERSION || "v27.0";
export const connection=env=>({
  facebook:!!(env.META_PAGE_TOKEN && digits(env.META_PAGE_ID)),
  whatsapp:!!(env.WA_ACCESS_TOKEN && digits(env.WA_PHONE_ID) && env.WA_MARKETING_TEMPLATE && env.META_APP_SECRET && env.WA_VERIFY_TOKEN)
});
export async function webhook(req,env){
  const u=new URL(req.url);
  if(req.method==="GET"){
    if(!env.WA_VERIFY_TOKEN || u.searchParams.get("hub.mode")!=="subscribe" || u.searchParams.get("hub.verify_token")!==env.WA_VERIFY_TOKEN)bad(403);
    return new Response(u.searchParams.get("hub.challenge")||"");
  }
  if(req.method!=="POST" || !env.META_APP_SECRET)bad(403);
  const signature=req.headers.get("x-hub-signature-256")||"";
  if(!/^sha256=[a-f0-9]{64}$/.test(signature))bad(403);
  if(Number(req.headers.get("content-length"))>1000000)bad(413);
  const bytes=await req.arrayBuffer();
  if(bytes.byteLength>1000000)bad(413);
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.META_APP_SECRET),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  const sig=Uint8Array.from(signature.slice(7).match(/../g),x=>parseInt(x,16));
  if(!await crypto.subtle.verify("HMAC",key,sig,bytes))bad(403);
  const body=JSON.parse(new TextDecoder().decode(bytes));
  for(const e of body.entry||[])for(const change of e.changes||[]){
    const v=change.value;
    if(v?.metadata?.phone_number_id!==env.WA_PHONE_ID)continue;
    for(const m of v.messages||[]){
      const word=String(m.text?.body||"").trim();
      const active=word==="أوافق على عروض رونزا";
      if(!active && !["توقف","إلغاء","stop"].includes(word.toLowerCase()))continue;
      const stamp=Number(m.timestamp);
      if(!digits(m.from) || !Number.isSafeInteger(stamp) || stamp<=0)continue;
      await env.DB.prepare("INSERT INTO agent_optin(phone,active,stamp) VALUES(?,?,?) ON CONFLICT(phone) DO UPDATE SET active=excluded.active,stamp=excluded.stamp WHERE excluded.stamp>stamp OR (excluded.stamp=stamp AND excluded.active=0)").bind(m.from,Number(active),stamp).run();
    }
  }
  return new Response("ok");
}
export async function campaign(env,input,verifyOffer){
  const channels=connection(env),page=await pageCredentials(env);channels.facebook=!!page;
  if(input.action==="agentChannels"){
    const count=await env.DB.prepare("SELECT count(*) n FROM agent_optin WHERE active=1").first();
    const records=await env.DB.prepare("SELECT c.*, (SELECT count(*) FROM agent_delivery WHERE campaign=c.id AND status='accepted') accepted FROM agent_campaign c ORDER BY created DESC LIMIT 10").all();
    return {...channels,subscribers:count.n,history:records.results};
  }
  if(!["facebook","whatsapp"].includes(input.channel) || !channels[input.channel])bad(409);
  const p=await verifyOffer(input.product);
  if(!p || p.price!==input.price || p.until!==input.until)bad(409);
  const id=[input.channel,input.product,p.until,p.price].join("|");
  const text="عرض رونزا في الخرطوم على "+p.name+" بسعر "+p.price.toLocaleString("en-US")+" جنيه. ساري حتى "+p.until+" أو نفاد الكمية. للاستفسار عن التوفر والتوصيل تواصل مع الصيدلية.";
  const caption=input.channel==="facebook"?text+" أرقام الصيدلية: "+page.phones:text;
  if(input.channel==="facebook"&&(!page.phones||input.phones!==page.phones||!validJpeg(input.jpeg)))bad(409);
  const write=env.DB.prepare("INSERT OR IGNORE INTO agent_campaign(id,channel,product,price,until_day,text,created) VALUES(?,?,?,?,?,?,?)").bind(id,input.channel,p.name,p.price,p.until,caption,Date.now());
  if(input.channel==="facebook")await env.DB.batch([write,env.DB.prepare("INSERT OR IGNORE INTO ronza_banner VALUES(?,?,?)").bind(id,page.id,input.jpeg)]);
  else await write.run();
  return {queued:true};
}
async function postGraph(env,path,token,body){
  try{
    const res=await fetch("https://graph.facebook.com/"+version(env)+"/"+path,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)});
    if(!res.ok)return "rejected";
    return "accepted";
  }catch{return "unknown";}
}
export async function distribute(env){
  const db=env.DB, channels=connection(env);
  const page=await pageCredentials(env);channels.facebook=!!page;
  if(!channels.facebook && !channels.whatsapp)return;
  const today=new Date(Date.now()+2*3600000).toISOString().slice(0,10);
  const list=await db.prepare("SELECT * FROM agent_campaign WHERE state='queued' ORDER BY created LIMIT 3").all();
  for(const row of list.results){
    const close=state=>db.prepare("UPDATE agent_campaign SET state=? WHERE id=?").bind(state,row.id).run();
    if(row.until_day<today){await close("expired");continue;}
    if(!channels[row.channel])continue;
    const whatsapp=row.channel==="whatsapp";
    const recipients=whatsapp?(await db.prepare("SELECT phone FROM agent_optin o WHERE active=1 AND stamp<=? AND NOT EXISTS (SELECT 1 FROM agent_delivery WHERE campaign=? AND recipient=o.phone) LIMIT 5").bind(Math.floor(row.created/1000),row.id).all()).results.map(x=>x.phone):["page"];
    for(const recipient of recipients){
      const claimed=await db.prepare("INSERT OR IGNORE INTO agent_delivery(campaign,recipient,status) VALUES(?,?,'pending_review')").bind(row.id,recipient).run();
      if(!claimed.meta.changes)continue;
      let state;
      if(whatsapp){
        const subscribed=await db.prepare("SELECT active FROM agent_optin WHERE phone=?").bind(recipient).first();
        state=subscribed?.active?await postGraph(env,env.WA_PHONE_ID+"/messages",env.WA_ACCESS_TOKEN,{messaging_product:"whatsapp",to:recipient,type:"template",template:{name:env.WA_MARKETING_TEMPLATE,language:{code:env.WA_TEMPLATE_LANGUAGE||"ar"},components:[{type:"body",parameters:[row.product,String(row.price),row.until_day].map(text=>({type:"text",text}))}]}}):"unsubscribed";
      }else {
        const banner=await db.prepare("SELECT page_id,jpeg FROM ronza_banner WHERE campaign=?").bind(row.id).first();
        state=banner?.page_id===page.id&&page.phones&&row.text.endsWith(page.phones)?await postBanner(env,page,row.text,banner.jpeg):"review";
      }
      await db.prepare("UPDATE agent_delivery SET status=? WHERE campaign=? AND recipient=?").bind(state,row.id,recipient).run();
    }
    if(!whatsapp || recipients.length<5){
      const unresolved=await db.prepare("SELECT count(*) n FROM agent_delivery WHERE campaign=? AND status NOT IN ('accepted','unsubscribed')").bind(row.id).first();
      await close(unresolved.n?"review":"complete");
    }
  }
}
