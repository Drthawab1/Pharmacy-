import {test} from "node:test";
import assert from "node:assert/strict";
import {DAY,shiftStart} from "../ronza-metrics.js";
import {salesTrend,revenueDrivers,campaignScenario} from "../sales-strategy.js";

test("compare a partial shift only with the same elapsed hours in the prior period",()=>{
  const date="2026-11-29", start=shiftStart(date);
  const stamp=t=>({createdAt:{toMillis:()=>t},total:100,rate:5000,items:[{name:"x",qty:1,price:100,cost:50}]});
  const rows=[start-2*DAY,start-DAY,start-DAY+6*3600000,start,start+5*3600000,start+6*3600000].map(stamp);
  const [bucket]=salesTrend(rows,date,1,start+6*3600000);
  assert.equal(bucket.current.count,2);
  assert.equal(bucket.previous.count,1);
  assert.equal(bucket.current.gross,100);
});
test("bucket long intervals, include empty shifts and leave the last partial bucket intact",()=>{
  const start=shiftStart("2026-10-01");
  const trend=salesTrend([],"2026-10-01",31,start+30.5*DAY);
  assert.equal(trend.length,11);
  assert.equal(trend.at(-1).hi,start+30.5*DAY);
  assert.equal(trend.at(-1).current.count,0);
});
test("driver attribution reconciles both ticket count and basket changes",()=>{
  const now={count:80,revenue:960},prev={count:100,revenue:1000};
  const {volume,basket}=revenueDrivers(now,prev);
  assert.equal(volume,-200);assert.equal(basket,160);
  assert.equal(volume+basket,now.revenue-prev.revenue);
  assert.equal(revenueDrivers(now,{count:0,revenue:0}),null);
});
test("campaign must recover the regular contribution plus spend using available stock",()=>{
  const inputs={base:100,cost:60,price:90,normalUnits:30,spend:300,stock:49,floor:20};
  assert.deepEqual(campaignScenario(inputs),{needed:50,feasible:false,lift:(50/30-1)*100});
  assert.equal(campaignScenario({...inputs,stock:50}).feasible,true);
  assert.equal(campaignScenario({...inputs,floor:40}),null);
  assert.equal(campaignScenario({...inputs,cost:90}),null);
  assert.equal(campaignScenario({...inputs,normalUnits:0}),null);
  assert.equal(campaignScenario({...inputs,spend:-1}),null);
  assert.equal(campaignScenario({...inputs,spend:301}).needed,51);
});
