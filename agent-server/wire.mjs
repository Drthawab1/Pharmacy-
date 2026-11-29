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
