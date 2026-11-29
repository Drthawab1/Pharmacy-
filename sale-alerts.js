import "./personal-inbox.js";
const ownerCache="ronza-push-session";
export async function markPushOwner(uid){
  if(!("caches" in window))return;
  const cache=await caches.open(ownerCache);await cache.put(new URL("./push-owner",location.href),new Response(uid||""));
}
const raw=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
function supported(){
  const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
  if(ios&&!navigator.standalone&&!matchMedia("(display-mode: standalone)").matches)return "من سفاري اضغط مشاركة ← إضافة إلى الشاشة الرئيسية. افتح كاشير رونزا من الأيقونة لتفعيل الإشعار.";
  if(!("serviceWorker" in navigator)||!("PushManager" in window)||!("Notification" in window))return "هذا المتصفح لا يتيح إشعارات الخلفية. على الآيفون يلزم iOS 16.4 أو أحدث.";
  return "";
}
export async function keepAlertsOnLogout(uid) {
  return (await self.RonzaInbox.device().catch(()=>null))?.uid === uid;
}
export function resumeSalesAlerts() {
  if (!("serviceWorker" in navigator)) return;
  const sync=()=>navigator.serviceWorker.ready.then(r=>r.active?.postMessage({type:"sync-sales"})).catch(()=>{});
  window.addEventListener("online",sync);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)sync();});
  sync();
}
export function salesAlerts(modal,api,uid){
  const m=modal('<h3>إشعارات مبيعات الصيادلة</h3><p role="status"></p><div class="row"><button class="btn" data-personal>تفعيل دائم على جهازي الشخصي</button><button class="btn sec" data-enable>تفعيل حتى تسجيل الخروج</button><button class="btn sec" data-test>إرسال إشعار تجريبي</button></div><button class="btn sec sm" data-off>إيقاف الجهاز</button> <button class="btn sec sm" data-close>إغلاق</button>');
  const el=s=>m.querySelector(s),msg=s=>el("[role=status]").textContent=s;
  el("[data-close]").onclick=m.close;
  const issue=supported();
  const controls=[el("[data-enable]"),el("[data-test]"),el("[data-off]"),el("[data-personal]")];
  const lock=b=>controls.forEach(e=>e.disabled=b);
  if(issue){msg(issue);lock(true);return;}
  const reg=navigator.serviceWorker.ready;
  const refresh=async()=>{const sub=await (await reg).pushManager.getSubscription();
    const known=sub&&(await api("agentPushStatus",{endpoint:sub.endpoint})).registered;
    const personal=known && await keepAlertsOnLogout(uid);
    msg(personal?"إشعارات هذا الجهاز مستمرة بعد الخروج. تُستدرك الفواتير عند عودة الإنترنت.":known?"هذا الجهاز مسجّل حتى تسجيل الخروج.":Notification.permission==="denied"?"الإشعارات محظورة. فعّل السماح من إعدادات إشعارات الجهاز ثم اضغط تفعيل.":"يلزم تفعيل إشعارات المبيعات على هذا الجهاز.");};
  let key;
  const getKey=()=>key ||= api("agentPushKey").catch(e=>{key=null;throw e;});
  getKey().catch(()=>{});
  refresh().catch(()=>msg("تعذّر التحقق من تسجيل الجهاز. تحقق من الاتصال."));
  const enable=async personal=>{
    lock(true);
    try{
      const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
      if(permission!=="granted")throw Error("لم يُمنح إذن الإشعارات لهذا التطبيق.");
      const appKey=raw((await getKey()).key),pm=(await reg).pushManager;
      let sub=await pm.getSubscription();
      if(sub?.options.applicationServerKey&&String(new Uint8Array(sub.options.applicationServerKey))!==String(appKey)){await sub.unsubscribe();sub=null;}
      sub ||= await pm.subscribe({userVisibleOnly:true,applicationServerKey:appKey});
      let key;
      if(personal){
        const prior=await self.RonzaInbox.device();
        key=prior?.uid===uid && prior.endpoint===sub.endpoint ? prior.key :
          Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
      }
      const result=await api("agentPushRegister",{subscription:sub.toJSON(),...(personal?{personalKey:key}:{})});
      if(personal){
        if(!result.personal)throw Error("تحديث خدمة الإشعارات لم يكتمل بعد.");
        await self.RonzaInbox.setDevice({uid,key,endpoint:sub.endpoint});
      }else await self.RonzaInbox.clear();
      await markPushOwner(uid);localStorage.setItem("ronza-push-uid",uid);localStorage.notif="1";
      msg(personal?"تم التفعيل الدائم. تصلك فواتير المبيعات على هذا الجهاز حتى بعد الخروج.":"تم تسجيل الجهاز. اضغط إرسال إشعار تجريبي للتأكد من ظهوره على الشاشة.");
    }catch(e){msg(e.message);}finally{lock(false);}
  };
  controls[0].onclick=()=>enable(false);
  controls[3].onclick=()=>enable(true);
  controls[1].onclick=async()=>{
    lock(true);let sub;try{sub=await (await reg).pushManager.getSubscription();if(!sub)throw Error("فعّل إشعارات الجهاز أولاً.");
      await api("agentPushTest",{endpoint:sub.endpoint});msg("قبلت خدمة الإشعارات الرسالة التجريبية. افحص مركز الإشعارات.");}catch(e){if(e.status===410&&sub)await sub.unsubscribe().catch(()=>{});msg(e.message);}finally{lock(false);}
  };
  controls[2].onclick=async()=>{lock(true);try{await stopSalesAlerts(api);msg("أوقفت إشعارات المبيعات على هذا الجهاز.");}catch(e){msg(e.message);}finally{lock(false);}};
}
export async function stopSalesAlerts(api){
  await self.RonzaInbox.clear();
  await markPushOwner("");localStorage.removeItem("ronza-push-uid");localStorage.notif="0";
  const reg=await navigator.serviceWorker?.getRegistration(),sub=await reg?.pushManager?.getSubscription();
  if(sub){try{await api("agentPushStop",{endpoint:sub.endpoint});}finally{await sub.unsubscribe();}}
}
