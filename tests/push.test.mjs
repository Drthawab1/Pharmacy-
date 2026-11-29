import test from "node:test";
import assert from "node:assert/strict";
import {webcrypto,hkdfSync,createDecipheriv} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {encryptedPush} from "../agent-server/web-push.mjs";

test("receiver independently decrypts an RFC 8291 invoice notification",async()=>{
  const pair=await webcrypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  const pub=Buffer.from(await webcrypto.subtle.exportKey("raw",pair.publicKey)),auth=webcrypto.getRandomValues(new Uint8Array(16));
  const payload={title:"فاتورة بيع رقم ٣",body:"١٢٠٠ جنيه",uid:"manager"};
  const wire=Buffer.from(await encryptedPush({p256dh:pub.toString("base64url"),auth:Buffer.from(auth).toString("base64url")},payload));
  const server=wire.subarray(21,86),publicKey=await webcrypto.subtle.importKey("raw",server,{name:"ECDH",namedCurve:"P-256"},false,[]);
  const shared=Buffer.from(await webcrypto.subtle.deriveBits({name:"ECDH",public:publicKey},pair.privateKey,256));
  const ikm=hkdfSync("sha256",shared,auth,Buffer.concat([Buffer.from("WebPush: info\0"),pub,server]),32),salt=wire.subarray(0,16);
  const hk=(s,n)=>Buffer.from(hkdfSync("sha256",ikm,salt,Buffer.from(s+"\0"),n));
  const decrypt=createDecipheriv("aes-128-gcm",hk("Content-Encoding: aes128gcm",16),hk("Content-Encoding: nonce",12));
  decrypt.setAuthTag(wire.subarray(-16));const clear=Buffer.concat([decrypt.update(wire.subarray(86,-16)),decrypt.final()]);
  assert.equal(clear.at(-1),2);assert.deepEqual(JSON.parse(clear.subarray(0,-1)),payload);
});
test("commit queues once per registered device independently of Telegram and printing",()=>{
  const db=new DatabaseSync(":memory:");
  db.exec("CREATE TABLE invoice_outbox(id TEXT PRIMARY KEY,no TEXT,payload TEXT,created TEXT)");
  db.exec(readFileSync(new URL("../agent-server/web-push-schema.sql",import.meta.url),"utf8"));
  for(const [device,time] of [["old",0],["later",Date.now()+5000]])db.prepare("INSERT INTO ronza_push_device VALUES(?,?,?,?,?)").run(device,"manager","a","b",time);
  const p=JSON.stringify({cashier:"صيدلي الاختبار",total:1300}),t=new Date().toISOString();
  for(let i=0;i<2;i++)db.prepare("INSERT OR IGNORE INTO invoice_outbox VALUES(?,?,?,?)").run("test","3",p,t);
  db.exec("UPDATE invoice_outbox SET payload=null");
  assert.deepEqual({...db.prepare("SELECT no,cashier,total,endpoint FROM ronza_push_job").get()},{no:"3",cashier:"صيدلي الاختبار",total:1300,endpoint:"old"});db.close();
});
