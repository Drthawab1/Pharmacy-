import {initializeApp} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {initializeAuth,inMemoryPersistence,signInWithEmailAndPassword,signOut} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {firebaseConfig} from "./firebase-config.js";
import {salesAlerts,salesPushAPI,resumeSalesAlerts} from "./sale-alerts.js";

const auth=initializeAuth(initializeApp(firebaseConfig,"android-push-setup"),{persistence:inMemoryPersistence});
const api=(action,data)=>salesPushAPI(auth,action,data);
const el=id=>document.getElementById(id);
const form=el("login"),panel=el("panel"),status=el("status"),receipt=el("receipt");
let awaitingTest=false,testTimeout;
function clearTest(){
  awaitingTest=false;clearTimeout(testTimeout);receipt.textContent="";
}
function waitForReceipt(){
  clearTest();awaitingTest=true;receipt.textContent="بانتظار تأكيد الاستلام من هذا الهاتف…";
  testTimeout=setTimeout(()=>{
    receipt.textContent="لم يؤكّد الهاتف الاستلام بعد. في إعدادات أندرويد افتح التطبيقات ← Chrome ← الإشعارات واسمح بها. تأكد أيضاً من إذن الإشعارات للموقع في Chrome ثم أعد الاختبار.";
  },45000);
}

async function closeSetup(){
  await signOut(auth);
  clearTest();
  panel.replaceChildren();panel.hidden=true;receipt.textContent="";
  form.hidden=false;form.reset();status.textContent="انتهت جلسة الإعداد.";
}

async function init(){
  if(!("Notification" in window)||!("PushManager" in window)||!("serviceWorker" in navigator)){
    status.textContent="افتح هذه الصفحة في Chrome على أندرويد للسماح بإشعارات الخلفية.";return;
  }
  await navigator.serviceWorker.register("./sw.js");
  await navigator.serviceWorker.ready;
  resumeSalesAlerts();
  navigator.serviceWorker.addEventListener("message",event=>{
    if(!awaitingTest || event.data?.uid!==auth.currentUser?.uid)return;
    if(event.data.type==="ronza-test-blocked"){
      clearTest();receipt.textContent="وصل الاختبار للمتصفح، لكن تعذّر عرض الإشعار. اسمح بإشعارات Chrome في إعدادات أندرويد وبإشعارات هذا الموقع في Chrome، ثم أعد الاختبار.";
    }else if(event.data.type==="ronza-test-shown"){
      clearTest();receipt.textContent="استلم هذا الهاتف الإشعار التجريبي وعرضه المتصفح. يمكنك الرجوع للكاشير.";
    }
  });
  el("go").disabled=false;status.textContent="";
}
form.onsubmit=async event=>{
  event.preventDefault();el("go").disabled=true;status.textContent="جارٍ التحقق من حساب المدير…";
  try{
    const username=el("username").value.trim().toLowerCase();
    const {user}=await signInWithEmailAndPassword(auth,username+"@pharmacy.app",el("password").value);
    el("password").value="";
    await api("agentPushKey");
    form.hidden=true;panel.hidden=false;
    salesAlerts(html=>{
      panel.innerHTML=html;panel.close=closeSetup;return panel;
    },api,user.uid,{personalOnly:true,onTestStart:waitForReceipt,onTestEnd:clearTest});
  }catch(error){
    await signOut(auth).catch(()=>{});
    status.textContent=error.status?error.message:error.code==="auth/network-request-failed"||error instanceof TypeError?
      "تعذّر الاتصال. تحقق من الإنترنت وأعد المحاولة.":"تعذّر الدخول. تحقق من اسم المستخدم وكلمة المرور.";
  }finally{el("go").disabled=false;}
};
init().catch(()=>{status.textContent="تعذّر تشغيل إشعارات المتصفح. افتح الصفحة في Chrome وتحقق من الإنترنت ثم أعد تحميلها.";});
