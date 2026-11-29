import {management} from "./management.mjs";
import {campaign} from "./campaigns.mjs";
import {liveOffer} from "../ronza-metrics.js";
function unpack(v){
  if(v.mapValue) return Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,unpack(x)]));
  return Object.values(v)[0];
}
const denied=()=>{throw Object.assign(Error(),{status:403});};
export async function agentRoute(env,input,uid,profile,read){
  if(input.action==="agentChannels" || input.action==="agentPublish"){
    if(profile.role!=="admin")denied();
    return campaign(env,input,async id=>{
      if(typeof id!=="string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id))denied();
      const [product,settings]=await Promise.all([read("products/"+id),read("settings/main")]);
      const p=unpack({mapValue:product}),s=unpack({mapValue:settings});
      const rate=Number(s.rate), round=Number(s.round)||1;
      const base=Number(p.priceUSD)>0&&rate>0?Math.round(Number(p.priceUSD)*rate/round)*round:Number(p.priceSDG)||0;
      const cost=Number(p.costUSD)>0&&rate>0?Number(p.costUSD)*rate:Number(p.costSDG)||0;
      const offer=liveOffer(p,base,cost);
      return offer&&{...offer,name:p.name};
    });
  }
  return management(env,input,uid,profile,async id=>{
    const p=unpack({mapValue:await read("users/"+id)});
    if(p.disabled || p.role!=="cashier")denied();
  });
}
