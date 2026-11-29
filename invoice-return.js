// Each product is read before any writes. Firestore retries the entire return
// if another till sells that product, or if two devices cancel the same sale.
export async function reverseSale(tx, saleRef, productRef, findDebt) {
  const snapshot = await tx.get(saleRef);
  if (!snapshot.exists()) return;
  const sale = snapshot.data();
  if (!Array.isArray(sale.items) || !sale.items.length) {
    throw Error("الفاتورة لا تحتوي على أصناف يمكن إرجاعها.");
  }

  const returns = new Map();
  for (const item of sale.items) {
    const pack = item.stripsPerBox ?? 1, unit = item.unit ?? "box";
    if (typeof item.id !== "string" || !item.id || item.id.includes("/") ||
        !Number.isSafeInteger(item.qty) || item.qty < 1 || !Number.isSafeInteger(pack) || pack < 1 ||
        !["box", "strip"].includes(unit)) {
      throw Error("بيانات أحد أصناف الفاتورة ناقصة. راجع الصنف قبل الإلغاء.");
    }
    const boxes = unit === "strip" ? item.qty / pack : item.qty;
    if (item.stockBoxes != null && (!Number.isFinite(item.stockBoxes) || Math.abs(boxes - item.stockBoxes) > 0.000001)) {
      throw Error("كمية أحد الأصناف لا تطابق وحدة البيع المسجلة.");
    }
    returns.set(item.id, (returns.get(item.id) ?? 0) + boxes);
  }

  let debtRef;
  if (sale.pay === "credit") {
    debtRef = await findDebt(sale);
    const debt = (await tx.get(debtRef)).data();
    if (!debt || debt.saleNo !== sale.no || (debt.saleId && debt.saleId !== snapshot.id)) {
      throw Error("تعذّر مطابقة سجل الدين مع الفاتورة.");
    }
    if (debt.paid !== false) throw Error("راجع تسوية الدين المسدّد قبل إلغاء الفاتورة.");
  }
  const changes = await Promise.all([...returns].map(async ([id, boxes]) => {
    const ref = productRef(id), product = (await tx.get(ref)).data();
    if (!product || !Number.isFinite(product.qty)) {
      throw Error("تعذّر إرجاع صنف إلى مخزونه الأصلي. راجع سجل الصنف.");
    }
    return {ref, qty: product.qty + boxes};
  }));
  for (const {ref, qty} of changes) tx.update(ref, {qty});
  if (debtRef) tx.delete(debtRef);
  tx.delete(saleRef);
}
