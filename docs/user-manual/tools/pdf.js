
const {chromium}=require('playwright-core'); const path=require('path');
(async()=>{ const b=await chromium.launch({channel:'chrome'}); const p=await b.newPage();
 for(const L of ['EN','LO']){ const f=path.resolve(process.argv[2],'AAA-POS-User-Manual-'+L+'.html');
  await p.goto('file:///'+f.replace(/\\/g,'/'),{waitUntil:'load'}); await p.evaluate(()=>document.fonts.ready); await p.waitForTimeout(800);
  await p.pdf({path:path.resolve(process.argv[2],'AAA-POS-User-Manual-'+L+'.pdf'),format:'A4',printBackground:true,displayHeaderFooter:true,headerTemplate:'<span></span>',footerTemplate:'<div style="font-size:8px;width:100%;text-align:center;color:#888">AAA Bar POS · <span class=pageNumber></span> / <span class=totalPages></span></div>',margin:{top:'12mm',bottom:'14mm',left:'12mm',right:'12mm'}});
  console.log('pdf',L); }
 await b.close(); })();