// Extend the existing Workers module bundle, preserving the receipt renderer and the single Telegram poller.
export function integrate(modules){
  const replaceOnce=(src,from,to)=>{
    if(src.split(from).length!==2)throw Error("Unexpected Worker version. Review before deploying.");
    return src.replace(from,()=>to);
  };
  const main="worker.mjs", queue="invoice-queue.mjs";
  let w=modules[main],q=modules[queue];
  if(w.includes('from "./agent-server/routes.mjs"') || q.includes('from "./agent-server/management.mjs"'))throw Error("Management integration already present");
  w='import {agentRoute} from "./agent-server/routes.mjs";\nimport {daily} from "./agent-server/management.mjs";\nimport {webhook,distribute} from "./agent-server/campaigns.mjs";\n'+w;
  w=replaceOnce(w,'  if(input.action!=="receipt"){','  if(typeof input.action==="string" && input.action.startsWith("agent"))return agentRoute(env,input,uid,profile,path=>json(documents+"/"+path,{headers:headers(bearer.slice(7))}));\n  if(input.action!=="receipt"){');
  w=replaceOnce(w,'ctx.waitUntil(managerStatus(env));','ctx.waitUntil(managerStatus(env));ctx.waitUntil(daily(env,documents,invoiceReaderToken));ctx.waitUntil(distribute(env));');
  w=replaceOnce(w,'try{return Response.json({result:await handle(req,env)}','try{if(new URL(req.url).pathname==="/agent/whatsapp")return await webhook(req,env);return Response.json({result:await handle(req,env)}');
  q='import {handleChat} from "./agent-server/management.mjs";\n'+q;
  q=replaceOnce(q,'    const m=u.message;','    const m=u.message;\n    await handleChat(env,u,api);');
  return {...modules,[main]:w,[queue]:q};
}

export function facebookWorker(worker){
  const old='try{if(new URL(req.url).pathname==="/agent/whatsapp")';
  const limit='const raw=await request.text();if(raw.length>10000)fail(413);';
  if(!worker.includes(old)||!worker.includes(limit))throw Error("Unexpected Worker routing");
  return 'import {cancelDeliverySale} from "./agent-server/delivery-return.mjs";\nimport {deviceInbox} from "./agent-server/personal-push.mjs";\nimport {sendPendingWebPush,sendNativeSales} from "./agent-server/web-push.mjs";\nimport {investigate} from "./agent-server/management.mjs";\nimport {fbCallback,messenger} from "./agent-server/facebook.mjs";\n'+worker.replace('  if(typeof input.action==="string" && input.action.startsWith("agent"))', '  if(input.action==="agentCancelDeliverySale"){if(profile.role!=="admin")fail(403);return cancelDeliverySale(documents,await access(env),uid,input.saleId);}\n  if(typeof input.action==="string" && input.action.startsWith("agent"))').replace('async fetch(req,env){','async fetch(req,env,ctx){').replace('const labels = {','const labels = {sale_committed:"فاتورة بيع",').replace('ctx.waitUntil(daily(env,documents,invoiceReaderToken));','ctx.waitUntil(daily(env,documents,invoiceReaderToken));ctx.waitUntil(investigate(env,documents,invoiceReaderToken));ctx.waitUntil(sendPendingWebPush(env));ctx.waitUntil(sendNativeSales(env,async(s,id)=>dispatch(env,await access(env),s,id,"sale")));').replace(old,'try{const path=new URL(req.url).pathname;if(path==="/sales-inbox")return await deviceInbox(req,env,cors);if(path==="/agent/facebook/connect")return await fbCallback(req,env);if(path==="/agent/facebook/messages")return await messenger(req,env);if(path==="/agent/whatsapp")').replace('return Response.json({result:await handle(req,env)},{headers:cors});','const result=await handle(req,env);if(path==="/telegram"||path==="/invoice-number")ctx.waitUntil(sendPendingWebPush(env));return Response.json({result},{headers:cors});').replace(limit,'const max=profile.role==="admin"?720000:10000;if(Number(request.headers.get("content-length"))>max)fail(413);const raw=await request.text();if(raw.length>max)fail(413);');
}
