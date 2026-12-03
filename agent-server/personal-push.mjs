const validKey = key => typeof key === "string" && /^[a-f0-9]{64}$/.test(key);
const bad = status => { throw Object.assign(new Error("Device inbox"), {status}); };
async function digest(key) {
  if (!validKey(key)) bad(403);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

export function validEndpoint(endpoint){
  try {
    const u=new URL(endpoint);
    return typeof endpoint==="string" && endpoint.length<=2048 && u.protocol==="https:" && !u.username && !u.password && !u.port && u.pathname.length>2 &&
      (u.hostname==="web.push.apple.com" || u.hostname.endsWith(".push.apple.com") || u.hostname==="fcm.googleapis.com" || u.hostname==="updates.push.services.mozilla.com");
  } catch {return false;}
}
export async function validateSubscription(sub) {
  if(!validEndpoint(sub?.endpoint) || !/^[A-Za-z0-9_-]{87}$/.test(sub.keys?.p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(sub.keys?.auth))bad(400);
  try {
    const raw=Uint8Array.from(atob(sub.keys.p256dh.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
    await crypto.subtle.importKey("raw",raw,{name:"ECDH",namedCurve:"P-256"},false,[]);
  } catch {bad(400);}
}
export async function registerDevice(db, upsert, endpoint, uid, key) {
  const changes = [upsert,
    db.prepare("DELETE FROM ronza_push_job WHERE endpoint=? AND uid<>?").bind(endpoint,uid)];
  if (key === undefined) {
    changes.push(db.prepare("DELETE FROM ronza_push_personal WHERE endpoint=?").bind(endpoint));
  } else {
    const token=await digest(key);
    const old="SELECT endpoint FROM ronza_push_personal WHERE uid=? AND digest=? AND endpoint<>?";
    // Copy pending jobs and the original enrollment date before retiring the proven old subscription.
    changes.push(
      db.prepare(`INSERT OR IGNORE INTO ronza_push_job(sale,endpoint,uid,no,cashier,total,created)
        SELECT sale,?,uid,no,cashier,total,created FROM ronza_push_job WHERE uid=? AND endpoint IN (${old})`).bind(endpoint,uid,uid,token,endpoint),
      db.prepare(`UPDATE ronza_push_device SET created=min(created,coalesce((SELECT created FROM ronza_push_device WHERE endpoint IN (${old})),created))
        WHERE endpoint=? AND uid=?`).bind(uid,token,endpoint,endpoint,uid),
      db.prepare(`DELETE FROM ronza_push_device WHERE uid=? AND endpoint IN (${old})`).bind(uid,uid,token,endpoint),
      db.prepare(`INSERT INTO ronza_push_personal(endpoint,uid,digest) VALUES(?,?,?)
        ON CONFLICT(endpoint) DO UPDATE SET uid=excluded.uid,digest=excluded.digest,
        wake_after=CASE WHEN digest<>excluded.digest OR uid<>excluded.uid THEN 0 ELSE wake_after END`).bind(endpoint,uid,token));

  }
  await db.batch(changes);
}

// This device credential grants access only to its own unacknowledged sale notices.
export async function deviceInbox(req, env, headers) {
  if (req.method !== "POST") return new Response(null,{status:405,headers});
  const key = req.headers.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!key) return new Response(null,{status:403,headers});
  const token = await digest(key);
  const input = await req.text();
  if (input.length > 8192) return new Response(null,{status:413,headers});
  let data;
  try { data=JSON.parse(input); } catch { return new Response(null,{status:400,headers}); }
  if(data?.subscription){
    await validateSubscription(data.subscription);
    const {endpoint,keys}=data.subscription, previous=data.previousEndpoint;
    if(!validEndpoint(previous))return new Response(null,{status:400,headers});
    const scope="(endpoint,uid) IN (SELECT endpoint,uid FROM ronza_push_personal WHERE digest=? AND endpoint=?)";
    // All operations are guarded by the same device credential, including after logout.
    const db=env.DB;
    const results=await db.batch([
      db.prepare(`UPDATE ronza_push_device SET endpoint=?,p256dh=?,auth=? WHERE ${scope}`).bind(endpoint,keys.p256dh,keys.auth,token,previous),
      db.prepare(`UPDATE ronza_push_job SET endpoint=? WHERE ${scope}`).bind(endpoint,token,previous),
      db.prepare("UPDATE ronza_push_personal SET endpoint=?,wake_after=0 WHERE digest=? AND endpoint=?").bind(endpoint,token,previous),
      db.prepare("SELECT 1 FROM ronza_push_personal WHERE digest=? AND endpoint=?").bind(token,endpoint)]);
    return new Response(null,{status:results[3].results.length?204:403,headers});
  }
  const seen=data?.seen;
  if (!Array.isArray(seen) || seen.length>32 || seen.some(id=>typeof id!=="string" || !id.length || id.length>128))
    return new Response(null,{status:400,headers});
  const db = env.DB;
  const scope = "(endpoint,uid) IN (SELECT endpoint,uid FROM ronza_push_personal WHERE digest=?)";
  const queries = [];
  if (seen.length) queries.push(db.prepare(`DELETE FROM ronza_push_job WHERE ${scope} AND sale IN (${seen.map(()=>"?").join(",")})`).bind(token,...seen));
  queries.push(
    db.prepare("SELECT 1 FROM ronza_push_personal WHERE digest=?").bind(token),
    db.prepare("SELECT count(*) AS total FROM ronza_push_job WHERE "+scope).bind(token),
    db.prepare("SELECT sale,no,cashier,total FROM ronza_push_job WHERE "+scope+" ORDER BY created,rowid LIMIT 32").bind(token));
  const [authorized,count,page] = (await db.batch(queries)).slice(-3);
  if (!authorized.results.length) return new Response(null,{status:403,headers});
  return Response.json({count:count.results[0].total,items:page.results},{headers});
}

export async function wakePersonalDevices(env,send,now) {
  const db=env.DB;
  const due=await db.prepare(`SELECT d.*,p.wake_after,j.sale,j.no,j.cashier,j.total,j.created AS sale_created FROM ronza_push_personal p
    JOIN ronza_push_device d ON d.endpoint=p.endpoint AND d.uid=p.uid
    JOIN ronza_push_job j ON j.rowid=(SELECT rowid FROM ronza_push_job
      WHERE endpoint=p.endpoint AND uid=p.uid ORDER BY created,rowid LIMIT 1)
    WHERE p.wake_after>=0 AND p.wake_after<=?
    ORDER BY p.wake_after LIMIT 10`).bind(now).all();
  for (const device of due.results) {
    const retryAt=now+(now-device.sale_created<3600000 ? 300000 : 3600000);
    const claim = await db.prepare("UPDATE ronza_push_personal SET wake_after=? WHERE endpoint=? AND uid=? AND wake_after=?")
      .bind(retryAt,device.endpoint,device.uid,device.wake_after).run();
    if (!claim.meta.changes) continue;
    let status=503;
    try { status=await send(env,device,{sync:true,uid:device.uid,title:"فاتورة بيع رقم "+device.no,body:String(device.cashier||"صيدلي رونزا").slice(0,80)+" • "+Number(device.total).toLocaleString("ar-EG")+" جنيه",tag:"ronza-sale-"+device.sale}); } catch {}
    if ([404,410].includes(status)) await db.prepare("UPDATE ronza_push_personal SET wake_after=-1 WHERE endpoint=? AND uid=? AND wake_after=?").bind(device.endpoint,device.uid,retryAt).run();
    else if(status<200 || status>=300) await db.prepare("UPDATE ronza_push_personal SET wake_after=? WHERE endpoint=? AND uid=? AND wake_after=?").bind(now+60000,device.endpoint,device.uid,retryAt).run();
  }
}
