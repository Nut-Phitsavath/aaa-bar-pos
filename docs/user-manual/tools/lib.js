
const { chromium } = require('playwright-core');
const BASE='http://localhost:3000';
const CREDS={ADMIN:['admin','1675'],MANAGER:['manager','2468'],STAFF:['staff1','3978']};
async function makeCtx(browser, role, lang, opts={}){
  const ctx = await browser.newContext({viewport:opts.viewport||{width:1366,height:820}, deviceScaleFactor:1.5});
  await ctx.route('**/api/settings**', async (route)=>{
    if(route.request().method()!=='GET') return route.abort();
    const resp = await route.fetch(); let j; try{ j = await resp.json(); }catch(e){ return route.fulfill({response:resp}); }
    const patch=(o)=>{ if(o && typeof o==='object' && 'language' in o) o.language=lang; };
    patch(j); if(Array.isArray(j)) j.forEach(patch); if(j&&j.settings) patch(j.settings);
    if(Array.isArray(j)){ const s=j.find(x=>x.key==='language'); if(s) s.value=lang; }
    await route.fulfill({response:resp, json:j});
  });
  // block every mutating API call: screenshots must never change data
  await ctx.route('**/api/**', (route)=>{ const m=route.request().method(); const u=route.request().url();
    if(m!=='GET' && !u.includes('/api/auth/pin-login')) return route.fulfill({status:403, json:{error:'blocked by manual bot'}});
    return route.fallback(); });
  if(role){ const [u,p]=CREDS[role]; const r = await ctx.request.post(BASE+'/api/auth/pin-login',{data:{username:u,pin:p}}); if(!r.ok()) throw new Error('login '+role+' '+r.status()+' '+await r.text()); }
  await ctx.addInitScript(()=>{ const s=document.createElement('style'); s.textContent='nextjs-portal{display:none!important}'; document.addEventListener('DOMContentLoaded',()=>document.head.appendChild(s)); });
  return ctx;
}
module.exports={chromium,BASE,makeCtx};
