const validKey = key => typeof key === "string" && /^[a-f0-9]{64}$/.test(key);
const bad = status => { throw Object.assign(new Error("Device inbox"), {status}); };
async function digest(key) {
  if (!validKey(key)) bad(403);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

export async function registerDevice(db, upsert, endpoint, uid, key) {
  const changes = [upsert,
    db.prepare("DELETE FROM ronza_push_job WHERE endpoint=? AND uid<>?").bind(endpoint,uid)];
  if (key === undefined) {
    changes.push(db.prepare("DELETE FROM ronza_push_personal WHERE endpoint=?").bind(endpoint));
  } else {
    changes.push(db.prepare(`INSERT INTO ronza_push_personal(endpoint,uid,digest) VALUES(?,?,?)
      ON CONFLICT(endpoint) DO UPDATE SET uid=excluded.uid,digest=excluded.digest,wake_after=0`)
      .bind(endpoint,uid,await digest(key)));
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
  let seen;
  try { seen=JSON.parse(input).seen; } catch { return new Response(null,{status:400,headers}); }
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
  const due=await db.prepare(`SELECT d.*,p.wake_after FROM ronza_push_personal p
    JOIN ronza_push_device d ON d.endpoint=p.endpoint AND d.uid=p.uid
    WHERE p.wake_after<=? AND EXISTS (SELECT 1 FROM ronza_push_job j WHERE j.endpoint=p.endpoint AND j.uid=p.uid)
    ORDER BY p.wake_after LIMIT 10`).bind(now).all();
  for (const device of due.results) {
    const claim = await db.prepare("UPDATE ronza_push_personal SET wake_after=? WHERE endpoint=? AND uid=? AND wake_after=?")
      .bind(now+3600000,device.endpoint,device.uid,device.wake_after).run();
    if (!claim.meta.changes) continue;
    let status=503;
    try { status=await send(env,device,{sync:true,uid:device.uid,title:"مبيعات رونزا",body:"توجد إشعارات مبيعات بانتظار المزامنة.",tag:"ronza-inbox"}); } catch {}
    if ([404,410].includes(status)) await db.prepare("DELETE FROM ronza_push_device WHERE endpoint=? AND uid=?").bind(device.endpoint,device.uid).run();
    else if(status<200 || status>=300) await db.prepare("UPDATE ronza_push_personal SET wake_after=? WHERE endpoint=? AND uid=? AND wake_after=?").bind(now+60000,device.endpoint,device.uid,now+3600000).run();
  }
}
