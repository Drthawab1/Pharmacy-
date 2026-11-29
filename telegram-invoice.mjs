// Wrap the receipt JPEG in a PDF, keeping the original Arabic layout and typeface.
export function receiptPdf(image) {
  const view = new DataView(image.buffer,image.byteOffset,image.byteLength);
  if (view.getUint16(0) !== 0xffd8) throw Error("jpeg");
  let width, height;
  for (let p=2; p+10 < image.length && image[p]===255;) {
    const marker=image[p+1], size=view.getUint16(p+2);
    if(size<2 || p+2+size>image.length) break;
    if(marker===0xc0 || marker===0xc2) {
      if(image[p+4]!==8 || image[p+9]!==3) break;
      height=view.getUint16(p+5); width=view.getUint16(p+7); break;
    }
    p+=2+size;
  }
  if(!width || !height || width>2048 || height>32767) throw Error("jpeg dimensions");
  const chunks=[], offsets=[0], encoder=new TextEncoder();
  let length=0;
  function append(data) {
    const bytes=typeof data==="string"?encoder.encode(data):data;
    chunks.push(bytes); length+=bytes.length;
  }
  function object(n,body) { offsets[n]=length; append(n+" 0 obj\n"); body(); append("\nendobj\n"); }
  const w=300,h=Math.min(14400,300*height/width);
  append("%PDF-1.4\n");
  object(1,()=>append("<< /Type /Catalog /Pages 2 0 R >>"));
  object(2,()=>append("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"));
  object(3,()=>append("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+w+" "+h+"] /Resources << /XObject << /Receipt 4 0 R >> >> /Contents 5 0 R >>"));
  object(4,()=>{append("<< /Type /XObject /Subtype /Image /Width "+width+" /Height "+height+" /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+image.length+" >>\nstream\n");append(image);append("\nendstream");});
  const paint="q "+w+" 0 0 "+h+" 0 0 cm /Receipt Do Q";
  object(5,()=>append("<< /Length "+paint.length+" >>\nstream\n"+paint+"\nendstream"));
  const xref=length;
  append("xref\n0 6\n0000000000 65535 f \n");
  for(const offset of offsets.slice(1))append(String(offset).padStart(10,"0")+" 00000 n \n");
  append("trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n");
  return new Blob(chunks,{type:"application/pdf"});
}

export async function deliverTelegram(env,sale,saleId,image) {
  const pdf=receiptPdf(image);
  const key="telegram-"+saleId,now=Date.now();
  const lock=await env.DB.prepare("INSERT INTO deliveries(id,until) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET until=excluded.until WHERE until<?").bind(key,now+120000,now).run();
  if(!lock.meta.changes){
    const row=await env.DB.prepare("SELECT until FROM deliveries WHERE id=?").bind(key).first();
    return {sent:row?.until===Number.MAX_SAFE_INTEGER};
  }
  const form=new FormData();
  form.set("chat_id",env.TELEGRAM_CHAT_ID);
  form.set("caption",("فاتورة رقم "+sale.no+" • "+Number(sale.total).toLocaleString("en-US")+" ج.س\nالصيدلي: "+sale.cashier).slice(0,1000));
  form.set("document",pdf,"Ronza-"+saleId+".pdf");
  const result=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendDocument",{method:"POST",body:form});
  if(!(await result.json()).ok){
    await env.DB.prepare("DELETE FROM deliveries WHERE id=? AND until=?").bind(key,now+120000).run();
    throw Object.assign(Error(),{status:502});
  }
  await env.DB.prepare("UPDATE deliveries SET until=? WHERE id=?").bind(Number.MAX_SAFE_INTEGER,key).run();
  return {sent:true};
}
