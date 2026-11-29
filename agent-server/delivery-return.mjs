const identifier=value=>typeof value==="string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const fail=status=>{throw Object.assign(new Error("Delivery invoice"),{status});};
const number=v=>v?.integerValue!==undefined?Number(v.integerValue):v?.doubleValue;

export function quantities(items) {
  if (!Array.isArray(items) || !items.length || !items.some(i=>i.mapValue?.fields?.cat?.stringValue==="del")) fail(422);
  const lines=new Map();
  for (const entry of items) {
    const i=entry.mapValue?.fields || {}, id=i.id?.stringValue, qty=number(i.qty);
    const pack=number(i.stripsPerBox)??1, unit=i.unit?.stringValue??"box";
    if (!identifier(id)||!Number.isSafeInteger(qty)||qty<=0||!Number.isSafeInteger(pack)||pack<1||!["strip","box"].includes(unit)) fail(422);
    const amount=unit==="strip"?qty/pack:qty;
    const recorded=number(i.stockBoxes)??amount;
    if (!Number.isFinite(recorded)||Math.abs(recorded-amount)>0.000001) fail(422);
    const cat=i.cat?.stringValue;
    if (!["med","cos","del"].includes(cat)) fail(422);
    const prior=lines.get(id);
    if (prior && prior.cat!==cat) fail(422);
    lines.set(id,{cat,amount:amount+(prior?.amount??0)});
  }
  return lines;
}

// All reads and writes belong to the same Firestore transaction, including the manager's role.
export async function cancelDeliverySale(documents,token,uid,saleId,send=fetch) {
  if (!identifier(saleId)||!identifier(uid)) fail(400);
  const root=documents.slice(documents.indexOf("/v1/")+4);
  const saleName=root+"/sales/"+saleId, userName=root+"/users/"+uid;
  const rpc=async(method,body)=>{
    const r=await send(documents+":"+method,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)});
    if(!r.ok) fail(r.status===409?409:503);
    return r.json();
  };
  for(let attempt=0;attempt<3;attempt++) {
    const {transaction}=await rpc("beginTransaction",{});
    let committed=false;
    try {
      const rows=await rpc("batchGet",{documents:[userName,saleName],transaction});
      const byName=new Map(rows.filter(r=>r.found).map(r=>[r.found.name,r.found]));
      const user=byName.get(userName)?.fields;
      if(user?.role?.stringValue!=="admin" || user.disabled?.booleanValue===true) fail(403);
      const sale=byName.get(saleName);
      if(!sale) return {deleted:true,alreadyDeleted:true};
      const lines=quantities(sale.fields.items?.arrayValue?.values);
      const products=[...lines.keys()].map(id=>root+"/products/"+id);
      const docs=await rpc("batchGet",{documents:products,transaction});
      const writes=docs.map(({found})=>{
        const line=found && lines.get(found.name.split("/").at(-1));
        if(!line||found.fields?.cat?.stringValue!==line.cat||!Number.isFinite(number(found.fields.qty))) fail(422);
        return {transform:{document:found.name,fieldTransforms:[{fieldPath:"qty",increment:{doubleValue:line.amount}}]},currentDocument:{updateTime:found.updateTime}};
      });
      if(writes.length!==products.length) fail(422);
      if(sale.fields.pay?.stringValue==="credit") {
        if(!sale.fields.no)fail(422);
        const rows=await rpc("runQuery",{transaction,structuredQuery:{from:[{collectionId:"debts"}],where:{fieldFilter:{
          field:{fieldPath:"saleNo"},op:"EQUAL",value:sale.fields.no}},limit:2}});
        const debts=rows.filter(row=>row.document).map(row=>row.document);
        if(debts.length!==1 || debts[0].fields?.paid?.booleanValue!==false)fail(422);
        writes.push({delete:debts[0].name,currentDocument:{updateTime:debts[0].updateTime}});
      }
      writes.push({delete:saleName,currentDocument:{updateTime:sale.updateTime}});
      await rpc("commit",{transaction,writes});committed=true;
      return {deleted:true};
    } catch(error) {
      if(error.status!==409 || attempt===2) throw error;
    } finally {
      if(!committed) await rpc("rollback",{transaction}).catch(()=>{});
    }
  }
}
