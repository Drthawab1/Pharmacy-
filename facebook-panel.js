const image=src=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=()=>no(Error("تعذرت قراءة الصورة"));i.src=src;});
function canvas(w,h){
  const c=document.createElement("canvas");c.width=w;c.height=h;return c;
}
function fit(g,img,x,y,w,h,cover=false){
  const scale=(cover?Math.max:Math.min)(w/img.width,h/img.height),a=img.width*scale,b=img.height*scale;
  g.save();g.beginPath();g.rect(x,y,w,h);g.clip();g.drawImage(img,x+(w-a)/2,y+(h-b)/2,a,b);g.restore();
}
const font=(g,size,bold=false)=>g.font=(bold?"bold ":"")+size+"px Arial, sans-serif";
function exportJpeg(c){for(const q of [.86,.72,.53,.35]){const data=c.toDataURL("image/jpeg",q).split(",")[1];if(data.length<690000)return data;}throw Error("اختر صورة أبسط أو أصغر.");}
export function mountFacebook(root,ctx){
  const $=id=>root.querySelector("#fb-"+id);
  root.innerHTML='<h3>صفحة فيسبوك وعروض الكوزمتك</h3><p id="fb-state" role="status"></p><div class="row"><button class="btn sec" id="fb-connect">ربط صفحة فيسبوك</button><button class="btn sec" id="fb-refresh">تحديث الصفحات</button></div><div id="fb-options"></div><label>أرقام الصيدلية المنشورة للعملاء، افصل بينها بفاصلة<input id="fb-phones" dir="ltr" inputmode="tel"></label><label><input id="fb-replies" type="checkbox"> الرد تلقائياً على رسائل عملاء الصفحة</label><button class="btn sec" id="fb-save">حفظ بيانات الصفحة</button><h4>استوديو صور العروض</h4><label>صنف كوزمتك<select id="fb-product"></select></label><label>صورة المنتج الأصلية<input id="fb-file" type="file" accept="image/*"></label><div class="row"><button class="btn sec" id="fb-bg">توليد خلفية للمنتج</button><button class="btn sec" id="fb-photo">حفظ صورة الصنف</button><button class="btn sec" id="fb-preview">معاينة بانر العرض</button></div><img id="fb-art" hidden alt="معاينة صورة العرض" style="width:min(100%,420px);border-radius:12px;margin:12px auto"><p id="fb-msg" role="status"></p>';
  let state=null,background=null,photo=null,revision=0,touched=false;
  function bind(id,handler){const b=$(id);b.onclick=async()=>{b.disabled=true;try{await handler();}catch(e){$("msg").textContent=e.message;}finally{b.disabled=false;}};}
  function products(){
    const p=$("product"),id=p.value,rows=ctx.products().filter(x=>x.cat==="cos");
    if([...p.options].map(o=>o.value+o.text).join("|")===rows.map(x=>x.id+x.name).join("|"))return;
    p.replaceChildren(...rows.map(x=>new Option(x.name,x.id)));
    if(rows.some(x=>x.id===id))p.value=id;else reset();
  }
  function reset(){photo=null;background=null;revision++;$("file").value="";$("art").hidden=true;}
  $("product").onchange=reset;
  $("file").onchange=async()=>{
    const f=$("file").files[0],version=++revision;photo=null;if(!f)return;
    if(f.size>12e6){$("msg").textContent="اختر صورة أصغر من ١٢ ميغابايت.";return;}
    const url=URL.createObjectURL(f);
    try{const img=await image(url);if(version===revision){photo=img;showStudio();}}catch(e){$("msg").textContent=e.message;}finally{URL.revokeObjectURL(url);}
  };
  function studio(){
    if(!photo)throw Error("اختر صورة المنتج أولاً.");
    const c=canvas(800,530),g=c.getContext("2d");g.fillStyle="#edf6ee";g.fillRect(0,0,c.width,c.height);
    if(background)fit(g,background,0,0,800,530,true);
    fit(g,photo,44,25,712,480);return exportJpeg(c);
  }
  function show(jpeg){$("art").src="data:image/jpeg;base64,"+jpeg;$("art").hidden=false;}
  function showStudio(){if(photo)show(studio());}
  async function refresh(){
    const r=await ctx.api("agentFacebookStatus");state=r;
    $("state").textContent=r.page?"الصفحة المرتبطة · "+r.page:r.setup?"جاهز لتفويض صفحة رونزا من فيسبوك.":"بانتظار إعداد تطبيق Meta لدى مدير الخدمة.";
    if(!touched){$("phones").value=r.phones;$("replies").checked=r.replies;}
    const box=$("options");box.replaceChildren();
    for(const p of r.options){const b=document.createElement("button");b.className="btn sec";b.textContent="اختيار "+p.name;b.onclick=async()=>{b.disabled=true;try{await ctx.api("agentFacebookSelect",{page:p.page_id});await refresh();}catch(e){$("msg").textContent=e.message;}finally{b.disabled=false;}};box.append(b);}
  }
  $("phones").oninput=$("replies").onchange=()=>touched=true;
  bind("connect",async()=>{
    if(!state?.setup)throw Error("يحتاج الربط إلى إعداد Meta App ID وApp Secret وتسجيل رابط العودة في تطبيق Meta.");
    const {url}=await ctx.api("agentFacebookConnect");const link=document.createElement("a");link.href=url;link.target="_blank";link.rel="noopener";link.textContent="فتح فيسبوك وتفويض صفحة الصيدلية";$("options").replaceChildren(link);
  });
  bind("refresh",refresh);
  bind("save",async()=>{await ctx.api("agentFacebookSettings",{phones:$("phones").value,replies:$("replies").checked});touched=false;await refresh();$("msg").textContent="حُفظت إعدادات الصفحة.";});
  bind("bg",async()=>{if(!photo)throw Error("اختر صورة المنتج أولاً.");const v=revision,r=await ctx.api("agentFacebookBackdrop"),img=await image(r.image);if(v===revision){background=img;showStudio();}});
  bind("photo",async()=>{const product=$("product").value;if(!product)throw Error("اختر صنف كوزمتك.");await ctx.api("agentFacebookSavePhoto",{product,jpeg:studio()});$("msg").textContent="حُفظت صورة المنتج لحملاته القادمة.";});
  async function banner(p,o){
    const r=await ctx.api("agentFacebookStatus");if(!r.phones)throw Error("احفظ أرقام تواصل الصيدلية أولاً.");
    const {jpeg}=await ctx.api("agentFacebookPhoto",{product:p.id});if(!jpeg)throw Error("احفظ صورة هذا المنتج أولاً.");
    const src=await image("data:image/jpeg;base64,"+jpeg);
    const c=canvas(900,900),g=c.getContext("2d");g.fillStyle="#fcfaf3";g.fillRect(0,0,900,900);
    fit(g,src,0,0,900,505,true);g.textAlign="right";g.direction="rtl";
    g.fillStyle="#007260";font(g,32,true);g.fillText("صيدلية رونزا  •  عرض الكوزمتك",847,564,785);
    g.fillStyle="#133f39";font(g,56,true);g.fillText(p.name,847,643,796);
    font(g,51,true);g.fillText(Number(o.price).toLocaleString("ar-EG")+" جنيه",847,723,800);
    font(g,27);g.fillText("حتى "+o.until+" أو نفاد الكمية",847,776,800);
    g.fillStyle="#114d46";g.fillRect(0,807,900,93);g.fillStyle="white";font(g,31,true);g.fillText("للتواصل   "+r.phones,847,867,795);
    return {jpeg:exportJpeg(c),phones:r.phones};
  }
  bind("preview",async()=>{const p=ctx.products().find(p=>p.id===$("product").value);if(!p?.agentOffer)throw Error("اختر صنفاً عليه عرض نشط لمعاينة البانر.");show((await banner(p,p.agentOffer)).jpeg);});
  products();refresh().catch(e=>{$("state").textContent=e.message;});
  return {products,banner};
}
