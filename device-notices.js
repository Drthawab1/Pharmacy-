const managerCache="ronza-receipt-owner-v1";
const ownerPath=new URL("./.receipt-owner",import.meta.url).href;
async function cacheOwner(uid){
  const cache=await caches.open(managerCache);
  if(uid)await cache.put(ownerPath,new Response(uid));else await cache.delete(ownerPath);
}
async function server(user,action,token,extra={}){
  const r=await fetch("https://ronza-notifications.eljawaby.workers.dev/notifications",{
    method:"POST",credentials:"omit",redirect:"error",headers:{"Content-Type":"application/json",Authorization:"Bearer "+await user.getIdToken()},body:JSON.stringify({data:{action,token,...extra}})
  });
  const info=await r.json().catch(()=>({}));
  const result=info.result ?? info.data;
  if(!r.ok || !result)throw Error(info.error?.message||"تعذّر الاتصال بخدمة إشعارات رونزا");
  return result;
}
export function receiptNotifications(app,auth){
  async function register(user){
    const api=await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js");
    const [reg,settings]=await Promise.all([navigator.serviceWorker.ready,server(user,"key")]);
    const token=await api.getToken(api.getMessaging(app),{vapidKey:settings.key,serviceWorkerRegistration:reg});
    if(!token || auth.currentUser?.uid!==user.uid)throw Error("افتح حساب المدير وأعد المحاولة");
    await server(user,"enable",token);
    if(auth.currentUser?.uid!==user.uid){await server(user,"stop",token);return;}
    await cacheOwner(user.uid);
    localStorage.ronzaPushUser=user.uid;localStorage.ronzaPushToken=token;localStorage.notif="1";
  }
  return {
    active:()=>!!auth.currentUser && localStorage.ronzaPushUser===auth.currentUser.uid && !!localStorage.ronzaPushToken,
    async enable(){
      if(!("Notification" in window) || !navigator.serviceWorker || !("PushManager" in window))throw Error("على الآيفون أضف الكاشير للشاشة الرئيسية وافتحه من الأيقونة.");
      const permission=await Notification.requestPermission();
      if(permission!=="granted")throw Error("اسمح بإشعارات الكاشير في إعدادات الجهاز.");
      await register(auth.currentUser);
    },
    async resume(user,admin){
      if(!("caches" in window))return;
      if(!admin || localStorage.ronzaPushUser!==user.uid){await cacheOwner("");return;}
      if(window.Notification?.permission==="granted")await register(user);else await cacheOwner("");
    },
    async stop(user){
      await cacheOwner("");
      const token=localStorage.ronzaPushToken;
      delete localStorage.ronzaPushToken;delete localStorage.ronzaPushUser;localStorage.notif="0";
      if(token && user)await server(user,"stop",token);
    },
    receipt:(user,saleId,eventId)=>server(user,"receipt",undefined,{saleId,eventId}),
    test:()=>server(auth.currentUser,"test",localStorage.ronzaPushToken)
  };
}
