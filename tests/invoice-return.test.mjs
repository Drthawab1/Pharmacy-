import test from "node:test";
import assert from "node:assert/strict";
import {reverseSale} from "../invoice-return.js";

function fixture(lines) {
  const records = new Map([["sale", {pay:"transfer",items:lines}], ["menogon", {qty:10,cat:"del"}]]);
  let writing = false;
  const tx = {
    async get(id) { assert.equal(writing,false); return {id,exists:()=>records.has(id),data:()=>records.get(id)}; },
    update(id,data) { writing=true; records.set(id,{...records.get(id),...data}); },
    delete(id) { writing=true; records.delete(id); }
  };
  return {records,cancel:()=>{writing=false;return reverseSale(tx,"sale",id=>id,async () => "debt");}};
}
const item={id:"menogon",qty:4,unit:"box",cat:"del"};
test("manager cancels four boxes paid by transfer once",async()=>{
  const db=fixture([item]);
  await db.cancel();await db.cancel();
  assert.equal(db.records.has("sale"),false);
  assert.equal(db.records.get("menogon").qty,14);
});
test("read every original product before changing stock or deleting the receipt",async()=>{
  const db=fixture([item,{...item,id:"missing"}]);
  await assert.rejects(db.cancel(),/مخزونه/);
  assert.ok(db.records.has("sale"));
  assert.equal(db.records.get("menogon").qty,10);
});
test("restore repeated lines and loose strips using the original pack size",async()=>{
  const db=fixture([item,{...item,qty:2,stripsPerBox:4,unit:"strip",stockBoxes:0.5}]);
  await db.cancel();
  assert.equal(db.records.get("menogon").qty,14.5);
});

test("a credit return validates the outstanding debt before restoring stock",async()=>{
  const db=fixture([item]), sale=db.records.get("sale");
  Object.assign(sale,{no:"test-credit",pay:"credit"});
  db.records.set("debt",{saleNo:sale.no,saleId:"sale",paid:true});
  await assert.rejects(db.cancel(),/المسدّد/);
  assert.equal(db.records.get("menogon").qty,10);
  db.records.get("debt").paid=false;
  await db.cancel();
  assert.equal(db.records.has("debt"),false);
  assert.equal(db.records.get("menogon").qty,14);
});
