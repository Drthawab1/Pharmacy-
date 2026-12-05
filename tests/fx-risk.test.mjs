import {test} from "node:test";
import assert from "node:assert/strict";
import {activePrice,entryRecord,exposure,quoteCart,saleFloor} from "../fx-risk.js";
import {managerInstructions} from "../agent-server/fx-brief.mjs";
const day="2026-11-29";
const product={id:"a",cat:"cos",name:"كريم",qty:20,firstEntry:entryRecord(10000,15000,5000,day),
  costUSD:2,priceUSD:3,agentOffer:{price:13500,floor:10,until:"2026-12-02",id:"offer"}};
const cfg={rate:5000,round:1,fxBufferPct:0};
test("Preserve initial amount and conversion even when the FX rate moves in either direction",()=>{
  assert.equal(product.firstEntry.priceUSD,3);assert.equal(product.firstEntry.costUSD,2);
  assert.equal(exposure(product,{...cfg,rate:3000}).floor,10000);
  assert.equal(exposure(product,{...cfg,rate:6000}).floor,12000);
  assert.equal(exposure(product,{...cfg,rate:6000,fxBufferPct:10}).floor,13200);
  assert.equal(exposure({...product,purchaseBasis:entryRecord(18000,null,6000,day)},cfg).floor,18000);
  assert.equal(product.firstEntry.rate,5000);
});
test("Old products distinguish unknown original entry from a confirmed current cost",()=>{
  assert.match(exposure({costUSD:1},cfg).reason,/بالجنيه/);
  assert.match(exposure({costSDG:1200},cfg).reason,/بالدولار/);
  assert.equal(exposure({costUSD:1,costSDG:1200},cfg).floor,5000);
  assert.equal(exposure(product,{rate:0}).floor,null);
});
test("A fixed promotion suspends after FX rises and respects an additional invoice discount",()=>{
  assert.equal(activePrice(product,cfg,day).price,13500);
  assert.equal(activePrice(product,{...cfg,rate:6500},day).offer,null);
  const q=quoteCart([{id:"a",qty:2}],()=>product,cfg,0,day);
  assert.equal(q.lines[0].minimum,11111.12);
  assert.ok(quoteCart([{id:"a",qty:2}],()=>product,cfg,q.maxDiscount+0.01,day).reason);
  assert.equal(quoteCart([{id:"a",qty:2}],()=>product,cfg,q.maxDiscount,day).reason,"");
});
test("A high-margin item cannot subsidize a below-floor line. Reject zero, missing, negative and invalid inputs.",()=>{
  const data={tight:{id:"t",name:"A",costUSD:1,costSDG:5000,priceUSD:1.02},wide:{name:"B",costUSD:1,costSDG:5000,priceUSD:10}};
  const cart=[{id:"tight",qty:1},{id:"wide",qty:1}],lookup=id=>data[id];
  const q=quoteCart(cart,lookup,cfg,4000,day);
  assert.ok(q.reason);assert.ok(q.total>10000);assert.ok(q.maxDiscount<4000);
  assert.ok(quoteCart([{id:"missing",qty:1}],lookup,cfg,0,day).reason);
  assert.ok(quoteCart([{id:"tight",qty:0}],lookup,cfg,0,day).reason);
  assert.ok(quoteCart(cart,lookup,cfg,NaN,day).reason);
  assert.ok(quoteCart(cart,lookup,cfg,-1,day).reason);
  assert.equal(saleFloor(exposure(product,cfg),100),null);
});
test("Manager's offer question reflects the same product and FX checks as checkout",()=>{
  assert.match(managerInstructions({...product,agentOffer:null},cfg,10,10,day),/هل نعتمد عرض كريم/);
  assert.doesNotMatch(managerInstructions({...product,firstEntry:null},cfg,10,10,day),/هل نعتمد/);
});

test("Antiver holds the entered SDG price and later FX gains across rate declines",async()=>{
  const {rateUpdate,baseAt,purchaseCost}=await import("../fx-risk.js");
  const firstEntry=entryRecord(2100,2800,12500,day);
  const p={firstEntry,priceUSD:firstEntry.priceUSD,costUSD:firstEntry.costUSD};
  let s={rate:12500,round:1};
  for(const [rate,expected] of [[12250,2800],[13000,2912],[12000,2912],[12500,2912]]){
    s={...s,...rateUpdate(s,rate)};
    assert.equal(baseAt(p,s),expected);
    assert.equal(purchaseCost(p,s),2100);
  }
  const newer={priceUSD:2800/s.rate,priceAnchorSDG:2800,priceRateEpoch:s.priceRateSeq};
  assert.equal(baseAt(newer,s),2800);
  s={...s,...rateUpdate(s,12750)};
  assert.equal(baseAt(newer,s),2856);
  assert.equal(baseAt(p,s),2912);
  assert.equal(baseAt({priceUSD:2802/12500,firstEntry:{priceSDG:2802}}, {rate:12500,round:50}),2802);
});
