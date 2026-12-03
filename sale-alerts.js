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
// Repair an existing personal opt-in without prompting or enabling a shared phone.
let restoring;
export function restorePersonalAlerts(api,uid){
  if(restoring)return restoring;
  async function restore(){
    if(!navigator.onLine || supported() || Notification.permission!=="granted")return;
    const prior=await self.RonzaInbox.device();
    if(prior?.uid!==uid || !prior.key)return;
    const reg=await navigator.serviceWorker.ready;
    let sub=await reg.pushManager.getSubscription();
    if(sub && (await api("agentPushStatus",{endpoint:sub.endpoint})).expired){
      await sub.unsubscribe();
      sub=null;
    }
    if(!sub){
      const {key}=await api("agentPushKey");
      sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:raw(key)});
    }
    if((await self.RonzaInbox.device())?.key!==prior.key)return;
    await api("agentPushRegister",{subscription:sub.toJSON(),personalKey:prior.key});
    if((await self.RonzaInbox.device())?.key!==prior.key)return;
    await self.RonzaInbox.setDevice({...prior,endpoint:sub.endpoint,appKey:prior.appKey || Array.from(new Uint8Array(sub.options.applicationServerKey || []))});
    reg.active?.postMessage({type:"sync-sales"});
  }
  restoring=restore().finally(()=>{restoring=null;});
  return restoring;
}
export async function salesPushAPI(auth,action,data={}){
  const owner=auth.currentUser;
  if(!owner)throw Error("سجّل الدخول مرة أخرى.");
  const response=await fetch("https://ronza-notifications.eljawaby.workers.dev/notifications",{
    method:"POST",headers:{Authorization:"Bearer "+await owner.getIdToken(),"Content-Type":"application/json"},
    body:JSON.stringify({data:{...data,action}})
  });
  if(!response.ok){
    const messages={400:"تعذّر تسجيل بيانات الإشعارات على هذا الجهاز.",401:"انتهت جلسة الكاشير. سجّل الدخول مرة أخرى.",403:"إشعارات المبيعات متاحة لحساب المدير.",409:"يلزم تفعيل إشعارات المبيعات على هذا الجهاز أولاً.",410:"انتهى اشتراك الجهاز. اضغط تفعيل لتجديده.",502:"تعذّر إتمام الطلب لدى خدمة الإشعارات. أعد المحاولة.",503:"خدمة إشعارات المبيعات غير متاحة مؤقتاً."};
    throw Object.assign(Error(messages[response.status]||"تعذّر تنفيذ طلب إشعارات المبيعات ("+response.status+")."),{status:response.status});
  }
  if(auth.currentUser?.uid!==owner.uid)throw Error("تغيّر الحساب.");
  return (await response.json()).result;
}
export function salesAlerts(modal,api,uid,{personalOnly=false,onTestStart=()=>{},onTestEnd=()=>{}}={}){
  const temporary=personalOnly?"":'<button class="btn sec" data-enable>تفعيل حتى تسجيل الخروج</button>';
  const enableText=personalOnly?"تفعيل وإرسال إشعار تجريبي":"تفعيل دائم على جهازي الشخصي";
  const closeText=personalOnly?"إنهاء جلسة الإعداد":"إغلاق";
  const m=modal(`<h3>إشعارات مبيعات الصيادلة</h3><p role="status"></p><div class="row"><button class="btn" data-personal>${enableText}</button>${temporary}<button class="btn sec" data-test>إرسال إشعار تجريبي</button></div><button class="btn sec sm" data-off>إيقاف الجهاز</button> <button class="btn sec sm" data-close>${closeText}</button>`);
  const el=s=>m.querySelector(s),msg=s=>el("[role=status]").textContent=s;
  el("[data-close]").onclick=m.close;
  const issue=supported();
  const controls=[...m.querySelectorAll("button")];
  const lock=b=>controls.forEach(e=>e.disabled=b);
  if(issue){msg(issue);lock(true);el("[data-close]").disabled=false;return;}
  const reg=navigator.serviceWorker.ready;
  let interacted=false;
  const refresh=async()=>{const sub=await (await reg).pushManager.getSubscription();
    const known=sub&&(await api("agentPushStatus",{endpoint:sub.endpoint})).registered;
    const personal=known && await keepAlertsOnLogout(uid);
    if(interacted)return;
    msg(personal?"إشعارات هذا الجهاز مستمرة بعد الخروج. تُستدرك الفواتير عند عودة الإنترنت.":known?"هذا الجهاز مسجّل حتى تسجيل الخروج.":Notification.permission==="denied"?"الإشعارات محظورة. فعّل السماح من إعدادات إشعارات الجهاز ثم اضغط تفعيل.":"يلزم تفعيل إشعارات المبيعات على هذا الجهاز.");};
  let key;
  const getKey=()=>key ||= api("agentPushKey").catch(e=>{key=null;throw e;});
  getKey().catch(()=>{});
  refresh().catch(()=>{if(!interacted)msg("تعذّر التحقق من تسجيل الجهاز. تحقق من الاتصال.");});
  const enable=async personal=>{
    interacted=true;lock(true);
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
        key=prior?.uid===uid ? prior.key :
          Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
      }
      const result=await api("agentPushRegister",{subscription:sub.toJSON(),...(personal?{personalKey:key}:{})});
      if(personal){
        if(!result.personal)throw Error("تحديث خدمة الإشعارات لم يكتمل بعد.");
        await self.RonzaInbox.setDevice({uid,key,endpoint:sub.endpoint,appKey:Array.from(appKey)});
      }else await self.RonzaInbox.clear();
      await markPushOwner(uid);localStorage.setItem("ronza-push-uid",uid);localStorage.notif="1";
      if(personalOnly){
        msg("تم تفعيل الجهاز. جارٍ إرسال الإشعار التجريبي…");
        try {await sendTest(sub);} catch(e){msg("تم التفعيل. "+e.message);}
        return;
      }
      msg(personal?"تم التفعيل الدائم. تصلك فواتير المبيعات على هذا الجهاز حتى بعد الخروج.":"تم تسجيل الجهاز. اضغط إرسال إشعار تجريبي للتأكد من ظهوره على الشاشة.");
    }catch(e){msg(e.message);}finally{lock(false);}
  };
  async function sendTest(sub){
    onTestStart();
    try{await api("agentPushTest",{endpoint:sub.endpoint});}
    catch(e){onTestEnd();if(e.status===410)await sub.unsubscribe().catch(()=>{});throw e;}
    msg("قبلت خدمة الإشعارات الرسالة التجريبية. افحص مركز الإشعارات.");
  }
  const enableTemporary=el("[data-enable]");
  if(enableTemporary)enableTemporary.onclick=()=>enable(false);
  el("[data-personal]").onclick=()=>enable(true);
  el("[data-test]").onclick=async()=>{
    interacted=true;lock(true);
    try{const sub=await (await reg).pushManager.getSubscription();
      if(!sub)throw Error("فعّل إشعارات الجهاز أولاً.");
      await sendTest(sub);
    }catch(e){msg(e.message);}finally{lock(false);}
  };
  el("[data-off]").onclick=async()=>{onTestEnd();interacted=true;lock(true);try{await stopSalesAlerts(api);msg("أوقفت إشعارات المبيعات على هذا الجهاز.");}catch(e){msg(e.message);}finally{lock(false);}};
}
export async function stopSalesAlerts(api){
  await self.RonzaInbox.clear();
  await restoring?.catch(()=>{});
  await markPushOwner("");localStorage.removeItem("ronza-push-uid");localStorage.notif="0";
  const reg=await navigator.serviceWorker?.getRegistration(),sub=await reg?.pushManager?.getSubscription();
  if(sub){try{await api("agentPushStop",{endpoint:sub.endpoint});}finally{await sub.unsubscribe();}}
}
