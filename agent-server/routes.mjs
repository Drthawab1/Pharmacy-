import {pushAction} from "./web-push.mjs";
import {facebookAction} from "./facebook.mjs";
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
  if(input.action==="agentUnpairStaff"){
    if(profile.role!=="admin"||typeof input.uid!=="string"||!/^[a-zA-Z0-9_-]{1,128}$/.test(input.uid))denied();
    const p=unpack({mapValue:await read("users/"+input.uid)});if(p.role!=="cashier")denied();
    await env.DB.batch(["DELETE FROM agent_staff WHERE uid=?","DELETE FROM agent_pair WHERE uid=?","DELETE FROM agent_threads WHERE uid=?"].map(sql=>env.DB.prepare(sql).bind(input.uid)));return {ok:true};
  }
  if(input.action.startsWith("agentPush")){if(profile.role!=="admin")denied();return pushAction(env,input,uid);}
  if(input.action==="agentInvestigation"){
    if(profile.role!=="admin")denied();
    return {latest:await env.DB.prepare("SELECT completed,body FROM ronza_investigation WHERE completed>0 ORDER BY slot DESC LIMIT 1").first()};
  }
  if(input.action.startsWith("agentFacebook")){
    if(profile.role!=="admin")denied();
    return facebookAction(env,input,uid);
  }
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
