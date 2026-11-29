export const packSize = p => Number.isInteger(p?.stripsPerBox) && p.stripsPerBox > 0 ? p.stripsPerBox : 1;
export const stockLabel = p => {
  const pack=packSize(p), strips=Math.round(Number(p.qty||0)*pack);
  return Math.floor(strips/pack)+" علبة"+(strips%pack?" + "+strips%pack+" شريط":"");
};
export function stockAfter(cart,lookup){
  const remaining=new Map();
  for(const line of cart){
    const p=lookup(line.id);
    if(!p || !Number.isSafeInteger(line.qty) || line.qty<1)throw Error("راجع كمية الصنف.");
    const pack=packSize(p),unit=line.unit||"box";
    if(!["box","strip"].includes(unit)||unit==="strip"&&pack<2)throw Error("راجع وحدة البيع للصنف "+p.name);
    const available=remaining.get(line.id)??Math.round(Number(p.qty)*pack);
    const used=line.qty*(unit==="box"?pack:1);
    if(!Number.isSafeInteger(available)||!Number.isSafeInteger(used)||available<used)throw Error("الكمية تتجاوز المخزون المتاح من "+p.name);
    remaining.set(line.id,available-used);
  }
  return new Map([...remaining].map(([id,n])=>[id,n/packSize(lookup(id))]));
}
export function scopedCategory(cat,delivery){ return delivery?cat==="del":cat==="med"||cat==="cos"; }
export function gedoCandidate(p){
  const normalize=t=>String(t||"").normalize("NFKC").toLowerCase().replace(/[\s._-]/g,"");
  return p?.role==="cashier" && !p.disabled && [p.name,p.username].some(s=>normalize(s)==="gedodelivery");
}
