import {activePrice,baseAt,entryRecord,exposure,formatFX,saleFloor} from "./fx-risk.js";
import {calendarDate,DAY,offerPrice,shiftDate} from "./ronza-metrics.js";

const money=n=>formatFX(n)+" ج";
const dollars=n=>Number.isFinite(n)?"$"+formatFX(n,6):"غير موثّق";
const percent=value=>Number.isFinite(value)?formatFX(value)+"%":"—";
const text=(tag,content,cls)=>{
  const el=document.createElement(tag);el.textContent=content;if(cls)el.className=cls;return el;
};
export function mountRiskPanel(host,ctx){
  host.innerHTML=`<h3>حماية الأسعار من تغيّر الدولار</h3><p class="hint" id="fx-rate-info"></p><div class="agent-grid" id="fx-stats"></div>
  <div class="agent-period"><label>حالة الصنف<select id="fx-filter"><option value="all">كل الأصناف</option><option value="missing">تنقصها بيانات حماية</option><option value="loss">سعرها تحت الحد</option><option value="paused">عروض متوقفة</option></select></label><label>ابحث بالاسم أو الباركود<input type="search" id="fx-search"></label><label>الصنف<select id="fx-product"></select></label></div>
  <p id="fx-entry"></p><div id="fx-values" class="agent-grid"></div>
  <h4>جرّب سعر الصرف والخصم</h4><div class="agent-period"><label>دولار السيناريو بالجنيه<input id="fx-scenario" type="number" min="0.01" step="any" inputmode="decimal" placeholder="سعر اليوم"></label><label>خصم من سعر اليوم %<input id="fx-discount" type="number" min="0" max="100" step="any" value="10"></label></div>
  <div id="fx-result" aria-live="polite"></div><p id="fx-question"></p><div class="agent-period"><button class="btn" id="fx-accept">اعتماد عرض الكوزمتك لـ٣ أيام</button><button class="btn sec" id="fx-send">إرسال التوجيهات لي على تلقرام</button></div><p id="fx-feedback" role="status"></p>
  <details><summary>احتياط ارتفاع الدولار المعتمد للبيع</summary><p>يُطبّق على تكلفة التعويض بسعر الدولار المسجل. تختار الصيدلية النسبة التي تناسبها.</p><div class="agent-period"><label>احتياط الصرف %<input id="fx-buffer" type="number" min="0" max="100" step="0.1"></label><button class="btn sec" id="fx-save-buffer">حفظ النسبة</button></div></details>
  <details id="fx-doc"><summary>توثيق تكلفة صنف قديم من فاتورة شراء</summary><label>نوع المستند<select id="fx-type"><option value="first">فاتورة الإدخال الأول</option><option value="recent">فاتورة التكلفة الحالية</option></select></label><div class="agent-period"><label>التاريخ<input type="date" id="fx-date"></label><label>تكلفة الوحدة بالجنيه<input type="number" id="fx-paid" min="0.01" step="any"></label><label>سعر الدولار في المستند<input type="number" id="fx-oldrate" min="0.01" step="any"></label><label>سعر البيع الأول إن وُثّق<input type="number" id="fx-oldprice" min="0.01" step="any"></label><button class="btn sec" id="fx-save-doc">حفظ المستند للصنف</button></div></details>`;
  const $=id=>host.querySelector("#"+id);
  const msg=v=>{$("fx-feedback").textContent=v;};
  let selected="", list=[], costsKey="", preview=null, briefKey="", sending=false, offerIsBusy=false;
  const settings=()=>ctx.fxSettings(), products=()=>ctx.products();
  const selectedProduct=()=>products().find(p=>p.id===selected);
  function tile(label,value){const el=document.createElement("div");el.className="agent-stat";el.append(text("small",label),text("b",value));return el;}
  function classify(p,s,day){
    const q=activePrice(p,s,day);
    if(q.fx.reason)return "missing";
    if(q.price<q.minimum)return "loss";
    if(p.agentOffer && p.agentOffer.until>=day && !q.offer)return "paused";
    return "ok";
  }
  function resetDoc(){
    for(const id of ["fx-date","fx-paid","fx-oldrate","fx-oldprice"])$(id).value="";
    $("fx-doc").open=false;msg("");
  }
  function drawProduct(){
    const p=selectedProduct(),s=settings(),day=calendarDate();
    preview=null;$("fx-accept").disabled=true;$("fx-accept").hidden=true;$("fx-doc").hidden=!p;
    $("fx-entry").textContent="";$("fx-values").replaceChildren();$("fx-question").textContent="";
    if(!p){$("fx-result").textContent="اختر صنفاً لعرض تكلفة الوحدة وتجربة الخصم.";return;}
    const first=p.firstEntry;
    $("fx-entry").textContent=first?"الإدخال الأول في "+first.day+" • تكلفة الوحدة "+money(first.costSDG)+" = "+dollars(first.costUSD)+" • الدولار "+money(first.rate)+(first.priceUSD?" • سعر البيع الأول "+money(first.priceSDG)+" = "+dollars(first.priceUSD):""):"الإدخال الأول غير موثّق. يمكن تسجيله من فاتورة الشراء.";
    const q=activePrice(p,s,day);
    $("fx-values").replaceChildren(tile("سعر الكاشير الآن",money(q.price)),tile("تكلفة التعويض اليوم",q.fx.replacement===null?"غير موثّقة":money(q.fx.replacement)),tile("أقل سعر مسموح الآن",q.minimum===null?"بانتظار التوثيق":money(q.minimum)));
    const scenario=$("fx-scenario").value===""?Number(s.rate):Number($("fx-scenario").value), pct=Number($("fx-discount").value), margin=Number(ctx.policy().floor??20);
    if($("fx-scenario").validity.badInput||!scenario||scenario<=0||$("fx-discount").value===""||!Number.isFinite(pct)||pct<0||pct>100){
      $("fx-result").textContent="أدخل سعر صرف موجباً وخصماً بين صفر و١٠٠٪.";return;
    }
    const fx=exposure(p,{...s,rate:scenario}), floor=saleFloor(fx,margin);
    if(fx.reason){$("fx-result").textContent="البيع موقوف لهذا الصنف. "+fx.reason+".";return;}
    const price=Math.ceil(q.base*(1-pct/100)),gap=price-fx.floor;
    const ceiling=(q.base?Math.max(0,100*(1-fx.floor/q.base)):0);
    const exchangeLimit=price/(fx.usd*(1+fx.buffer/100));
    $("fx-result").replaceChildren(text("strong",gap<0?"العرض يبيع بأقل من الحد بمقدار "+money(-gap)+" للوحدة.":"المتبقي فوق حد الحماية "+money(gap)+" للوحدة.",gap<0?"fx-danger":"fx-good"),
      text("p","عند تثبيت سعر العرض على "+money(price)+" والدولار عند "+money(scenario)+"، يبلغ حد الحماية "+money(fx.floor)+". أقصى خصم من سعر اليوم يغطي هذا الحد "+percent(Math.floor(ceiling*100)/100)+"."),
      text("p","سعر الدولار الذي يستنفد حماية التعويض عند سعر العرض "+money(exchangeLimit)+". أي مبلغ شراء موثّق بالجنيه يبقى حداً أدنى مستقلاً."));
    if(p.cat!=="cos"){ $("fx-question").textContent="تستخدم المحاكاة لمراجعة سعر البيع في هذا القسم.";return; }
    const until=calendarDate(Date.now()+2*DAY);
    const allowed=offerPrice(q.base,q.fx.floor??0,pct,margin);
    const available=!!allowed&&price>=floor&&scenario===Number(s.rate)&&p.qty>0&&(!p.expiry||p.expiry>until)&&!q.offer;
    $("fx-question").textContent=q.offer?"لهذا الصنف عرض نشط حتى "+q.offer.until+"، تابعه من قائمة العروض.":available?
      "هل نعتمد عرض "+p.name+" من "+money(q.base)+" إلى "+money(allowed)+" لمدة ٣ أيام؟ الحد بهامش "+percent(margin)+" هو "+money(floor)+".":
      "للاعتماد يلزم سيناريو سعر اليوم، ومخزون صالح، وخصم ضمن سياسة العروض يغطي الهامش "+percent(margin)+".";
    if(available)preview={id:p.id,name:p.name,price:allowed,pct,margin,until};
    $("fx-accept").hidden=!available;$("fx-accept").disabled=!available||offerIsBusy;
  }
  function refresh(){
    const s=settings(),day=calendarDate(),all=products();
    const rows=all.map(p=>({p,state:classify(p,s,day)}));
    $("fx-rate-info").textContent="الدولار المعتمد "+money(Number(s.rate)||0)+(s.rateDay?" • آخر تحديث "+s.rateDay:"")+" • احتياط الصرف "+percent(Number(s.fxBufferPct??0))+" • توجيهات تلقرام تستخدم السعر المعتمد.";
    $("fx-stats").replaceChildren(tile("تنقصها بيانات حماية",rows.filter(r=>r.state==="missing").length),tile("سعرها تحت الحد",rows.filter(r=>r.state==="loss").length),tile("عروض متوقفة أو غير مؤهلة",rows.filter(r=>r.p.agentOffer&&r.p.agentOffer.until>=day&&!activePrice(r.p,s,day).offer).length));
    const category=$("fx-filter").value, term=$("fx-search").value.trim().toLowerCase();
    list=rows.filter(({p,state})=>(category==="all"||category===state||category==="paused"&&p.agentOffer?.until>=day&&!activePrice(p,s,day).offer)&&(!term||[p.name,p.barcode].some(v=>String(v||"").toLowerCase().includes(term)))).map(r=>r.p);
    const previous=selected;
    if(!list.some(p=>p.id===selected))selected=(list.find(p=>p.cat==="cos")||list[0])?.id||"";
    if(previous!==selected)resetDoc();
    $("fx-product").replaceChildren(...list.map(p=>new Option(p.name,p.id)));$("fx-product").value=selected;
    const buffer=String(s.fxBufferPct??0);
    if(costsKey!==buffer){$("fx-buffer").value=buffer;costsKey=buffer;}
    drawProduct();
  }
  $("fx-filter").onchange=refresh;$("fx-search").oninput=refresh;
  $("fx-product").onchange=()=>{selected=$("fx-product").value;resetDoc();drawProduct();};
  $("fx-discount").oninput=$("fx-scenario").oninput=drawProduct;
  $("fx-date").max=calendarDate();
  $("fx-save-buffer").onclick=async e=>{
    const pct=Number($("fx-buffer").value),b=e.currentTarget;
    if($("fx-buffer").value===""||!Number.isFinite(pct)||pct<0||pct>100)return msg("اختر احتياطاً بين صفر و١٠٠٪.");
    b.disabled=true;try{await ctx.setBuffer(pct);msg("حُفظ احتياط الصرف.");}catch{msg("تعذر حفظ الاحتياط.");}finally{b.disabled=false;}
  };
  $("fx-save-doc").onclick=async e=>{
    const p=selectedProduct(),b=e.currentTarget,first=$("fx-type").value==="first",day=$("fx-date").value;
    if(!p||!day||day>calendarDate())return msg("اختر الصنف وتاريخ فاتورة صالحاً.");
    b.disabled=true;
    try{
      const basis=entryRecord(Number($("fx-paid").value),$("fx-oldprice").value?Number($("fx-oldprice").value):null,Number($("fx-oldrate").value),day);
      await ctx.documentCost(p.id,basis,first);resetDoc();msg("تم توثيق تكلفة "+p.name+".");refresh();
    }catch(e){msg(e.message||"تعذر الحفظ.");}finally{b.disabled=false;}
  };
  $("fx-accept").onclick=async()=>{
    const choice=preview;
    if(!choice||offerIsBusy)return;
    offerIsBusy=true;drawProduct();
    try{await ctx.activate(choice,{pct:choice.pct,floor:choice.margin,until:choice.until});msg("تم تفعيل عرض "+choice.name+" في الكاشير.");}
    catch(e){msg(e.message);}finally{offerIsBusy=false;drawProduct();}
  };
  function brief(input={},explicit=false){return ctx.api("agentFxBrief",{product:input.id||"",pct:input.pct??10,margin:input.margin??Number(ctx.policy().floor??20),send:explicit});}
  $("fx-send").onclick=async e=>{
    if(sending)return;sending=true;const b=e.currentTarget;b.disabled=true;
    try{const p=selectedProduct(), r=await brief(preview||{id:p?.id,pct:Number($("fx-discount").value)||10},true);msg(r.already?"هذه التوجيهات أُرسلت بالفعل.":"قبل تلقرام توجيهات المدير.");}
    catch{msg("تعذر إرسال التوجيهات. تحقق من الاتصال.");}finally{b.disabled=false;sending=false;}
  };
  function capture(candidate){
    if(!candidate)return;
    const key=[shiftDate(),candidate.id,candidate.pct,candidate.margin,settings().rate,settings().fxBufferPct,candidate.cost,candidate.base].join("|");
    if(key===briefKey)return;
    briefKey=key;
    brief(candidate).catch(()=>{if(briefKey===key)briefKey="";});
  }
  refresh();
  return {refresh,capture,context:()=>{
    const p=selectedProduct();if(!p)return null;
    const q=activePrice(p,settings(),calendarDate());
    return {name:p.name.slice(0,70),originalUSD:p.firstEntry?.costUSD??null,originalRate:p.firstEntry?.rate??null,currentRate:q.fx.rate,protectedCost:q.fx.floor,base:q.base,offer:preview?.price??null,reason:q.fx.reason};
  }};
}
