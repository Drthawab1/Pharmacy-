// Shared by the app and its classic service worker. The device key is issued only at manager opt-in.
(() => {
  const cacheName = "ronza-personal-inbox";
  const storageUrl = name => new URL(name, new URL("./", self.location.href)).href;
  const get = async name => (await (await caches.open(cacheName)).match(storageUrl(name)))?.json();
  const put = async (name,value) => (await caches.open(cacheName)).put(storageUrl(name),Response.json(value));
  const endpoint = "https://ronza-notifications.eljawaby.workers.dev/sales-inbox";
  const device = () => get("personal-device");
  const same = async key => (await device())?.key === key;
  let active;
  async function sync(registration) {
    const current = await device();
    if (!current?.key) return 0;
    const {key} = current;
    const stored = await get("personal-receipts");
    let seen = stored?.key === key ? stored.seen : [];
    let shown = 0;
    while (await same(key)) {
      const r = await fetch(endpoint,{signal:globalThis.AbortSignal?.timeout?.(5000),method:"POST",cache:"no-store",credentials:"omit",redirect:"error",
        headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify({seen})});
      if (!r.ok) throw Error("تعذرت مزامنة إشعارات المبيعات.");
      const {items,count} = await r.json();
      if (!items.length) return shown;
      seen = [];
      for (const item of items) {
        if (!await same(key)) return shown;
        const suffix = count+shown>1 ? " • "+(seen.length+shown+1)+" من "+(shown+count) : "";
        await registration.showNotification("فاتورة بيع رقم "+item.no,{
          body:(item.cashier||"صيدلي رونزا")+" • "+Number(item.total).toLocaleString("ar-EG")+" جنيه"+suffix,
          tag:"ronza-sale-"+item.sale,icon:storageUrl("icon-192.png"),badge:storageUrl("icon-192.png")});
        seen.push(item.sale);
        await put("personal-receipts",{key,seen});
      }
      shown+=seen.length;
    }
    return shown;
  }
  self.RonzaInbox = {
    device,
    async rotate(registration,event) {
      const current=await device();
      if(!current?.key)return;
      const options=event.oldSubscription?.options || (current.appKey?.length ? {userVisibleOnly:true,applicationServerKey:new Uint8Array(current.appKey)} : null);
      let sub=event.newSubscription || await registration.pushManager.getSubscription();
      if(!sub && options)sub=await registration.pushManager.subscribe(options);
      if(!sub)return;
      const response=await fetch(endpoint,{method:"POST",cache:"no-store",credentials:"omit",redirect:"error",
        headers:{Authorization:"Bearer "+current.key,"Content-Type":"application/json"},
        body:JSON.stringify({previousEndpoint:current.endpoint,subscription:sub.toJSON()})});
      if(!response.ok)throw Error("تعذّر تجديد اشتراك الجهاز.");
      if(await same(current.key))await put("personal-device",{...current,endpoint:sub.endpoint});
    },
    setDevice: d => put("personal-device",d),
    async clear() {
      const cache=await caches.open(cacheName);
      await cache.delete(storageUrl("personal-device"));
      await cache.delete(storageUrl("personal-receipts"));
    },
    sync(registration) {
      active ||= sync(registration).finally(()=>{active=null;});
      return active;
    }
  };
})();
