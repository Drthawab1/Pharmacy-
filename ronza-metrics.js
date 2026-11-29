export const DAY = 86400000;
const shiftOffset = 6 * 3600000; // Current Khartoum 08:00 in UTC, as used for receipt numbering.
export const shiftDate = (ms = Date.now()) => new Date(ms - shiftOffset).toISOString().slice(0, 10);
export const shiftStart = day => Date.parse(day + "T06:00:00Z");
export const departments = {med:"الأدوية", cos:"الكوزمتك", del:"الدليفري", other:"غير مصنف"};
const has = n => n !== undefined && n !== null && n !== "" && Number.isFinite(Number(n));
const bucket = name => ({name, units:0, revenue:0, gross:0, missing:0, invoices:0, grossUSD:0});
function entry(map,key,name) {
  if (!map.has(key)) map.set(key,bucket(name));
  return map.get(key);
}
export function analyze(sales) {
  const result = {count:0, revenue:0, gross:0, grossUSD:0, missingCost:0, missingRate:0, credit:0, negative:0, invalid:0,
    departments:new Map(), products:new Map(), staff:new Map(), promotions:new Map()};
  for (const sale of sales) {
    const lines = Array.isArray(sale.items) ? sale.items : [];
    const valid = lines.length && lines.every(i => i && has(i.price) && +i.price >= 0 && has(i.qty) && +i.qty > 0);
    if (!valid || !has(sale.total) || +sale.total < 0) { result.invalid++; continue; }
    const total = Number(sale.total), rate = Number(sale.rate);
    const subtotal = lines.reduce((sum,i)=>sum+i.price*i.qty,0);
    if (total > subtotal + 0.01) { result.invalid++; continue; }
    const staffId = sale.cashierUid || "legacy:" + (sale.cashier || "؟");
    const person = entry(result.staff,staffId,sale.cashier || "غير مسجل");
    person.items ??= new Map();
    person.invoices++; result.count++; result.revenue += total;
    if (sale.pay === "credit") result.credit += total;
    if (!(rate > 0)) result.missingRate++;
    const touched = new Set();
    for (const i of lines) {
      const cat = Object.hasOwn(departments,i.cat) ? i.cat : "other";
      const pid = i.id || cat + "|" + i.name;
      const qty = Number(i.qty), revenue = subtotal ? qty * i.price * total / subtotal : 0;
      const known = has(i.cost) && Number(i.cost) > 0, gross = known ? revenue - qty * i.cost : 0;
      const dept = entry(result.departments,cat,departments[cat]);
      const product = entry(result.products,pid,i.productName || i.name || "صنف بدون اسم");
      const personal = entry(person.items,pid,product.name);
      for (const b of [person,dept,product,personal]) {
        b.revenue += revenue; b.gross += gross; b.units += Number(i.stockBoxes??qty);
        if (known && rate > 0) b.grossUSD += gross/rate;
        if (!known) b.missing++;
      }
      for (const b of [dept,product,personal]) touched.add(b);
      personal.cat = dept.name; product.cat = dept.name;
      if(i.offerId){
        const offer=entry(result.promotions,i.offerId,product.name);
        offer.units+=Number(i.stockBoxes??qty); offer.revenue+=revenue; offer.gross+=gross; offer.missing+=Number(!known); touched.add(offer);
      }
      result.gross += gross;
      if (rate > 0) result.grossUSD += gross/rate;
      if (!known) result.missingCost++;
      if (known && gross < -0.01) result.negative++;
    }
    for (const b of touched) b.invoices++;
  }
  return result;
}
export const top = (map, field="units") => Array.from(map.values()).sort((a,b)=>b[field]-a[field] || a.name.localeCompare(b.name));
export function offerPrice(base,cost,pct,floor) {
  if (![base,cost,pct,floor].every(Number.isFinite) || base <= 0 || cost <= 0 || pct <= 0 || pct > 30 || floor < 0 || floor >= 100) return 0;
  const price = Math.ceil(base*(1-pct/100));
  return price < base && (price-cost)*100/price + 1e-8 >= floor ? price : 0;
}
export function offers(products,stats,days,terms,day) {
  return products.flatMap(p=>{
    if (p.cat!=="cos" || !(p.qty>0) || (p.expiry && p.expiry<=day)) return [];
    const price = offerPrice(p.base,p.cost,terms.pct,terms.floor);
    if (!price) return [];
    const units = stats.products.get(p.id)?.units || 0;
    const cover = units ? p.qty*days/units : Infinity;
    if (cover < 14) return [];
    return [{...p,price,units,cover}];
  }).sort((a,b)=>b.cover-a.cover || b.qty-a.qty);
}
export function signals(a,products,days) {
  const items=[];
  if(a.invalid)items.push({kind:"data",text:"راجع "+a.invalid+" فاتورة تعذر احتسابها من بنودها."});
  if(a.missingCost)items.push({kind:"cost",text:"أكمل تكلفة "+a.missingCost+" بند مبيعات قبل اعتماد تقرير الربح."});
  if(a.negative)items.push({kind:"margin",text:"راجع "+a.negative+" بنداً بيع بأقل من تكلفته بعد توزيع الخصم."});
  const shortages=products.map(p=>({p,units:a.products.get(p.id)?.units||0})).filter(({p,units})=>units>0 && p.qty<=units/days*3)
    .sort((a,b)=>b.units-a.units);
  for(const {p,units} of shortages.slice(0,5))items.push({kind:"stock",text:"راجع إعادة طلب "+p.name+"؛ بِيع "+units+" وحدة في الفترة والمتاح الآن "+p.qty+"."});
  return items;
}
export const calendarDate = (ms=Date.now())=>new Date(ms+2*3600000).toISOString().slice(0,10);
export function liveOffer(p,base,cost,today=calendarDate()) {
  const o=p.agentOffer;
  if(p.cat!=="cos" || !o || !(p.qty>0) || !(o.price>0 && o.price<base && cost>0) || !has(o.floor) || o.floor<0 || o.floor>=100 ||
    !/^\d{4}-\d{2}-\d{2}$/.test(o.until) || o.until<today || (p.expiry && p.expiry<=today) || (o.price-cost)*100/o.price + 1e-8 < o.floor)return null;
  return o;
}

export function departmentActions(current,previous){
  return top(current.departments,"revenue").map(row=>{
    const key=Object.keys(departments).find(k=>departments[k]===row.name), prior=previous.departments.get(key);
    const delta=prior?row.revenue-prior.revenue:null;
    const compare=delta===null?"لا توجد مبيعات مسجلة للقسم في الفترة المقارنة":(delta>=0?"زيادة ":"تراجع ")+Math.abs(Math.round(delta)).toLocaleString("en-US")+" ج عن الفترة السابقة";
    let next, metric;
    if(row.missing){next="استكمل تكاليف الأصناف المبيعة قبل تعديل الأسعار";metric="عدد البنود التي ينقصها سعر التكلفة";}
    else if(row.gross<0){next="راجع أسعار البيع والخصومات للأصناف ذات الهامش السالب";metric="عدد البنود التي بيعت بخسارة";}
    else if(key==="cos"){next="اختبر عرضاً محدوداً لصنف بطيء الحركة ثم قارن مجمل ربحه قبل العرض وبعده";metric="مجمل ربح الصنف والوحدات المبيعة يومياً";}
    else if(key==="del"){next="سجّل تكلفة الرحلة الفعلية وراجع ربح الطلبات حسب منطقة التوصيل";metric="متوسط الربح بعد تكلفة التوصيل";}
    else{next="راجع توافر الأصناف الأكثر تكراراً وسجّل الطلبات التي لم تُلبَّ";metric="عدد مرات نفاد الأصناف المطلوبة";}
    return [row.name,compare,next,metric];
  });
}
