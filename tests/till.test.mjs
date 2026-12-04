import test from "node:test";
import assert from "node:assert/strict";
import {stockAfter, scopedCategory,accountTill,deliveryShare,saleTill,stockLabel} from "../till-units.js";
import {quoteCart} from "../fx-risk.js";
import {analyze} from "../ronza-metrics.js";
import {customerReply} from "../agent-server/facebook.mjs";
const p={id:"x",name:"test",qty:2,stripsPerBox:3,cat:"med",costSDG:200,costUSD:2,priceUSD:3};
test("mixed units, exact final strip and insufficient stock",()=>{
  const order=[{id:"x",qty:1,unit:"box"},{id:"x",qty:2,unit:"strip"}];
  const left=stockAfter(order,()=>p).get("x");
  assert.equal(left,1/3);assert.equal(stockLabel({...p,qty:left}),"0 علبة + 1 شريط");
  assert.equal(stockAfter([{id:"x",qty:1,unit:"strip"}],()=>({...p,qty:left})).get("x"),0);
  assert.throws(()=>stockAfter([...order,{id:"x",qty:2,unit:"strip"}],()=>p),/المخزون/);
  assert.throws(()=>stockAfter([{id:"x",qty:1,unit:"strip"}],()=>({...p,stripsPerBox:undefined})),/وحدة/);
  const quote=quoteCart(order,()=>p,{rate:100,round:1},0,"2026-11-29");assert.equal(quote.total,500);
  assert.equal(quote.lines[1].minimum,66.67);assert.equal(quote.lines[1].stockBoxes,2/3);
  assert.ok(quoteCart(order,()=>p,{rate:100,round:1},200,"2026-11-29").reason);
  const metrics=analyze([{items:quote.lines.map(l=>({...l,cost:0})),total:500,rate:100}]);
  assert.equal(metrics.products.get("x").units,1+2/3);
});
test("one manager checkout, delivery-named accounts and ordinary pharmacy accounts",()=>{
  const scope = (name,role="cashier") => accountTill({name,role,uid:"new"}, "legacy");
  for (const name of ["Gedo (Delivery)", "east_DELIVERY", "جدو دليفري", "ديليفري بحري"])
    assert.equal(scope(name), "delivery");
  assert.equal(accountTill({role:"cashier",username:"nightdelivery"},null),"delivery");
  assert.equal(accountTill({role:"cashier",uid:"legacy"},"legacy"),"delivery");
  assert.equal(scope("Delivery manager","admin"), "manager");
  assert.equal(scope("صيدلي"), "pharmacy");
  assert.equal(accountTill({role:"admin",disabled:true},null), null);
  for (const cat of ["del","med","cos"]) {
    assert.ok(scopedCategory(cat,"manager"));
    assert.notEqual(scopedCategory(cat,"pharmacy"),scopedCategory(cat,"delivery"));
  }
  assert.match(customerReply("هل يصلح للحامل؟","+249000000000"),/الصيدلي/);
});
test("manager baskets retain the original channel and mixed invoices report only delivery proceeds",()=>{
  const d={cat:"del",qty:2,price:200,cost:100}, m={cat:"med",qty:1,price:100,cost:50};
  assert.equal(saleTill([d]),"delivery");
  assert.equal(saleTill([m]),"pharmacy");
  assert.equal(saleTill([d,m]),"mixed");
  assert.deepEqual(deliveryShare({items:[d,m],total:450}),{total:360,profit:160});
});
test("individual product units use their configured pack count, including single containers",()=>{
  for (const [pieceType,label,pack] of [["injection","حقنة",5],["syrup","شراب",1],["drops","قطرة",1],["cream","كريم",4]]) {
    const product={...p,pieceType,stripsPerBox:pack};
    const line={id:p.id,qty:1,unit:"strip"};
    const quote=quoteCart([line],()=>product,{rate:100,round:1},0,"2026-12-04");
    assert.equal(quote.reason,"");
    assert.equal(quote.total,300/pack);
    assert.equal(quote.lines[0].pieceType,pieceType);
    const qty=stockAfter([line],()=>product).get(p.id);
    assert.equal(qty,2-1/pack);
    assert.ok(stockLabel({...product,qty}).endsWith(label));
    assert.throws(()=>stockAfter([{...line,qty:2*pack+1}],()=>product),/المخزون/);
  }
});
