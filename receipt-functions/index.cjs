const {createHash} = require("node:crypto");
const {initializeApp} = require("firebase-admin/app");
const {getFirestore, Timestamp} = require("firebase-admin/firestore");
const {getMessaging} = require("firebase-admin/messaging");
const {onDocumentUpdated} = require("firebase-functions/v2/firestore");
const {onCall,HttpsError} = require("firebase-functions/v2/https");
const {defineString} = require("firebase-functions/params");
initializeApp();
const db=getFirestore();
const webKey=defineString("RONZA_WEB_VAPID_PUBLIC_KEY",{
  description:"Public Web Push certificate from the ronza-pharmacy Firebase project.",
  default:"BC9ggsFL1Hd-Y6fM9BAw5CofoXq4_i3F0LUNK-U2n1Cerg7kgr_7lG2pa4IUL8O7twocrGpDwOnvI2BFleHUi0M"
});
const titles=new Map([
  ["bluetooth_sent","أُرسلت فاتورة للطابعة"],["system_completed","اكتملت طباعة فاتورة"],
  ["system_dialog_opened","طُلبت طباعة فاتورة"],["whatsapp_opened","فُتحت فاتورة للمشاركة عبر واتساب"]
]);
const validId=id=>typeof id==="string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const hash=s=>createHash("sha256").update(s).digest("hex");
async function manager(uid){
  if(!validId(uid))return false;
  const profile=(await db.collection("users").doc(uid).get()).data();
  return profile?.role==="admin" && !profile.disabled;
}
exports.ronzaPushDevice=onCall({region:"us-central1"},async req=>{
  const uid=req.auth?.uid;
  if(!uid || !await manager(uid))throw new HttpsError("permission-denied","حساب المدير مطلوب");
  const {action,token}=req.data||{};
  if(action==="key")return {key:webKey.value()};
  if(typeof token!=="string" || token.length<40 || token.length>4096)throw new HttpsError("invalid-argument","رمز الجهاز غير صالح");
  const ref=db.doc("users/"+uid+"/devices/web-"+hash(token));
  if(action==="enable"){await ref.set({platform:"web",enabled:true,token,updatedAt:Timestamp.now()});return {ok:true};}
  if(action==="stop"){await ref.delete();return {ok:true};}
  if(action==="test"){
    const device=await ref.get();
    if(!device.data()?.enabled)throw new HttpsError("failed-precondition","فعّل إشعارات هذا الجهاز أولاً");
    await getMessaging().send({token,data:{recipientUid:uid,eventId:"ronza-test",title:"إشعارات كاشير رونزا",body:"وصل إشعار الاختبار من الخادم."},webpush:{headers:{Urgency:"high",TTL:"180"}}});
    return {ok:true};
  }
  throw new HttpsError("invalid-argument","إجراء غير معروف");
});
exports.ronzaReceiptEvent=onDocumentUpdated({document:"sales/{sale}",region:"us-central1",retry:true},async event=>{
  const prev=event.data?.before.data(), sale=event.data?.after.data();
  const id=sale?.lastPrintEventId, heading=titles.get(sale?.printStatus);
  if(!heading || !validId(id) || prev?.lastPrintEventId===id || !Number.isFinite(sale.total))return;
  const eventTime=Date.parse(event.time);
  if(!Number.isFinite(eventTime) || Date.now()-eventTime>3600000)return;
  // Old APKs persist this exact print marker. Ignore unrelated invoice edits and revoked actors.
  const actor=sale.lastPrintedBy;
  if(!validId(actor))return;
  const actorProfile=(await db.doc("users/"+actor).get()).data();
  if(!actorProfile || actorProfile.disabled || (actorProfile.role!=="admin" && (actorProfile.role!=="cashier" || actor!==sale.cashierUid)))return;
  const accounts=await db.collection("users").where("role","==","admin").get();
  const eventId=hash(event.params.sale+"|"+id);
  const title=heading+" رقم "+String(sale.no||"").slice(0,75);
  const body="المبلغ "+Number(sale.total).toLocaleString("en-US")+" جنيه سوداني • "+String(sale.cashier||"").slice(0,100);
  const tried=new Set();
  for(const account of accounts.docs){
    if(account.data().disabled)continue;
    const devices=await account.ref.collection("devices").where("enabled","==",true).get();
    for(const device of devices.docs){
      const {token,platform}=device.data();
      if(!token || !["android","web"].includes(platform) || tried.has(token))continue;
      tried.add(token);
      const receipt=db.doc("ronzaReceiptDeliveries/"+hash(eventId+"|"+token));
      const held=await db.runTransaction(async tx=>{
        const [old,user,nowDevice]=await tx.getAll(receipt,account.ref,device.ref);
        if(old.data()?.done || !nowDevice.data()?.enabled || nowDevice.data().token!==token || user.data()?.disabled || user.data()?.role!=="admin")return false;
        if((old.data()?.lease||0)>Date.now())throw Error("dispatch in progress");
        tx.set(receipt,{lease:Date.now()+60000,expiresAt:Timestamp.fromMillis(eventTime+2*86400000)});
        return true;
      });
      if(!held)continue;
      try{
        // The bundled Android receiver checks recipientUid and the device's opt-in on receipt.
        await getMessaging().send({token,data:{recipientUid:account.id,eventId,title,body},
          android:{priority:"high",ttl:3600000},webpush:{headers:{Urgency:"high",TTL:"3600"}}});
      }catch(e){
        if(e.code!=="messaging/registration-token-not-registered" && e.code!=="messaging/invalid-registration-token"){
          await receipt.delete();throw e;
        }
        await db.runTransaction(async tx=>{if((await tx.get(device.ref)).data()?.token===token)tx.update(device.ref,{enabled:false});});
      }
      await receipt.set({done:true,expiresAt:Timestamp.fromMillis(eventTime+2*86400000)});
    }
  }
  const expired=await db.collection("ronzaReceiptDeliveries").where("expiresAt","<",Timestamp.now()).limit(100).get();
  if(!expired.empty){const batch=db.batch();expired.forEach(doc=>batch.delete(doc.ref));await batch.commit();}
});
