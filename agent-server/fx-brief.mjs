import {activePrice,formatFX,saleFloor} from "../fx-risk.js";
import {calendarDate,DAY,offerPrice,shiftDate} from "../ronza-metrics.js";

export function managerInstructions(product,settings,pct,margin,day=calendarDate()){
  const rate=Number(settings.rate), f=formatFX;
  const lines=["توجيهات مدير رونزا • "+day,"سعر الدولار المعتمد "+f(rate)+" ج • احتياط الصرف "+f(Number(settings.fxBufferPct??0))+"%."];
  if(!product){
    lines.push("البيع: راجع البنود الموقوفة في «حماية الأسعار» قبل منح خصم فاتورة.",
      "العروض: اختر صنف كوزمتك له تكلفة موثقة ومخزون قبل تحديد السعر.",
      "الحملات: راجع سعر العرض والمتاح في الكاشير قبل النشر.");return lines.join("\n");
  }
  const p=product,q=activePrice(p,settings,day),name=String(p.name||"الصنف").slice(0,95);
  const prefix="البيع: "+name+" — ";
  if(q.fx.reason){
    lines.push(prefix+q.fx.reason+". استكمل بيانات الشراء قبل البيع.","العروض والحملات: أوقف إعلان سعر لهذا الصنف حتى تكتمل بياناته.");return lines.join("\n");
  }
  lines.push(prefix+"سعر الكاشير "+f(q.price)+" ج وحدّه الأدنى "+f(q.minimum)+" ج.");
  if(q.price<q.minimum){lines.push("أعد تسعير الصنف قبل البيع، وأوقف ترويج السعر القديم.");return lines.join("\n");}
  if(q.offer){lines.push("العرض الجاري: راقب عدد الوحدات وربحها حتى "+q.offer.until+".",
    "الحملة: راجع الكمية المتاحة "+f(Number(p.qty))+" وحدة قبل نشر العرض.");return lines.join("\n");}
  const price=offerPrice(q.base,q.fx.floor,pct,margin);
  if(p.cat==="cos"&&price&&p.qty>0&&(!p.expiry||p.expiry>calendarDate(Date.parse(day+"T12:00:00Z")+2*DAY))){
    lines.push("هل نعتمد عرض "+name+" من "+f(q.base)+" إلى "+f(price)+" ج لثلاثة أيام؟ خصم "+f(pct)+"%، والحد بهامش "+f(margin)+"% هو "+f(saleFloor(q.fx,margin))+" ج.",
      "الحملة: اعتمد السعر في الكاشير أولاً، ثم تابع الوحدات ومجمل ربح العرض قبل تمديده.");
  }else{
    lines.push("العروض: راجع أهلية الصنف والهامش قبل اعتماد خصم جديد.","الحملات: اختر عرضاً مؤهلاً من صفحة المدير وراجع الكميات قبل النشر.");
  }
  return lines.join("\n");
}
export async function recordBrief(env,input,p,settings,send){
  const pct=Number(input.pct), margin=Number(input.margin);
  if(!Number.isFinite(pct)||pct<0||pct>100||!Number.isFinite(margin)||margin<0||margin>=100)throw Object.assign(Error(),{status:400});
  const day=shiftDate(), db=env.DB,body=managerInstructions(p,settings,pct,margin),now=Date.now();
  await db.prepare("INSERT INTO agent_fx_briefs(day,body,observed) VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET body=excluded.body,observed=excluded.observed").bind(day,body,now).run();
  if(input.send!==true)return {recorded:true};
  const lock=await db.prepare("UPDATE agent_fx_briefs SET lease=? WHERE day=? AND lease<=? AND (last_body IS NULL OR last_body<>?)").bind(now+90000,day,now,body).run();
  if(!lock.meta.changes){
    const prior=await db.prepare("SELECT last_body FROM agent_fx_briefs WHERE day=?").bind(day).first();
    if(prior?.last_body===body)return {already:true};
    throw Object.assign(Error(),{status:409});
  }
  try{
    await send(env,env.TELEGRAM_CHAT_ID,body);
    await db.prepare("UPDATE agent_fx_briefs SET last_body=?,lease=0 WHERE day=? AND lease=?").bind(body,day,now+90000).run();
  }catch(e){
    await db.prepare("UPDATE agent_fx_briefs SET lease=0 WHERE day=? AND lease=?").bind(day,now+90000).run();throw e;
  }
  return {sent:true};
}
