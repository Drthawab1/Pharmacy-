import {mountFacebook} from "./facebook-panel.js";
import {mountSalesPanel} from "./sales-panel.js";
import {salesTrend} from "./sales-strategy.js";
import {mountRiskPanel} from "./fx-panel.js";
import {analyze,calendarDate,DAY,departmentActions,liveOffer,offers,shiftDate,shiftStart,signals,top} from "./ronza-metrics.js";
const fmt=n=>Number(n).toLocaleString("en-US",{maximumFractionDigits:2});
const sdg=n=>fmt(n)+" ج";
const usd=n=>"$"+fmt(n);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const table=(head,rows)=>rows.length?'<div class="agent-scroll"><table><thead><tr>'+head.map(h=>"<th>"+esc(h)+"</th>").join("")+"</tr></thead><tbody>"+rows.map(r=>"<tr>"+r.map(x=>"<td>"+esc(x)+"</td>").join("")+"</tr>").join("")+"</tbody></table></div>":"<p>ما في بيانات للفترة دي.</p>";
const card=(label,value)=>'<div class="agent-stat"><small>'+esc(label)+'</small><b>'+esc(value)+'</b></div>';
const btn=(id,label)=>'<button type="button" class="btn sec" id="'+id+'">'+label+'</button>';
const dateFrom = ms=>new Date(ms).toISOString().slice(0,10);
const notesLabel={manager:"ملاحظة المدير",task:"مهمة",reply:"رد",pending:"بانتظار التحقق",failed:"تعذّر التسليم"};
export function mountAgent(root,ctx){
  root.className="agent";
  root.innerHTML=`<section class="card agent-chat" id="agent-chat" data-agent-state="idle">
    <div class="agent-chat-head"><button type="button" class="orb-button" id="agent-orb" aria-label="اكتب سؤالاً لوكيل رونزا" title="اكتب سؤالاً لوكيل رونزا"><span class="ronza-owl" aria-hidden="true"><i class="owl-ear"></i><i class="owl-ear right"></i><i class="owl-coat"></i><i class="owl-glasses"><i></i><i></i></i><i class="owl-beak"></i></span></button>
    <div><h2>وكيل رونزا</h2><p class="agent-chat-state" id="agent-status" role="status">اضغط على الرمز لكتابة سؤالك</p></div></div>
    <div class="agent-chat-body"><label>اسأل الوكيل عن أرقام الفترة<textarea id="question" rows="2" maxlength="450" placeholder="أي قسم أبدأ به لزيادة الربح؟"></textarea></label><label><input type="checkbox" id="include-person"> ضمّ أرقام الصيدلي المختار أعلاه للسؤال</label>${btn("ask","اسأل الوكيل")}<p id="answer" aria-live="polite"></p></div></section>
  <section class="card"><div class="agent-period"><label>الفترة<select id="period"><option value="week">آخر ٧ شفتات</option><option value="today">الشفت الحالي</option><option value="month">هذا الشهر</option><option value="custom">فترة أختارها</option></select></label><label>من<input type="date" id="from"></label><label>إلى<input type="date" id="until"></label>${btn("apply","عرض")}</div><small id="fresh" role="status"></small></section>
  <section class="card strategy-panel" id="sales-strategy"></section><section class="card fx-panel" id="fx-panel"></section><section class="card"><h3>المبيعات والربح</h3><div class="agent-grid" id="totals"></div><p id="comparison"></p><div id="quality"></div><div id="cats"></div><details><summary>خطة عمل كل قسم</summary><div id="actions"></div></details></section>
  <section class="card"><h3>هدف الشهر · ٢٥٬٠٠٠ دولار صافي</h3><div id="goal"></div><details><summary>تسجيل مصاريف الشهر وتسوياته</summary><label id="cost-label" for="expenses"></label><input type="number" min="0" step="0.01" id="expenses" placeholder="بالدولار">${btn("save-cost","حفظ المبلغ")}<p class="hint">أدخل المصاريف والمرتجعات والضرائب المستحقة غير المحتسبة في الفواتير مرة واحدة. تكلفة البضاعة محسوبة بالفعل.</p></details></section>
  <section class="card"><h3>أداء الصيادلة</h3><div id="people"></div><label>تفاصيل أصناف الصيدلي<select id="person"></select></label><div id="mix"></div></section>
  <section class="card"><h3>الأصناف</h3><label>رتّب حسب<select id="ranking"><option value="units">الكمية المبيعة</option><option value="invoices">عدد الفواتير التي ظهر فيها الصنف</option><option value="revenue">قيمة المبيعات</option><option value="gross">مجمل الربح المعلوم</option></select></label><div id="items"></div><h3>طلبات لم تكتمل</h3><div id="demand"></div></section>
  <section class="card"><h3>آخر تحقيق تلقائي</h3><p id="investigation" style="white-space:pre-line" role="status">جارٍ قراءة آخر مراجعة للشفت…</p></section><section class="card"><h3>متابعة الشفت</h3><div id="checks"></div></section>
  <section class="card"><h3>عروض الكوزمتك</h3><div class="agent-period"><label>الخصم %<input id="pct" type="number" min="1" max="30" value="10"></label><label>أقل هامش بعد الخصم %<input id="floor" type="number" min="0" max="99" value="20"></label><label>العرض حتى<input id="expiry" type="date"></label></div><p class="hint">يختار الوكيل الأصناف التي يغطي مخزونها ١٤ يوماً أو أكثر وفق مبيعات الفترة. السعر المعتمد يطبّق في كاشير الويب.</p><details><summary>تفويض الوكيل بالعروض</summary><p class="hint">عند فتح المدير لهذا التبويب واتصال بيانات الأسبوع، يفعّل الوكيل عرضاً واحداً كل ٧ أيام لمدة ٣ أيام. يستخدم نسب الخصم والهامش المحفوظة أدناه.</p><label><input type="checkbox" id="delegate"> تفعيل العروض تلقائياً</label><label><input type="checkbox" id="delegate-fb"> نشر العرض التلقائي على صفحة فيسبوك عند ربطها</label><label><input type="checkbox" id="delegate-wa"> إرسال العرض التلقائي لمشتركي واتساب عند الربط</label>${btn("save-policy","حفظ تفويض العروض")}<small id="saved-policy"></small></details><div id="promos"></div><details><summary>نتائج العروض في الفترة</summary><div id="outcomes"></div></details></section>
  <section class="card" id="fb-studio"></section><section class="card"><h3>حملات فيسبوك وواتساب</h3><div id="channels"></div><details><summary>طلبات الربط والصلاحيات</summary><p>للنشر العضوي على فيسبوك يحتاج الوكيل صلاحية النشر على صفحة صيدلية رونزا. لواتساب يحتاج رقم WhatsApp Business Platform وقالب عروض عربي معتمد. تُحفظ مفاتيح الربط في إعدادات الخدمة.</p><p>ليدخل العميل قائمة عروض واتساب يرسل «أوافق على عروض رونزا» إلى رقم الأعمال بعد تفعيل الربط. يمكنه الانسحاب بإرسال «توقف». إدارة الإعلانات المدفوعة تحتاج حساب الإعلانات وميزانية منفصلة.</p></details><div id="campaigns"></div></section>
  <section class="card"><h3>مهام الصيادلة على تلقرام</h3><p class="hint">الصيدلي يربط حسابه من «مبيعاتي». يرسل الوكيل للمدير ملخص آخر شفت مكتمل يومياً.</p><label><input type="checkbox" id="auto"> إرسال مهمة متابعة بعد الشفت للصيادلة المرتبطين الذين سجّلوا مبيعات</label><label>الصيدلي<select id="recipient"></select></label><label>مهمة أو سؤال<textarea id="task" maxlength="1200" rows="2"></textarea></label>${btn("send","إرسال للصيدلي")} ${btn("refresh","تحديث المحادثات")}<div id="notes"></div></section><div id="agent-message" role="status"></div>`;
  const $=id=>root.querySelector("#"+id), alive=()=>root.isConnected&&ctx.active();
  const studio=mountFacebook($("fb-studio"),ctx);
  const chat = $("agent-chat");
  function setChatState(state, message) {
    chat.dataset.agentState = state;
    $("agent-status").textContent = message;
    $("answer").setAttribute("aria-busy", String(state === "thinking"));
  }
  const owl=$("agent-orb");
  owl.onpointermove=e=>{const r=owl.getBoundingClientRect();owl.style.setProperty("--gaze",Math.max(-3,Math.min(3,(e.clientX-r.left-r.width/2)/8))+"px");};
  owl.onpointerleave=()=>owl.style.setProperty("--gaze","0px");
  owl.onclick=()=>{$("question").focus();};
  $("question").oninput = () => {
    if (chat.dataset.agentState !== "thinking")
      setChatState("idle", $("question").value.trim() ? "اضغط «اسأل الوكيل» للإرسال" : "اضغط على الرمز لكتابة سؤالك");
  };
  const risk=mountRiskPanel($("fx-panel"),ctx);
  const strategy=mountSalesPanel($("sales-strategy"),{inventory:()=>products(),policy:ctx.policy});
  let trend=[],elapsed=0;
  let current, previous, monthly, filter, unmet=[], cached=true, costs=null, costsLoaded=false, remote={staff:[],notes:[]}, channels=null, generation=0, stop=()=>{};
  const say=t=>ctx.toast(t);
  const err=e=>e.message||"تعذر الاتصال. جرّب مرة أخرى.";
  async function action(button,fn){
    button.disabled=true;
    try{await fn();}catch(e){if(alive())say(err(e));}finally{if(alive())button.disabled=false;}
  }
  function dates(){
    const end=shiftDate(), n=shiftStart(end);
    if($("period").value==="custom")return;
    $("until").value=end;
    $("from").value=$("period").value==="month"?end.slice(0,7)+"-01":$("period").value==="today"?end:dateFrom(n-6*DAY);
  }
  function showGoal(){
    if(!monthly || !filter)return;
    const end=filter.to, complete=!monthly.invalid&&!monthly.missingCost&&!monthly.missingRate;
    const actual=complete&&costs!==null?monthly.grossUSD-costs:null;
    const nextMonth=Date.parse(end.slice(0,7)+"-01T06:00:00Z");const d=new Date(nextMonth);d.setUTCMonth(d.getUTCMonth()+1);
    const daysLeft=Math.max(0,(d.getTime()-Math.min(Date.now(),shiftStart(end)+DAY))/DAY);
    $("goal").innerHTML='<p>من أول شفت في '+esc(end.slice(0,7))+' حتى '+esc(end)+'</p><div class="agent-grid">'+card("مجمل الربح المحسوب بسعر كل فاتورة",usd(monthly.grossUSD))+card("الصافي بعد المصاريف المسجلة",actual===null?"بانتظار اكتمال البيانات":usd(actual))+(actual!==null?card("المتبقي للهدف",usd(Math.max(0,25000-actual)))+(daysLeft>0?card("صافي الربح المطلوب يومياً فيما تبقى",usd(Math.max(0,25000-actual)/daysLeft)):""):"")+'</div>';
    if(actual!==null){
      const pct=actual/25000*100;
      $("goal").insertAdjacentHTML("beforeend",'<label class="strategy-goal">نسبة تحقيق الهدف '+esc(pct.toLocaleString("ar-EG",{maximumFractionDigits:1}))+'٪ <progress max="100" value="'+Math.max(0,Math.min(100,pct))+'"></progress></label>');
    }
    if(!complete)$("goal").insertAdjacentHTML("beforeend","<p>راجع الفواتير المستبعدة وتكاليف البنود وأسعار الصرف الناقصة قبل اعتماد الصافي.</p>");
    else if(costs===null)$("goal").insertAdjacentHTML("beforeend","<p>"+(costsLoaded?"أدخل المصاريف المتراكمة حتى نهاية الفترة لحساب المسافة إلى الهدف.":"تعتمد قراءة الصافي على مزامنة سجل المصاريف.")+"</p>");
    $("cost-label").textContent="إجمالي المصاريف والتسويات من أول الشهر حتى "+end;
  }
  function drawItems(){
    if(!current)return;
    const rows=top(current.products,$("ranking").value);
    $("items").innerHTML=table(["الصنف","القسم","الوحدات","الفواتير","المبيعات","مجمل ربح معلوم"],rows.map(x=>[x.name,x.cat,fmt(x.units),fmt(x.invoices),sdg(x.revenue),sdg(x.gross)]));
  }
  function drawPerson(){
    const p=current?.staff.get($("person").value);
    $("mix").innerHTML=p?table(["الصنف","القسم","الكمية","المبيعات","مجمل ربح معلوم"],top(p.items).map(x=>[x.name,x.cat,fmt(x.units),sdg(x.revenue),sdg(x.gross)])):"";
  }
  const products=()=>ctx.products().map(p=>({...p,base:ctx.base(p),cost:ctx.cost(p)}));
  let autoBusy=false, lastAttempt=0;
  async function autoOffer(){
    const conf=ctx.policy();
    if(!current || !channels || !alive() || cached || !conf.enabled || filter.days!==7 || filter.to!==shiftDate() || autoBusy || Date.now()-lastAttempt<60000)return;
    const day=calendarDate(),until=calendarDate(Date.now()+2*DAY),eligible=offers(products(),current,7,conf,day);
    const candidate=eligible.find(p=>(!p.expiry||p.expiry>until)&&!liveOffer(p,p.base,p.cost));
    if(!candidate)return;
    autoBusy=true;lastAttempt=Date.now();
    try{
      const activated=await ctx.activate(candidate,{...conf,until,automatic:true});
      if(!activated || !alive())return;
      say("فعّل الوكيل عرضاً على "+candidate.name);
      for(const [channel,allowed] of [["facebook",conf.facebook],["whatsapp",conf.whatsapp]]){
        if(allowed&&channels[channel]&&(channel!=="whatsapp"||channels.subscribers)){
          await ctx.api("agentPublish",{channel,product:candidate.id,until,price:candidate.price,...(channel==="facebook"?await studio.banner(candidate,{until,price:candidate.price}):{})});
        }
      }
    }catch(e){if(alive())say(err(e));}finally{autoBusy=false;}
  }
  function drawOffers(){
    studio.products();
    if(!current||!filter)return;
    const pct=Number($("pct").value),floor=Number($("floor").value),day=calendarDate(), all=products();
    const until=$("expiry").value;
    const proposed=offers(all,current,filter.days,{pct,floor},day).filter(p=>!liveOffer(p,p.base,p.cost,day)).slice(0,10);
    if(!cached && ctx.fxSettings().rate>0 && pct>0 && pct<=30 && floor>=0 && floor<100){
      const focus=proposed[0]||all.find(p=>p.qty>0 && (!p.cost || p.base<p.cost || p.agentOffer));
      if(focus)risk.capture({id:focus.id,pct,margin:floor,cost:focus.cost,base:focus.base});
    }
    const active=all.filter(p=>liveOffer(p,p.base,p.cost,day));
    const box=$("promos");box.replaceChildren();
    function entry(text,label,callback){
      const row=document.createElement("div");row.className="agent-offer";
      const span=document.createElement("span");span.textContent=text;
      const b=document.createElement("button");b.className="btn sec sm";b.textContent=label;
      b.onclick=()=>action(b,callback);row.append(span,b);box.append(row);return row;
    }
    for(const p of active){
      const o=p.agentOffer, row=entry(p.name+" · عرض نشط "+sdg(o.price)+" حتى "+o.until,"إنهاء العرض",async()=>{await ctx.end(p.id,o.id);say("تم إنهاء العرض");});
      for(const [channel,label] of [["facebook","فيسبوك"],["whatsapp","واتساب"]]){
        if(!channels?.[channel] || channel==="whatsapp" && !channels.subscribers)continue;
        const b=document.createElement("button");b.className="btn sm";b.textContent="نشر على "+label;row.append(b);
        b.onclick=()=>action(b,async()=>{await ctx.api("agentPublish",{channel,product:p.id,price:o.price,until:o.until,...(channel==="facebook"?await studio.banner(p,o):{})});say("أضيفت الحملة لقائمة الإرسال");await getChannels();});
      }
      const copy=document.createElement("button");copy.className="btn sec sm";copy.textContent="نسخ نص العرض";row.append(copy);
      copy.onclick=()=>action(copy,async()=>{await navigator.clipboard.writeText("عرض صيدلية رونزا في الخرطوم على "+p.name+" بسعر "+sdg(o.price)+" حتى "+o.until+" أو نفاد الكمية.");say("تم نسخ العرض");});
    }
    for(const p of proposed){
      entry(p.name+" · المخزون "+fmt(p.qty)+" · بِيع "+fmt(p.units)+" · من "+sdg(p.base)+" إلى "+sdg(p.price)+" · فوق حد الحماية "+sdg(p.price-p.cost),"تفعيل العرض",async()=>{
        if(!until||until<day || until>calendarDate(Date.now()+30*DAY) || p.expiry && until>=p.expiry)throw Error("اختر تاريخاً خلال ٣٠ يوماً وقبل انتهاء الصنف.");
        await ctx.activate(p,{pct,floor,until});say("تم تفعيل العرض في كاشير الويب");
      });
    }
    void autoOffer();
    if(!box.childElementCount)box.textContent="ما في صنف مؤهل بالشروط الحالية. راجع التكلفة والمخزون أو غيّر شروط العرض.";
  }
  function drawStrategy(){
    strategy.render(current?{current,previous,trend,filter,cached,unmet,elapsed}:null);
  }
  function draw(){
    if(!current||!alive())return;
    const a=current;
    $("totals").innerHTML=card("المبيعات بعد الخصم",sdg(a.revenue))+card("مجمل ربح البنود معلومة التكلفة",sdg(a.gross))+card("عدد الفواتير",fmt(a.count))+card("متوسط الفاتورة",sdg(a.count?a.revenue/a.count:0))+card("من المبيعات آجل",sdg(a.credit));
    $("comparison").textContent="الفترة السابقة المماثلة سجلت "+sdg(previous.revenue)+"؛ فرق المبيعات "+sdg(a.revenue-previous.revenue)+".";
    $("quality").textContent="بنود بلا تكلفة مؤكدة "+a.missingCost+" · فواتير بلا سعر صرف "+a.missingRate+" · فواتير مستبعدة لخلل في البيانات "+a.invalid;
    $("cats").innerHTML=table(["القسم","الكمية","المبيعات","مجمل ربح معلوم","الهامش"],top(a.departments,"revenue").map(x=>[x.name,fmt(x.units),sdg(x.revenue),sdg(x.gross),x.missing||!x.revenue?"غير مكتمل":(100*x.gross/x.revenue).toFixed(1)+"%"]));
    $("actions").innerHTML=table(["القسم","التغيّر في المبيعات","إجراء مقترح","مؤشر المتابعة"],departmentActions(a,previous));
    $("outcomes").innerHTML=table(["الصنف في العرض","وحدات بسعر العرض","فواتير","مبيعات","مجمل ربح معلوم"],top(a.promotions).map(p=>[p.name,fmt(p.units),p.invoices,sdg(p.revenue),sdg(p.gross)]));
    const staff=[...a.staff];const names=ctx.users();
    for(const u of names)if(u.role==="cashier"&&!u.disabled&&!a.staff.has(u.id))staff.push([u.id,{name:u.name||u.username,units:0,revenue:0,gross:0,invoices:0}]);
    $("people").innerHTML=table(["الصيدلي","فواتير","وحدات","مبيعات","مجمل ربح معلوم"],staff.map(([,x])=>[x.name,fmt(x.invoices),fmt(x.units),sdg(x.revenue),sdg(x.gross)]))+"<p class='hint'>تُقرأ هذه النتائج مع ساعات الحضور وحركة الزبائن وتوفر الأصناف. القرار الوظيفي للمدير.</p>";
    const chosen=$("person").value;$("person").replaceChildren(...staff.map(([id,p])=>new Option(p.name,id)));if(staff.some(([id])=>id===chosen))$("person").value=chosen;
    drawPerson();drawItems();showGoal();drawOffers();drawStrategy();
    const rec=signals(a,products(),filter.days);$("checks").innerHTML=rec.length?"<ul>"+rec.map(x=>"<li>"+esc(x.text)+"</li>").join("")+"</ul>":"لم تظهر تنبيهات من قواعد التكلفة والهامش وتغطية المخزون في الفترة.";
  }
  function period(){
    const from=$("from").value,to=$("until").value;
    if(!from||!to||from>to||to>shiftDate())return say("اختر فترة مكتملة التواريخ وتنتهي اليوم أو قبله.");
    const start=shiftStart(from),end=shiftStart(to)+DAY,days=Math.round((end-start)/DAY),month=shiftStart(to.slice(0,7)+"-01");
    if(days>366)return say("اختر فترة أقصاها سنة في كل تقرير.");
    setChatState("idle", "اضغط على الرمز لكتابة سؤالك");
    $("answer").textContent="";
    const gen=++generation;stop();unmet=[];filter={from,to,days};current=previous=monthly=null;costs=null;costsLoaded=false;$("expenses").value="";$("fresh").textContent="جارٍ قراءة فواتير الفترة…";
    for(const id of ["totals","comparison","quality","cats","goal","people","mix","items","checks","promos","outcomes","actions","answer"])$(id).replaceChildren();
    $("person").replaceChildren();drawStrategy();
    $("demand").textContent="جارٍ قراءة الطلبات غير المكتملة…";
    ctx.api("agentDemand",{from,to}).then(r=>{if(gen!==generation||!alive())return;unmet=r.rows;drawStrategy();$("demand").innerHTML=r.rows.length?table(["الصنف","السبب","عدد الطلبات","الكمية المطلوبة"],r.rows.map(x=>[x.item,({stock:"نفاد",catalog:"غير مدرج",price:"السعر"})[x.reason],x.requests,fmt(x.units)])):"لم يسجل الفريق طلبات غير مكتملة في الفترة.";}).catch(()=>{if(gen===generation&&alive())$("demand").textContent="تعذرت قراءة سجل الطلبات.";});
    ctx.api("agentCosts",{day:to}).then(r=>{if(gen===generation&&alive()){costs=r.amount;costsLoaded=true;$("expenses").value=costs??"";showGoal();}}).catch(()=>{});
    stop=ctx.watch(Math.min(start-days*DAY,month),end,s=>{
      if(gen!==generation||!alive())return;
      const now=Date.now(),cut=Math.min(end,now);
      const rows=s.docs.map(d=>d.data()).filter(r=>r.createdAt?.toMillis);
      const range=(lo,hi)=>rows.filter(r=>{const t=r.createdAt.toMillis();return t>=lo&&t<hi;});
      elapsed=(cut-start)/DAY;trend=salesTrend(rows,from,days,cut);
      cached=s.metadata.fromCache;current=analyze(range(start,cut));previous=analyze(range(start-days*DAY,cut-days*DAY));monthly=analyze(range(month,cut));
      $("fresh").textContent=(cached?"نسخة الجهاز؛ بانتظار مزامنة الخادم":"بيانات الفواتير متزامنة")+" · الشفت يبدأ ٨ صباحاً بتوقيت الخرطوم";draw();
    },()=>{if(alive()&&gen===generation){current=null;drawStrategy();$("fresh").textContent="تعذرت قراءة فواتير الفترة؛ تحقق من اتصال حساب المدير وأعد العرض.";}});
  }
  function drawTeam(){
    const users=ctx.users(), mapped=new Map(users.map(u=>[u.id,u.name||u.username]));
    const recipients=users.filter(u=>u.role==="cashier"&&!u.disabled&&remote.staff.includes(u.id));
    const selected=$("recipient").value;$("recipient").replaceChildren(...(recipients.length?recipients.map(u=>new Option(mapped.get(u.id),u.id)):[new Option("بانتظار ربط حساب صيدلي","")]));
    if(recipients.some(u=>u.id===selected))$("recipient").value=selected;
    $("auto").checked=!!remote.auto;
    $("notes").innerHTML=table(["الصيدلي","الوقت بتوقيت الخرطوم","النوع","النص"],remote.notes.map(n=>[(n.uid==="manager"?"المدير":mapped.get(n.uid)||"حساب سابق"),new Date(n.created).toLocaleString("ar",{timeZone:"Africa/Khartoum"}),notesLabel[n.kind]||n.kind,n.body]));
  }
  async function team(){const r=await ctx.api("agentState");if(!alive())return;remote=r;drawTeam();}
  async function getChannels(){
    const r=await ctx.api("agentChannels");if(!alive())return;channels=r;
    $("channels").textContent="فيسبوك "+(r.facebook?"متصل":"يحتاج ربط صفحة رونزا وصلاحية النشر")+" · واتساب "+(r.whatsapp?"متصل":"يحتاج رقم الأعمال وقالب عرض معتمد وربط استقبال الموافقات")+" · مشتركو العروض "+fmt(r.subscribers);
    $("campaigns").innerHTML=r.history.length?table(["القناة","العرض","حالة التنفيذ","قبلتها المنصة"],r.history.map(x=>[x.channel,x.product,({queued:"في الانتظار",expired:"انتهت",review:"تحتاج مراجعة",complete:"اكتملت المعالجة"})[x.state]||x.state,fmt(x.accepted)])):"";
    drawOffers();
  }
  $("auto").onchange=e=>action(e.target,async()=>{try{await ctx.api("agentAuto",{enabled:$("auto").checked});remote.auto=$("auto").checked;}finally{drawTeam();}});
  $("send").onclick=e=>action(e.target,async()=>{if(!$("recipient").value||!$("task").value.trim())throw Error("اختر صيدلياً مرتبطاً واكتب المهمة.");await ctx.api("agentTask",{uid:$("recipient").value,text:$("task").value.trim()});$("task").value="";say("وصلت المهمة إلى خدمة تلقرام");await team();});
  $("refresh").onclick=e=>action(e.target,team);
  $("ask").onclick=e=>action(e.target,async()=>{
    const question=$("question").value.trim(),gen=generation;
    if (!question) { $("question").focus(); return; }
    if (!current || cached) {
      setChatState("error", "بانتظار مزامنة الفواتير. أعد الإرسال بعد المزامنة.");
      return;
    }
    const a=current, summary={from:filter.from,until:filter.to,invoices:a.count,salesSDG:a.revenue,priorSalesSDG:previous.revenue,knownGrossSDG:a.gross,missingCostLines:a.missingCost,excludedInvoices:a.invalid,missingRates:a.missingRate,monthKnownGrossUSD:monthly.grossUSD,monthHasMissingData:!!(monthly.missingCost||monthly.invalid||monthly.missingRate),monthExpensesUSD:costs,
      departments:top(a.departments,"revenue"),topItems:top(a.products).slice(0,6).map(x=>({name:x.name,units:x.units,revenue:x.revenue})),operations:signals(a,products(),filter.days).map(x=>x.text)};
    summary.selectedProductFX=risk.context();
    const strategyContext={salesActions:strategy.advice(),campaignSimulation:strategy.scenario()};
    if(JSON.stringify({...summary,...strategyContext}).length<4000)Object.assign(summary,strategyContext);
    summary.unmetDemand=unmet.slice(0,4).map(x=>({item:x.item,qty:x.units,reason:x.reason}));
    const person=$("include-person").checked&&current.staff.get($("person").value);
    if(person)summary.selectedPharmacist={invoices:person.invoices,units:person.units,sales:person.revenue,knownGross:person.gross,missingCosts:person.missing,priorSales:previous.staff.get($("person").value)?.revenue??null,items:top(person.items).slice(0,5).map(x=>({item:x.name.slice(0,60),units:x.units,category:x.cat}))};
    $("answer").textContent = "";
    setChatState("thinking", "الوكيل يراجع أرقام الفترة…");
    try {
      const result = await ctx.api("agentAsk", {question, summary});
      if (gen !== generation || !alive()) return;
      if (!result?.answer?.trim()) throw Error("لم يصل رد. جرّب مرة أخرى.");
      setChatState("ready", "ردّ الوكيل جاهز");
      $("answer").textContent = result.answer;
    } catch (error) {
      if (gen !== generation || !alive()) return;
      setChatState("error", "تعذّر إكمال الرد");
      $("answer").textContent = err(error);
    }
  });
  $("save-cost").onclick=e=>action(e.target,async()=>{const input=$("expenses").value,gen=generation;if(input===""||Number(input)<0)throw Error("أدخل المصاريف بالدولار، أو صفراً إذا كانت صفراً فعلاً.");
    const r=await ctx.api("agentSetCosts",{day:filter.to,amount:Number(input)});if(gen===generation&&alive()){costs=r.amount;costsLoaded=true;showGoal();say("تم حفظ المصاريف");}});
  function savedPolicy(){
    const p=ctx.policy();
    $("saved-policy").textContent=p.enabled?"التفويض نشط بخصم "+p.pct+"% وحد هامش "+p.floor+"%.":"التفويض التلقائي متوقف.";
  }
  const policy=ctx.policy();$("delegate").checked=!!policy.enabled;$("delegate-fb").checked=!!policy.facebook;$("delegate-wa").checked=!!policy.whatsapp;
  if(Number.isFinite(policy.pct))$("pct").value=policy.pct;
  if(Number.isFinite(policy.floor))$("floor").value=policy.floor;
  savedPolicy();
  $("save-policy").onclick=e=>action(e.target,async()=>{
    const pct=Number($("pct").value),floor=Number($("floor").value);
    if(!($("pct").value&&$("floor").value&&pct>0&&pct<=30&&floor>=0&&floor<100))throw Error("راجع نسبة الخصم (حتى ٣٠٪) وهامش الربح.");
    await ctx.savePolicy({enabled:$("delegate").checked,facebook:$("delegate-fb").checked,whatsapp:$("delegate-wa").checked,pct,floor});
    savedPolicy();say("تم حفظ تفويض العروض");await autoOffer();
  });
  $("period").onchange=()=>{if($("period").value!=="custom"){dates();period();}};
  for(const id of ["from","until"])$(id).onchange=()=>{$("period").value="custom";};
  $("apply").onclick=period;$("ranking").onchange=drawItems;$("person").onchange=drawPerson;
  for(const id of ["pct","floor","expiry"])$(id).oninput=drawOffers;
  $("expiry").value=calendarDate(Date.now()+6*DAY);dates();period();
  team().catch(()=>{if(alive())$("notes").textContent="تعذر الاتصال بسجل تلقرام.";});
  ctx.api("agentInvestigation").then(r=>{if(alive())$("investigation").textContent=r.latest?.body||"بانتظار اكتمال أول مراجعة مجدولة.";}).catch(()=>{if(alive())$("investigation").textContent="تعذرت قراءة المراجعة التلقائية.";});
  getChannels().catch(()=>{if(alive())$("channels").textContent="تعذر التحقق من ربط القنوات.";});
  return {dispose:()=>{generation++;stop();},refresh:()=>{risk.refresh();draw();drawTeam();savedPolicy();}};
}
