import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../sw.js",import.meta.url),"utf8");
const scope="https://cashier.example/Pharmacy-/";
function phone({uid="manager",display=true}={}){
  const notices=[],messages=[],handlers={};
  const self={
    addEventListener:(type,fn)=>{handlers[type]=fn;},
    RonzaInbox:{device:async()=>({uid})},
    registration:{scope,showNotification:async(title,options)=>{
      if(!display)throw Error("Notifications blocked");
      notices.push({title,...options});
    }}
  };
  const clients={matchAll:async()=>["android-alerts.html","index.html"].map(path=>({
    url:scope+path,postMessage:message=>messages.push([path,message.type,message.uid])
  }))};
  vm.runInNewContext(source,{self,clients,URL,importScripts(){},caches:{open:async()=>({match:async()=>undefined})}});
  return {notices,messages,async push(owner){
    let work;
    handlers.push({data:{json:()=>({uid:owner,title:"Test",body:"Test notification",tag:"ronza-push-test"})},waitUntil:p=>{work=p;}});
    await work;
  }};
}
test("Android setup confirms display for its personal device after logout",async()=>{
  const device=phone();await device.push("manager");
  assert.equal(device.notices[0].tag,"ronza-push-test");
  assert.deepEqual(device.messages,[["android-alerts.html","ronza-test-shown","manager"]]);
});
test("a blocked system notification reports a different result from display",async()=>{
  const device=phone({display:false});await device.push("manager");
  assert.equal(device.notices.length,0);
  assert.deepEqual(device.messages,[["android-alerts.html","ronza-test-blocked","manager"]]);
});
test("a stale test for another manager cannot confirm this device or show private content",async()=>{
  const device=phone();await device.push("previous-manager");
  assert.equal(device.notices[0].tag,"ronza-private");
  assert.deepEqual(device.messages,[]);
});
