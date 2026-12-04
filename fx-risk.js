import {packSize, sellsPieces, pieceType} from "./till-units.js";
// All money amounts are per selling unit. Rates are SDG for one USD.
const positive = value => Number.isFinite(Number(value)) && Number(value) > 0;
const centsUp = amount => Math.ceil((amount - Number.EPSILON * Math.max(1,amount) * 4) * 100) / 100;
export const formatFX = (value, digits=2) => Number.isFinite(value)
  ? value.toLocaleString("en-US",{maximumFractionDigits:digits}) : "غير موثّق";

export function entryRecord(costSDG,priceSDG,rate,day){
  if (![costSDG,rate].every(positive) || priceSDG!==null && !positive(priceSDG))throw Error("أدخل التكلفة وسعر الصرف الموثقين.");
  return {costSDG,priceSDG,rate,costUSD:costSDG/rate,priceUSD:priceSDG===null?null:priceSDG/rate,day};
}
export function baseAt(p,settings){
  const rate=Number(settings.rate), round=Number(settings.round)||1;
  return positive(p.priceUSD)&&positive(rate)?Math.round(Number(p.priceUSD)*rate/round)*round:Number(p.priceSDG)||0;
}
export function exposure(p,settings){
  const first=p.firstEntry, basis=p.purchaseBasis;
  const usd=Math.max(Number(p.costUSD)||0,Number(basis?.costUSD)||0,Number(first?.costUSD)||0);
  const paid=Math.max(Number(p.costSDG)||0,Number(basis?.costSDG)||0,Number(first?.costSDG)||0);
  const rate=Number(settings.rate),buffer=Number(settings.fxBufferPct??0);
  const reason=!positive(rate)?"سعر الدولار غير متوفر":!positive(usd)?"تكلفة الوحدة بالدولار غير موثّقة":!positive(paid)?"تكلفة الشراء بالجنيه غير موثّقة":
    !Number.isFinite(buffer)||buffer<0||buffer>100?"راجع احتياط الصرف":"";
  const replacement=positive(rate)&&positive(usd)?usd*rate:null;
  const floor=reason?null:centsUp(Math.max(paid,replacement*(1+buffer/100)));
  return {usd,paid,rate,buffer,replacement,floor,reason};
}
export function saleFloor(fx,margin=0){
  if(fx.floor===null || !Number.isFinite(margin) || margin<0 || margin>=100)return null;
  return centsUp(fx.floor/(1-margin/100));
}
export function activePrice(p,settings,day){
  const base=baseAt(p,settings),fx=exposure(p,settings),o=p.agentOffer;
  const minimum=o?saleFloor(fx,Number(o.floor)):null;
  const active=p.cat==="cos" && o && p.qty>0 && minimum!==null && positive(o.price) && o.price<base && o.price>=minimum &&
    /^\d{4}-\d{2}-\d{2}$/.test(o.until) && o.until>=day && (!p.expiry||p.expiry>day);
  return {base,fx,price:active?Number(o.price):base,minimum:active?minimum:fx.floor,offer:active?o:null};
}
export function quoteCart(cart,lookup,settings,discount,day){
  const lines=[];let subtotal=0,limitFraction=1,reason="";
  for(const c of cart){
    const p=lookup(c.id);
    if(!p||!Number.isSafeInteger(c.qty)||c.qty<1){reason="راجع الصنف وكميته في السلة.";break;}
    const q=activePrice(p,settings,day), pack=packSize(p),unit=c.unit||"box", divisor=unit==="strip"?pack:1;
    if(!["box","strip"].includes(unit)||unit==="strip"&&!sellsPieces(p)){reason="وحدة البيع غير متاحة للصنف "+p.name;break;}
    if(divisor>1){
      q.price=centsUp(q.price/divisor);q.minimum=q.minimum===null?null:centsUp(q.minimum/divisor);
      q.base=centsUp(q.base/divisor);q.fx={...q.fx,floor:q.fx.floor===null?null:centsUp(q.fx.floor/divisor)};
    }
    if(q.fx.reason){reason=p.name+" — "+q.fx.reason+". راجع المدير لتوثيق التكلفة أو الصرف.";break;}
    if(!positive(q.price)||q.price<q.minimum){
      reason=p.name+" — سعر البيع "+formatFX(q.price)+" ج أقل من الحد "+formatFX(q.minimum)+" ج.";break;
    }
    limitFraction=Math.min(limitFraction,Math.max(0,1-q.minimum/q.price));
    subtotal+=q.price*c.qty;lines.push({...q,unit,pieceType:pieceType(p),pack,stockBoxes:c.qty/divisor,id:c.id,qty:c.qty,name:p.name,cat:p.cat||"med"});
  }
  const maxDiscount=Math.min(subtotal,Math.floor(subtotal*limitFraction*100+1e-7)/100);
  if(!reason && (!Number.isFinite(discount)||discount<0||discount>maxDiscount)){
    const weakest=lines.reduce((a,b)=>!a||b.minimum/b.price>a.minimum/a.price?b:a,null);
    reason="أقصى خصم للفاتورة "+formatFX(maxDiscount)+" ج"+(weakest?" لحماية سعر "+weakest.name:"")+".";
  }
  return {lines,subtotal,discount,total:subtotal-discount,maxDiscount,reason};
}
