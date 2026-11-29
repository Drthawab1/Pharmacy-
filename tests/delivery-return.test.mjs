import test from "node:test";
import assert from "node:assert/strict";
import {cancelDeliverySale} from "../agent-server/delivery-return.mjs";

const root="projects/demo/databases/(default)/documents";
const documents="https://firestore.googleapis.com/v1/"+root;
const product=root+"/products/menogon";
const sale=root+"/sales/s4";
const saleLine=(qty,unit="box",pack=1)=>({mapValue:{fields:{id:{stringValue:"menogon"},cat:{stringValue:"del"},qty:{integerValue:String(qty)},unit:{stringValue:unit},stripsPerBox:{integerValue:String(pack)}}}});
function store({role="admin",category="del",lines=[saleLine(4)],conflict=false}={}) {
  let sold=true,stock=10,commits=0;
  return {state:()=>({sold,stock,commits}),async send(url,init) {
    const method=url.split(":").at(-1),req=JSON.parse(init.body);
    if(method==="beginTransaction")return Response.json({transaction:"tx"});
    assert.equal(req.transaction,"tx");
    if(method==="rollback")return Response.json({});
    if(method==="batchGet") return Response.json(req.documents.map(name=>{
      const fields=name.endsWith("/users/owner")?{role:{stringValue:role}}:name===sale?{items:{arrayValue:{values:lines}},pay:{stringValue:"transfer"}}:{cat:{stringValue:category},qty:{doubleValue:stock}};
      return name===sale&&!sold?{missing:name}:{found:{name,fields,updateTime:"time"}};
    }).reverse());
    assert.equal(method,"commit");
    if(conflict){conflict=false;return new Response(null,{status:409});}
    assert.equal(req.writes.length,2);
    assert.equal(req.writes[0].transform.document,product);
    assert.equal(req.writes[1].delete,sale);
    for (const w of req.writes)assert.deepEqual(w.currentDocument,{updateTime:"time"});
    stock+=req.writes[0].transform.fieldTransforms[0].increment.doubleValue;
    sold=false;commits++;
    return Response.json({});
  }};
}
test("manager returns the four delivery boxes once, including after a retry",async()=>{
  const db=store({conflict:true});
  await cancelDeliverySale(documents,"t","owner","s4",db.send);
  await cancelDeliverySale(documents,"t","owner","s4",db.send);
  assert.deepEqual(db.state(),{sold:false,stock:14,commits:1});
});
test("multiple lines for one product restore boxes and strips with their recorded conversion",async()=>{
  const db=store({lines:[saleLine(2),saleLine(3,"strip",5)]});
  await cancelDeliverySale(documents,"t","owner","s4",db.send);
  assert.equal(db.state().stock,12.6);
});
test("a cashier or mismatched catalogue cannot restore a delivery invoice",async()=>{
  for(const options of [{role:"cashier"},{category:"med"}]){
    const db=store(options);
    await assert.rejects(cancelDeliverySale(documents,"t","owner","s4",db.send));
    assert.deepEqual(db.state(),{sold:true,stock:10,commits:0});
  }
});
