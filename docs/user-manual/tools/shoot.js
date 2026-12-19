const fs=require('fs'); const path=require('path');
const {chromium,BASE,makeCtx}=require('./lib.js');
const TR=JSON.parse(fs.readFileSync(path.join(__dirname,'tr.json'),'utf8'));
const SHOTS=require(process.env.SPEC);
const OUT=process.env.OUTDIR; const only=(process.env.ONLY||'').split(',').filter(Boolean);
const langs=(process.env.LANGS||'en,lo').split(',');
function sub(s,lang){ return s.replace(/\{\{(\w+)\}\}/g,(m,k)=>{ const v=TR[lang][k]; if(v==null) throw new Error('no key '+k); return v.replace(/"/g,'\\"'); }); }
async function loc(page,spec,lang){ if(typeof spec==='string') spec={sel:spec}; let l=page.locator(sub(spec.sel,lang)); if(spec.visible!==false) l=l.locator('visible=true'); return spec.last? l.last(): l.nth(spec.nth||0); }
async function overlay(page,items){
  await page.evaluate((items)=>{
    document.getElementById('__mb')?.remove();
    const W=innerWidth,H=innerHeight, NS='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(NS,'svg'); svg.id='__mb'; svg.setAttribute('width',W); svg.setAttribute('height',H);
    svg.style.cssText='position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none';
    svg.innerHTML='<defs><marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#e11d48"/></marker></defs>';
    const placed=[]; const R=17, D=62;
    const ov=(a,b)=>!(a.x+a.w<b.x||b.x+b.w<a.x||a.y+a.h<b.y||b.y+b.h<a.y);
    for(const it of items){ const b=it.box; if(!b) continue;
      const pad=4; const r={x:b.x-pad,y:b.y-pad,w:b.width+2*pad,h:b.height+2*pad};
      const rect=document.createElementNS(NS,'rect'); Object.entries({x:r.x,y:r.y,width:r.w,height:r.h,rx:8,fill:'rgba(225,29,72,0.06)',stroke:'#e11d48','stroke-width':3}).forEach(([k,v])=>rect.setAttribute(k,v)); svg.appendChild(rect);
      const cx=r.x+r.w/2, cy=r.y+r.h/2;
      const cand={left:[r.x-D,cy], right:[r.x+r.w+D,cy], top:[cx,r.y-D], bottom:[cx,r.y+r.h+D], tl:[r.x-D*0.75,r.y-D*0.75], tr:[r.x+r.w+D*0.75,r.y-D*0.75], bl:[r.x-D*0.75,r.y+r.h+D*0.75], br:[r.x+r.w+D*0.75,r.y+r.h+D*0.75], inside:[r.x+R+4,r.y+R+4]};
      let order=it.pos? [it.pos]: [];
      const space={left:r.x,right:W-(r.x+r.w),top:r.y,bottom:H-(r.y+r.h)};
      order=order.concat(Object.keys(space).sort((a,b)=>space[b]-space[a]), ['tl','tr','bl','br','inside']);
      let p=null; for(const k of order){ const [x,y]=cand[k]; const bb={x:x-R,y:y-R,w:2*R,h:2*R}; if(x-R<2||y-R<2||x+R>W-2||y+R>H-2) continue; if(placed.some(q=>ov(q,bb))) continue; if(k!=='inside' && items.some(o=>o.box && o!==it && ov({x:o.box.x,y:o.box.y,w:o.box.width,h:o.box.height},bb))) continue; p=[x,y,k]; break; }
      if(!p){ p=[Math.min(Math.max(cand.left[0],R+2),W-R-2), Math.min(Math.max(cand.left[1],R+2),H-R-2),'forced']; }
      const [x,y,k]=p; placed.push({x:x-R,y:y-R,w:2*R,h:2*R});
      if(k!=='inside'){ // arrow to nearest point on rect
        const tx=Math.min(Math.max(x,r.x),r.x+r.w), ty=Math.min(Math.max(y,r.y),r.y+r.h); const dx=tx-x, dy=ty-y, L=Math.hypot(dx,dy)||1;
        const line=document.createElementNS(NS,'line'); Object.entries({x1:x+dx/L*R,y1:y+dy/L*R,x2:tx-dx/L*3,y2:ty-dy/L*3,stroke:'#e11d48','stroke-width':4,'marker-end':'url(#ah)','stroke-linecap':'round'}).forEach(([k,v])=>line.setAttribute(k,v)); svg.appendChild(line); }
      const c=document.createElementNS(NS,'circle'); Object.entries({cx:x,cy:y,r:R,fill:'#e11d48',stroke:'#fff','stroke-width':3}).forEach(([k,v])=>c.setAttribute(k,v)); c.style.filter='drop-shadow(0 2px 3px rgba(0,0,0,.35))'; svg.appendChild(c);
      const t=document.createElementNS(NS,'text'); Object.entries({x, y:y+7,'text-anchor':'middle','font-size':20,'font-weight':800,'font-family':'Arial, sans-serif',fill:'#fff'}).forEach(([k,v])=>t.setAttribute(k,v)); t.textContent=it.n; svg.appendChild(t);
    }
    document.body.appendChild(svg);
  }, items);
}
async function runStep(page,st,lang){
  if(st.click){ const l=await loc(page,st.click,lang); await l.click({timeout:8000, force:!!st.force}); }
  if(st.fill){ const l=await loc(page,st.fill[0],lang); await l.fill(st.fill[1]); }
  if(st.type){ const l=await loc(page,st.type[0],lang); await l.pressSequentially(st.type[1]); }
  if(st.select){ const l=await loc(page,st.select[0],lang); await l.selectOption({index:st.select[1]}); }
  if(st.press) await page.keyboard.press(st.press);
  if(st.scroll){ const l=await loc(page,st.scroll,lang); await l.evaluate((e,o)=>e.scrollIntoView({block:o||'start'}), st.block||'start'); if(st.dy) await page.mouse.wheel(0,st.dy); }
  if(st.wheel) await page.mouse.wheel(0,st.wheel);
  if(st.eval) await page.evaluate(st.eval);
  if(st.goto) await page.goto(BASE+st.goto,{waitUntil:'networkidle'}).catch(()=>{});
  await page.waitForTimeout(st.wait||700);
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 const report={};
 for(const lang of langs){ fs.mkdirSync(path.join(OUT,lang),{recursive:true});
  const ctxs={};
  for(const s of SHOTS){ if(only.length && !only.includes(s.id)) continue;
   const role=s.role===undefined?'ADMIN':s.role; const ck=role+'|'+(s.shiftClosed?1:0)+'|'+(s.vw||1366)+'x'+(s.vh||820);
   try{
    if(!ctxs[ck]){ const c=await makeCtx(browser,role,lang,{viewport:{width:s.vw||1366,height:s.vh||820}}); if(s.shiftClosed) await c.route('**/api/shifts/status',r=>r.fulfill({json:{activeShift:null}})); ctxs[ck]=c; }
    const page=await ctxs[ck].newPage();
    if(s.localStorage) await page.addInitScript(ls=>{ for(const [k,v] of Object.entries(ls)) v===null? localStorage.removeItem(k): localStorage.setItem(k,v); }, s.localStorage);
    await page.goto(BASE+s.url,{waitUntil:'networkidle',timeout:45000}).catch(()=>{});
    await page.waitForTimeout(s.settle||1800);
    for(const st of (s.steps||[])) await runStep(page,st,lang);
    if(process.env.PROBE){ const d=await page.evaluate(()=>{ const root=document.querySelector('[role=dialog]')||document.body; return [...root.querySelectorAll('button,a,[role=tab],[role=button],input,select,textarea,[role=checkbox],[role=switch],img')].filter(e=>e.getClientRects().length).map(e=>e.tagName+(e.getAttribute('role')?'['+e.getAttribute('role')+']':'')+(e.id?'#'+e.id:'')+(e.getAttribute('aria-label')?'{'+e.getAttribute('aria-label')+'}':'')+':'+(e.innerText||e.placeholder||'').trim().replace(/\s+/g,' ').slice(0,30)).join(' | '); }); report[lang+':'+s.id+':probe']=d; }
    const items=[]; let i=0;
    for(const c of (s.callouts||[])){ i++; let box=null; try{ let l=await loc(page,c,lang); await l.waitFor({timeout:4000}); if(c.up) { l=l.locator('xpath='+'/..'.repeat(c.up).slice(1)); } box=await l.boundingBox(); const vp=page.viewportSize(); if(box && (box.y+box.height<0 || box.y>vp.height || box.x>vp.width)) { report[lang+':'+s.id+':'+i]='OFFSCREEN'; box=null; } }catch(e){ report[lang+':'+s.id+':'+i]='MISS '+(c.sel||c); }
      items.push({n:i,box,pos:c.pos}); }
    await overlay(page,items);
    await page.screenshot({path:path.join(OUT,lang,s.id+'.png')});
    await page.close();
    report[lang+':'+s.id]=report[lang+':'+s.id]||'ok';
   }catch(e){ report[lang+':'+s.id]='ERR '+e.message.split('\n')[0]; }
  }
  for(const c of Object.values(ctxs)) await c.close();
 }
 await browser.close();
 console.log(JSON.stringify(report,null,0));
})();