export const packSize = p => Number.isInteger(p?.stripsPerBox) && p.stripsPerBox > 0 ? p.stripsPerBox : 1;
const pieceLabels = new Map([["strip", "شريط"], ["injection", "حقنة"], ["syrup", "شراب"], ["drops", "قطرة"], ["cream", "كريم"]]);
export const pieceTypes = [...pieceLabels.keys()];
export function pieceType(p) {
  return pieceLabels.has(p?.pieceType) ? p.pieceType : "strip";
}
export function pieceLabel(p) {
  return pieceLabels.get(pieceType(p));
}
export function sellsPieces(p) {
  return packSize(p) > 1 || pieceType(p) !== "strip";
}
export const stockLabel = p => {
  const pack=packSize(p), strips=Math.round(Number(p.qty||0)*pack);
  if (pack === 1 && pieceType(p) !== "strip") return strips+" "+pieceLabel(p);
  return Math.floor(strips/pack)+" علبة"+(strips%pack?" + "+strips%pack+" "+pieceLabel(p):"");
};
export function stockAfter(cart,lookup){
  const remaining=new Map();
  for(const line of cart){
    const p=lookup(line.id);
    if(!p || !Number.isSafeInteger(line.qty) || line.qty<1)throw Error("راجع كمية الصنف.");
    const pack=packSize(p),unit=line.unit||"box";
    if(!["box","strip"].includes(unit)||unit==="strip"&&!sellsPieces(p))throw Error("راجع وحدة البيع للصنف "+p.name);
    const available=remaining.get(line.id)??Math.round(Number(p.qty)*pack);
    const used=line.qty*(unit==="box"?pack:1);
    if(!Number.isSafeInteger(available)||!Number.isSafeInteger(used)||available<used)throw Error("الكمية تتجاوز المخزون المتاح من "+p.name);
    remaining.set(line.id,available-used);
  }
  return new Map([...remaining].map(([id,n])=>[id,n/packSize(lookup(id))]));
}
const deliveryName = /delivery|ديليفري|دليفري|ديلفري|دليفيري|ديليفيري/i;
export function accountTill(profile, legacyUid) {
  if (!profile || profile.disabled) return null;
  if (profile.role === "admin") return "manager";
  if (profile.role !== "cashier") return null;
  return (legacyUid && profile.uid === legacyUid) ||
    [profile.name, profile.username].some(name => typeof name === "string" && deliveryName.test(name))
    ? "delivery" : "pharmacy";
}
export function scopedCategory(cat, till) {
  if (cat === "del") return till === "delivery" || till === "manager";
  return (cat === "med" || cat === "cos") && (till === "pharmacy" || till === "manager");
}
export function saleTill(items) {
  if (!items.some(item => item.cat === "del")) return "pharmacy";
  return items.every(item => item.cat === "del") ? "delivery" : "mixed";
}
export function deliveryShare(sale) {
  if (sale.till === "delivery") return sale;
  const items = sale.items || [], delivered = items.filter(item => item.cat === "del");
  if (!delivered.length) return null;
  if (delivered.length === items.length) return sale;
  const amount = lines => lines.reduce((sum, i) => sum + i.price * i.qty, 0);
  const gross = amount(items), share = gross > 0 ? amount(delivered) / gross : 0;
  const total = Math.round(sale.total * share * 100) / 100;
  const cost = delivered.reduce((sum, i) => sum + i.cost * i.qty, 0);
  return {total, profit: total - cost};
}

export function availableUnits(product, cart, unit, exclude) {
  const pack = packSize(product);
  let strips = Math.round(Number(product.qty) * pack);
  for (const line of cart) {
    if (line !== exclude && line.id === product.id)
      strips -= line.qty * (line.unit === "strip" ? 1 : pack);
  }
  return Number.isSafeInteger(strips) ? Math.max(0, Math.floor(strips / (unit === "strip" ? 1 : pack))) : 0;
}
