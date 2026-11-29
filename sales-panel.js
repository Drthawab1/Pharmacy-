import {calendarDate, DAY, offerPrice, shiftDate} from "./ronza-metrics.js";
import {campaignScenario, revenueDrivers} from "./sales-strategy.js";

const num = value => value.toLocaleString("ar-EG",{maximumFractionDigits:1});
const money = value => num(value) + " ج";
const metrics = {revenue:"المبيعات", count:"عدد الفواتير", gross:"مجمل الربح"};
function node(tag, value, cls) {
  const el = document.createElement(tag);
  if (value !== undefined) el.textContent = value;
  if (cls) el.className = cls;
  return el;
}
function measure(stats, key) {
  if (key === "gross" && (stats.missingCost || stats.invalid)) return null;
  return stats[key];
}
function change(now, before) {
  if (before === 0) return now === 0 ? "بلا تغيّر" : "لا تتوفر نسبة مقارنة";
  const pct = (now - before) / Math.abs(before) * 100;
  return (pct > 0 ? "ارتفاع " : pct < 0 ? "انخفاض " : "") + num(Math.abs(pct)) + "٪";
}
export function mountSalesPanel(host, ctx) {
  host.innerHTML = `<h3>استراتيجيات البيع</h3>
    <div class="agent-period"><label>المؤشر البياني<select data-id="metric"><option value="revenue">المبيعات بعد الخصم</option><option value="count">عدد الفواتير</option><option value="gross">مجمل الربح</option></select></label></div>
    <p data-id="trend-summary"></p><p class="strategy-key"><i></i> الفترة المختارة <i></i> الفترة السابقة المماثلة</p>
    <div class="strategy-bars" data-id="chart"></div><p data-id="detail" aria-live="polite"></p>
    <h4>توجيهات الفترة</h4><ul data-id="actions"></ul>
    <h4>جدوى حملة كوزمتك</h4><label>الصنف<select data-id="product"></select></label>
    <div class="agent-period"><label>خصم العرض ٪<input data-id="discount" type="number" min="1" max="30" step="any"></label>
    <label>مدة الحملة بالأيام<input data-id="days" type="number" min="1" max="30" step="1" value="3"></label>
    <label>تكلفة الحملة بالجنيه<input data-id="spend" type="number" min="0" step="any" value="0"></label></div>
    <p data-id="scenario" aria-live="polite"></p><p class="hint">التقدير يفترض استمرار وتيرة البيع المسجلة، ويستخدم تكلفة التعويض المحمية بسعر الصرف المعتمد. تجربة الخصم هنا لا تغيّر سعر الكاشير.</p>
    <a class="btn sec" data-id="share" target="_blank" rel="noopener noreferrer" hidden>مشاركة التوجيهات على تيليجرام</a>
    <p class="hint" data-id="share-note"></p>`;
  const el = id => host.querySelector('[data-id="'+id+'"]');
  let data = null, list = [], actions = [], result = "", selected = 0;
  el("discount").value = ctx.policy().pct ?? 10;

  function drawChart() {
    const key = el("metric").value;
    const fmt = key === "count" ? num : money;
    const label = metrics[key];
    const bars = el("chart");
    bars.replaceChildren();
    if (!data || !data.trend.length) {
      el("trend-summary").textContent = ""; el("detail").textContent = ""; return;
    }
    const {trend, current, previous, filter} = data;
    const values = trend.flatMap(b => [measure(b.current,key),measure(b.previous,key)]);
    const max = Math.max(1,...values.map(v=>Math.abs(v ?? 0)));
    const a = measure(current,key), b = measure(previous,key);
    el("trend-summary").textContent = a === null || b === null ? "بيانات الربح غير مكتملة في إحدى الفترتين." :
      label+" "+fmt(a)+" مقابل "+fmt(b)+" في الفترة السابقة · "+change(a,b);
    function describe(bucket) {
      const from = shiftDate(bucket.lo), until = shiftDate(bucket.hi-1);
      const prev = shiftDate(bucket.lo-filter.days*DAY), prevEnd = shiftDate(bucket.hi-1-filter.days*DAY);
      const pair = [bucket.current,bucket.previous].map(s=>{const v=measure(s,key);return v===null?"بيانات غير مكتملة":fmt(v);});
      return label+" من "+from+" إلى "+until+" • "+pair[0]+"، ومقابلها من "+prev+" إلى "+prevEnd+" • "+pair[1]+".";
    }
    selected = Math.min(selected,trend.length-1);
    trend.forEach((bucket,index)=>{
      const button = node("button"); button.type="button"; button.className="strategy-bar";
      button.setAttribute("aria-label",describe(bucket));button.setAttribute("aria-pressed",String(index===selected));
      const date = shiftDate(bucket.lo).slice(5);
      button.append(node("span",date,"strategy-date"));
      const tracks=node("span",undefined,"strategy-tracks");
      for (const v of [measure(bucket.current,key),measure(bucket.previous,key)]) {
        const track=node("span",undefined,"strategy-track");
        if(v===null) track.textContent="؟";
        else {
          const fill=node("i"); fill.style.width=Math.abs(v)*100/max+"%";
          if(v<0){fill.className="loss";track.append(node("b","−"));}
          track.append(fill);
        }
        tracks.append(track);
      }
      button.append(tracks);bars.append(button);
      button.onclick=()=>{
        selected=index;
        for(const [i,item] of Array.from(bars.children).entries())item.setAttribute("aria-pressed",String(i===index));
        el("detail").textContent=describe(bucket);
      };
    });
    el("detail").textContent=describe(trend[selected]);
  }
  function updateShare(){
    const link=el("share"), available=data && !data.cached && actions.length;
    link.hidden=!available;
    if(!available){link.removeAttribute("href");el("share-note").textContent=data?.cached?"تتاح المشاركة بعد مزامنة الفواتير.":"";return;}
    const lines=["توجيهات مبيعات رونزا • "+data.filter.from+" إلى "+data.filter.to,...actions];
    if(result)lines.push("محاكاة: "+result);
    // The manager chooses a recipient and confirms in Telegram.
    const params=new URLSearchParams({url:location.origin+location.pathname,text:lines.join("\n").slice(0,2400)});
    link.href="https://t.me/share/url?"+params;
    el("share-note").textContent="اختر المحادثة وأكّد الإرسال داخل تيليجرام.";
  }
  function scenario(){
    result="";
    const p=list.find(x=>x.id===el("product").value);
    const out=el("scenario");
    if(!data || !p){out.textContent=data?"لا يتوفر صنف كوزمتك بمخزون صالح للمحاكاة.":"";updateShare();return;}
    const days=el("days").valueAsNumber, spend=el("spend").valueAsNumber, pct=el("discount").valueAsNumber;
    const floor=Number(ctx.policy().floor??20);
    const units=data.current.products.get(p.id)?.units??0;
    if(!Number.isInteger(days)||days<1||days>30||!Number.isFinite(spend)||spend<0||!Number.isFinite(pct)||pct<=0||pct>30){
      out.textContent="أدخل مدة من يوم إلى ٣٠ يوماً، وخصماً حتى ٣٠٪، وتكلفة حملة تبدأ من صفر.";
    }else if(p.expiry&&p.expiry<=calendarDate(Date.now()+(days-1)*DAY)){
      out.textContent="تنتهي صلاحية هذا الصنف قبل اكتمال الحملة. قصّر المدة أو اختر صنفاً آخر.";
    }else if(p.agentOffer?.until>=calendarDate()){
      out.textContent="للصنف عرض مسجّل حالياً. راجع نتيجته وانتهاءه قبل محاكاة خصم جديد.";
    }else if(!p.cost || !p.base){
      out.textContent="وثّق تكلفة الشراء وسعر الصرف وسعر البيع قبل تقييم الحملة.";
    }else if(!offerPrice(p.base,p.cost,pct,floor) || Math.ceil(p.base*(1-pct/100))<=p.cost){
      out.textContent="هذا الخصم لا يحقق هامشاً موجباً ضمن حد الحماية. خفّض الخصم أو راجع التسعير.";
    }else if(!units || data.elapsed<1 || data.current.invalid){
      out.textContent="يلزم شفت كامل على الأقل، ومبيعات مسجلة للصنف، وفواتير فترة سليمة لتقدير الزيادة المطلوبة.";
    }else {
      const baseUnits=units*days/data.elapsed, price=offerPrice(p.base,p.cost,pct,floor);
      const offer=campaignScenario({base:p.base,cost:p.cost,price,normalUnits:baseUnits,spend,stock:p.qty,floor});
      if(offer){
        result=p.name+" • عند خصم "+num(pct)+"٪ بسعر "+money(price)+" للوحدة وإنفاق "+money(spend)+" على مدى "+num(days)+" أيام، يلزم بيع "+num(offer.needed)+" وحدة لمعادلة مساهمة البيع بالسعر العادي. المتوقع دون الحملة "+num(baseUnits)+" وحدة؛ الزيادة المطلوبة "+num(offer.lift)+"٪. "+(offer.feasible?"المخزون الحالي يكفي للاختبار.":"المخزون الحالي "+num(p.qty)+" وحدة، فلا يكفي لتحقيق هذا الحد.");
        out.textContent=result;
      }else out.textContent="راجع التكلفة والهامش قبل تقدير الحملة.";
    }
    updateShare();
  }
  function directions() {
    const {current,previous,unmet,elapsed}=data;
    actions=[];
    const drivers=revenueDrivers(current,previous);
    if(drivers){
      const parts=["أثر تغيّر عدد الفواتير "+money(drivers.volume),"وأثر تغيّر متوسط الفاتورة "+money(drivers.basket)];
      const step=drivers.volume<0 && drivers.volume<=drivers.basket?"راجع توافر الأصناف المطلوبة في الشفتات التي تراجعت فيها الفواتير.":
        drivers.basket<0?"راجع خصومات الفواتير وتغيّر مزيج الأصناف المبيعة.":"تابع عدد الفواتير ومتوسط قيمتها في الشفت القادم.";
      actions.push(parts.join(" ") + ". "+step);
    }
    if(current.invalid || current.missingCost) actions.push("استكمل بيانات الفواتير والتكلفة قبل اتخاذ قرار مبني على الربح.");
    const demand=unmet?.filter(x=>["stock","catalog"].includes(x.reason)&&x.units>0).sort((a,b)=>b.units-a.units)[0];
    if(demand)actions.push("راجع توفير "+demand.item+"؛ سُجّل طلب غير ملبّى على "+num(Number(demand.units))+" وحدة في الفترة. تابع عدد الطلبات غير الملبّاة بعد التوريد.");
    if(elapsed>=1 && !current.invalid){
      const candidates=ctx.inventory().filter(p=>p.cat!=="del"&&Number.isFinite(+p.qty)&&+p.qty>=0&&(!p.expiry||p.expiry>calendarDate()))
        .map(p=>({p,units:current.products.get(p.id)?.units??0})).filter(x=>x.units>0)
        .map(x=>({...x,cover:x.p.qty*elapsed/x.units})).filter(x=>x.cover<=3)
        .sort((a,b)=>a.cover-b.cover||b.units-a.units);
      const x=candidates[0];
      if(x)actions.push("راجع إعادة طلب "+x.p.name+"؛ المتاح الآن "+num(+x.p.qty)+" وحدة، ويغطي نحو "+num(x.cover)+" أيام حسب وتيرة الفترة. طابقها مع موعد توريد المورد.");
    }
    if(!actions.length)actions.push(current.count?"سجّل الأصناف المطلوبة غير المتوفرة، وقارن عدد الطلبات الضائعة ومجمل الربح في الشفت التالي.":"لم تُسجّل فواتير صالحة في الفترة. اختر فترة فيها مبيعات لتقييم الاستراتيجية.");
    el("actions").replaceChildren(...actions.map(s=>node("li",s)));
  }
  function render(next){
    data=next;
    if(!data){
      actions=[];list=[];el("actions").replaceChildren();el("product").replaceChildren();selected=0;
    }else{
      directions();
      const prior=el("product").value;
      list=ctx.inventory().filter(p=>p.cat==="cos" && p.qty>0 && (!p.expiry||p.expiry>calendarDate()))
        .sort((a,b)=>(data.current.products.get(b.id)?.units??0)-(data.current.products.get(a.id)?.units??0));
      el("product").replaceChildren(...list.map(p=>new Option(p.name,p.id)));
      if(list.some(p=>p.id===prior))el("product").value=prior;
    }
    drawChart();scenario();
  }
  el("metric").onchange=drawChart;
  el("product").onchange=scenario;
  for(const key of ["discount","days","spend"])el(key).oninput=scenario;
  return {render, advice:()=>actions.slice(0,3).map(s=>s.slice(0,180)), scenario:()=>result.slice(0,420)};
}
