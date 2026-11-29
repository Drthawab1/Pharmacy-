import test from "node:test";
import assert from "node:assert/strict";
import {stockAfter, scopedCategory,gedoCandidate,stockLabel} from "../till-units.js";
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
test("single identity candidates, disjoint categories and medical handoff",()=>{
  assert.ok(gedoCandidate({name:"Gedo delivery",role:"cashier"}));
  assert.equal(gedoCandidate({username:"gedodeliveryx",role:"cashier"}),false);
  for(const cat of ["del","med","cos"])assert.notEqual(scopedCategory(cat,true),scopedCategory(cat,false));
  assert.match(customerReply("هل يصلح للحامل؟","+249000000000"),/الصيدلي/);
});
