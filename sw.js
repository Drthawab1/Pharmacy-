const C="pharm-v3";
self.addEventListener("install",e=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>/^pharm-v\d+$/.test(x) && x!==C).map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener("fetch",e=>{
  const r=e.request; if(r.method!=="GET")return;
  const u=new URL(r.url);
  if(u.hostname.endsWith("googleapis.com")&&!u.pathname.includes("firebasejs"))return;
  e.respondWith(fetch(r).then(res=>{if(res.ok&&(u.origin===location.origin||u.hostname==="www.gstatic.com"||u.hostname==="cdn.jsdelivr.net")){const c=res.clone();caches.open(C).then(x=>x.put(r,c));}return res;}).catch(()=>caches.match(r)));
});

self.addEventListener("push", event=>{
  event.waitUntil((async()=>{
    let data;
    try{data=event.data.json().data;}catch{return;}
    const cache=await caches.open("ronza-receipt-owner-v1");
    const owner=await cache.match(new URL("./.receipt-owner",self.registration.scope));
    if(!owner || !data?.recipientUid || data.recipientUid!==await owner.text())return;
    if(!data.eventId || !data.title || !data.body)return;
    await self.registration.showNotification(data.title,{body:data.body,tag:"ronza-"+data.eventId,
      icon:new URL("./icon-192.png",self.registration.scope).href,dir:"rtl",lang:"ar"});
  })());
});
self.addEventListener("notificationclick",event=>{
  if(!event.notification.tag.startsWith("ronza-"))return;
  event.notification.close();
  event.waitUntil((async()=>{
    const pages=await self.clients.matchAll({type:"window",includeUncontrolled:true});
    const page=pages.find(p=>p.url.startsWith(self.registration.scope));
    return page?page.focus():self.clients.openWindow(new URL("./index.html",self.registration.scope).href);
  })());
});
