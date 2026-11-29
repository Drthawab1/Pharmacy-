importScripts("./personal-inbox.js");
const C="ronza-cashier-v16";
self.addEventListener("install",e=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x==="pharm-v2"||(x.startsWith("ronza-cashier-")&&x!==C)).map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener("fetch",e=>{
  const r=e.request; if(r.method!=="GET")return;
  const u=new URL(r.url);
  if(u.hostname.endsWith("googleapis.com")&&!u.pathname.includes("firebasejs"))return;
  e.respondWith(fetch(r).then(res=>{if(res.ok&&(u.origin===location.origin||u.hostname==="www.gstatic.com"||u.hostname==="cdn.jsdelivr.net")){const c=res.clone();caches.open(C).then(x=>x.put(r,c));}return res;}).catch(()=>caches.match(r)));
});

self.addEventListener("push",event=>event.waitUntil((async()=>{
  let p={};try{p=event.data?.json()||{};}catch{}
  if(p.sync) {
    const device=await self.RonzaInbox.device();
    if(device && device.uid===p.uid) {
      try { await self.RonzaInbox.sync(self.registration); return; } catch {}
    }
    await self.registration.showNotification("مبيعات رونزا",{body:"افتح الكاشير لاستدراك إشعارات المبيعات.",tag:"ronza-inbox"});
    return;
  }
  const owner=await (await caches.open("ronza-push-session")).match(new URL("push-owner",self.registration.scope));
  const matched=!!p.uid&&owner&&await owner.text()===p.uid;
  await self.registration.showNotification(matched?p.title:"صيدلية رونزا",{body:matched?p.body:"افتح الكاشير لمراجعة التنبيه.",tag:matched?p.tag:"ronza-private",icon:new URL("icon-192.png",self.registration.scope).href,badge:new URL("icon-192.png",self.registration.scope).href});
})()));
self.addEventListener("notificationclick",event=>{
  event.notification.close();event.waitUntil((async()=>{const windows=await clients.matchAll({type:"window",includeUncontrolled:true});
    const app=windows.find(w=>w.url.startsWith(self.registration.scope));if(app)return app.focus();
    return clients.openWindow(new URL("index.html",self.registration.scope).href);
  })());
});

self.addEventListener("message",event=>{
  if(event.data?.type==="sync-sales")event.waitUntil(self.RonzaInbox.sync(self.registration).catch(()=>{}));
});
