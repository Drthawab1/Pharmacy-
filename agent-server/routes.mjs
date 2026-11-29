import {management,telegram} from "./management.mjs";
import {campaign} from "./campaigns.mjs";
import {calendarDate} from "../ronza-metrics.js";
import {activePrice} from "../fx-risk.js";
import {recordBrief} from "./fx-brief.mjs";
function unpack(v){
  if(v.mapValue) return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,unpack(x)]));
  return Object.values(v)[0];
}
const denied=()=>{throw Object.assign(Error(),{status:403});};
export async function agentRoute(env,input,uid,profile,read){
  if(["agentChannels","agentPublish","agentFxBrief"].includes(input.action)){
    if(profile.role!=="admin")denied();
    const readProduct=async id=>{
      if(typeof id!=="string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id))denied();
      return unpack({mapValue:await read("products/"+id)});
    };
    const readSettings=async()=>unpack({mapValue:await read("settings/main")});
    if(input.action==="agentFxBrief"){
      const [p,s]=await Promise.all([input.product?readProduct(input.product):null,readSettings()]);
      return recordBrief(env,input,p,s,telegram);
    }
    return campaign(env,input,async id=>{
      const [p,s]=await Promise.all([readProduct(id),readSettings()]);
      const offer=activePrice(p,s,calendarDate()).offer;
      return offer&&{...offer,name:p.name};
    });
  }
  return management(env,input,uid,profile,async id=>{
    const p=unpack({mapValue:await read("users/"+id)});
    if(p.disabled || p.role!=="cashier")denied();
  });
}
