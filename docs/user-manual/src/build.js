// Builds docs/user-manual/AAA-POS-User-Manual-{EN,LO}.html from src/content.*.js.
// Usage: node docs/user-manual/src/build.js
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const esc = s => String(s);
const badge = n => '<span class="b">' + n + '</span>';
const inl = s => esc(s).replace(/\{(\d+)\}/g, (m, n) => badge(n));
function figure(lang, shot, legend, caption, ui, num) {
  const file = 'images/' + lang + '/' + shot + '.png';
  if (!fs.existsSync(path.join(ROOT, file))) throw new Error('missing ' + file);
  let h = '<figure><img src="' + file + '" alt="' + shot + '"><figcaption>' + ui.figure + ' ' + num + (caption ? ' — ' + inl(caption) : '') + '</figcaption></figure>';
  if (legend && legend.length) {
    h += '<div class="legend"><div class="lh">' + ui.legend + '</div><ol>' + legend.map((l, i) => '<li>' + badge(i + 1) + '<span>' + inl(l) + '</span></li>').join('') + '</ol></div>';
  }
  return h;
}
function build(c) {
  const ui = c.ui; let fig = 0; const toc = []; let body = '';
  c.chapters.forEach((ch, ci) => {
    const cid = 'c' + (ci + 1);
    toc.push('<li class="tc"><a href="#' + cid + '"><span>' + (ci + 1) + '.</span> ' + ch.title + '</a><ol>' + ch.sections.map((s, si) => '<li><a href="#' + cid + 's' + (si + 1) + '"><span>' + (ci + 1) + '.' + (si + 1) + '</span> ' + s.title + '</a></li>').join('') + '</ol></li>');
    body += '<section class="chapter" id="' + cid + '"><div class="chead"><div class="cnum">' + ui.chapter + ' ' + (ci + 1) + '</div><h1>' + ch.title + '</h1></div>';
    ch.sections.forEach((s, si) => {
      body += '<article class="sec" id="' + cid + 's' + (si + 1) + '"><h2><span class="sn">' + (ci + 1) + '.' + (si + 1) + '</span>' + s.title + '</h2>';
      if (s.who) body += '<div class="who"><b>' + ui.who + ':</b> ' + s.who + '</div>';
      if (s.intro) body += '<p class="intro">' + inl(s.intro) + '</p>';
      const figs = s.figs || (s.fig ? [{ shot: s.fig, legend: s.legend, caption: s.caption }] : []);
      figs.forEach(f => { fig++; body += figure(c.lang, f.shot, f.legend, f.caption || s.title, ui, (ci + 1) + '.' + fig); });
      if (s.steps && s.steps.length) {
        body += '<div class="steps"><div class="sh">' + ui.steps + '</div>' + s.steps.map((t, i) => '<div class="st"><div class="sb">' + (i + 1) + '</div><div class="stx">' + inl(t) + '</div></div>' + (i < s.steps.length - 1 ? '<div class="arr">▼</div>' : '')).join('') + '</div>';
      }
      if (s.table) body += '<table class="tbl"><thead><tr>' + s.table.head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + s.table.rows.map(r => '<tr>' + r.map(x => '<td>' + inl(x) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
      (s.warn || []).forEach(w => body += '<div class="box warn"><b>⚠ ' + ui.warn + '</b> ' + inl(w) + '</div>');
      (s.tips || []).forEach(w => body += '<div class="box tip"><b>💡 ' + ui.tip + '</b> ' + inl(w) + '</div>');
      body += '</article>';
    });
    body += '</section>';
    fig = 0;
  });
  const roles = '<table class="tbl"><thead><tr>' + c.roles.head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' + c.roles.rows.map(r => '<tr>' + r.map(x => '<td>' + x + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  return '<!doctype html><html lang="' + c.lang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + c.title + '</title><style>' + CSS + '</style></head><body>' +
    '<div class="cover"><div class="logo">AAA</div><h1>' + c.title + '</h1><p class="sub">' + c.subtitle + '</p><div class="demo"><img src="images/' + c.lang + '/tables.png" alt=""></div><p class="ver">' + ui.version + ' 1.0 · ' + ui.date + '</p></div>' +
    '<div class="page"><h1 class="th">' + ui.contents + '</h1><ol class="toc">' + toc.join('') + '</ol></div>' +
    '<div class="page"><h1 class="th">' + ui.howto + '</h1>' + c.intro.map(p => '<p>' + inl(p) + '</p>').join('') +
    '<div class="howdemo"><div class="st"><div class="sb">1</div><div class="stx">…</div></div><div class="arr">▼</div><div class="st"><div class="sb">2</div><div class="stx">…</div></div></div>' +
    '<h2>' + c.roles.title + '</h2>' + roles + '</div>' + body + '</body></html>';
}
const CSS = [
"@font-face{font-family:'Noto Sans Lao';src:url('assets/NotoSansLao-Variable.ttf') format('truetype');font-weight:100 900}",
":root{--red:#e11d48;--amber:#d4a24c;--ink:#1f2328;--mut:#5b6370}",
"*{box-sizing:border-box}html{font-size:15px}body{margin:0;font-family:'Segoe UI','Noto Sans Lao',system-ui,sans-serif;color:var(--ink);line-height:1.6;background:#f6f4ef}",
"html[lang=lo] body{font-family:'Noto Sans Lao','Segoe UI',sans-serif;line-height:1.85}",
".cover,.page,.chapter{max-width:980px;margin:0 auto;background:#fff;padding:48px 56px}",
".cover{min-height:100vh;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;background:linear-gradient(160deg,#23262d,#3a3227);color:#fff}",
".cover .logo{width:84px;height:84px;border-radius:22px;background:var(--amber);color:#23262d;font-weight:900;font-size:28px;display:flex;align-items:center;justify-content:center;margin-bottom:20px}",
".cover h1{font-size:2.4rem;margin:.2em 0}.cover .sub{color:#e8dcc4;font-size:1.1rem;max-width:620px}.cover .demo img{width:100%;max-width:720px;border-radius:12px;margin:28px 0;box-shadow:0 20px 50px rgba(0,0,0,.5)}.cover .ver{color:#bfb5a3}",
".th{border-bottom:4px solid var(--amber);padding-bottom:8px}",
".toc{list-style:none;padding:0;columns:2;column-gap:40px}.toc li.tc{break-inside:avoid;margin-bottom:14px}.toc>li>a{font-weight:700}.toc ol{list-style:none;padding-left:18px;margin:4px 0}.toc a{color:var(--ink);text-decoration:none}.toc a span{color:var(--red);font-weight:700;margin-right:4px}",
".chapter{margin-top:24px}.chead{background:#23262d;color:#fff;margin:-48px -56px 28px;padding:36px 56px}.cnum{color:var(--amber);font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:.85rem}.chead h1{margin:.1em 0 0;font-size:2rem}",
".sec{margin:0 0 44px}.sec h2{font-size:1.45rem;display:flex;gap:12px;align-items:center;border-bottom:2px solid #eee;padding-bottom:6px}.sn{background:var(--red);color:#fff;border-radius:8px;padding:0 10px;font-size:1rem}",
".who{display:inline-block;background:#fbf3e2;border:1px solid #f0dfb8;border-radius:999px;padding:2px 14px;font-size:.9rem;color:#6b4e12}",
"figure{margin:18px 0 8px}figure img{width:100%;border:1px solid #ddd;border-radius:10px;box-shadow:0 4px 14px rgba(0,0,0,.08)}figcaption{font-size:.85rem;color:var(--mut);text-align:center;margin-top:6px}",
".b{display:inline-flex;align-items:center;justify-content:center;min-width:1.55em;height:1.55em;border-radius:50%;background:var(--red);color:#fff;font-weight:800;font-size:.8em;font-family:Arial,sans-serif;margin:0 2px;vertical-align:.08em;border:2px solid #fff;box-shadow:0 0 0 1px var(--red)}",
".legend{background:#fff7f8;border:1px solid #f6c9d3;border-radius:10px;padding:10px 16px;margin:8px 0 16px}.lh{font-weight:700;color:var(--red);font-size:.9rem;margin-bottom:4px}.legend ol{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:4px 20px}.legend li{display:flex;gap:8px;align-items:flex-start}.legend li .b{flex:none;margin-top:.2em}",
".steps,.howdemo{margin:14px 0}.sh{font-weight:700;color:#6b4e12;text-transform:uppercase;letter-spacing:.06em;font-size:.82rem;margin-bottom:8px}.st{display:flex;gap:14px;align-items:flex-start;background:#fcfaf6;border:1px solid #ece4d3;border-left:5px solid var(--amber);border-radius:10px;padding:10px 14px;break-inside:avoid}",
".sb{flex:none;width:30px;height:30px;border-radius:50%;background:#23262d;color:var(--amber);font-weight:800;display:flex;align-items:center;justify-content:center;font-family:Arial,sans-serif}.stx{padding-top:3px}",
".arr{color:var(--amber);font-size:14px;line-height:1;padding:3px 0 3px 22px}",
".box{border-radius:10px;padding:10px 14px;margin:10px 0;break-inside:avoid}.warn{background:#fff1f2;border:1px solid #fecdd3}.warn b{color:#be123c}.tip{background:#f0f9ff;border:1px solid #bae6fd}.tip b{color:#0369a1}",
".tbl{width:100%;border-collapse:collapse;margin:12px 0;font-size:.92rem}.tbl th{background:#23262d;color:#fff;text-align:left;padding:8px 10px}.tbl td{border-bottom:1px solid #eee;padding:8px 10px;vertical-align:top}.tbl tr:nth-child(even) td{background:#faf8f4}",
"@media print{@page{size:A4;margin:12mm}body{background:#fff;font-size:12.5px}.cover,.page,.chapter{max-width:none;padding:0;margin:0}.cover{min-height:270mm;break-after:page;-webkit-print-color-adjust:exact;print-color-adjust:exact}.page{break-after:page}.chapter{break-before:page}.chead{margin:0 0 20px;padding:22px 24px;border-radius:10px}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}figure,.legend{break-inside:avoid}.sec h2{break-after:avoid}}"
].join('\n');
for (const lang of ['en', 'lo']) {
  const c = require('./content.' + lang + '.js');
  const out = path.join(ROOT, 'AAA-POS-User-Manual-' + lang.toUpperCase() + '.html');
  fs.writeFileSync(out, build(c));
  console.log('wrote', out);
}
