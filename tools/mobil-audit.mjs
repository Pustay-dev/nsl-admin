// Kontrola adminu na telefonu i počítači: snímek každé obrazovky + nálezy (Jakub 18. 12.).
// Spuštění (z kořene repa): python3 -m http.server 8765 &  node tools/mobil-audit.mjs [výstup] [obrazovky,oddělené,čárkou]
// Běží na ukázkových datech (?data=mock). Výstup: <výstup>/<zařízení>/<obrazovka>.png + report.md + report.json.
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright'); // globálně instalovaný i lokální
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = process.argv[2] || '/tmp/mobil-audit';
const BASE = process.env.AUDIT_URL || 'http://localhost:8765/atelier/?data=mock';
const ROUTES = (process.argv[3] || 'dnes,chat,tuzka,tisk,varka,objednavky,gls,inbox,zakaznici,zed,zpetna-vazba,videa,mini,navrhy,finance,kalendar,provoz,styly,kukatko,zalohy,menu').split(',');
const DEVICES = { 'iphone-se': devices['iPhone SE'], 'iphone-15': devices['iPhone 15 Pro'], pocitac: { viewport: { width: 1440, height: 900 } } };

// Běží uvnitř stránky: vrátí seznam nálezů pro aktuální obrazovku.
const inspect = () => {
  const out = [], W = innerWidth, vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0; };
  const name = e => (e.getAttribute('aria-label') || e.innerText || e.className || e.tagName).toString().trim().replace(/\s+/g, ' ').slice(0, 40);
  if (document.documentElement.scrollWidth > W + 1) out.push(['sirka', `obsah je širší než displej (${document.documentElement.scrollWidth} > ${W} px)`]);
  const mobile = W < 700;
  const dock = document.querySelector('#dock'), dr = dock && vis(dock) ? dock.getBoundingClientRect() : null;
  for (const e of document.querySelectorAll('#app button, #app a[href], #app input, #app select, #app textarea, #app [role=button]')) {
    if (!vis(e) || e.closest('[aria-hidden=true]')) continue;
    const r = e.getBoundingClientRect();
    if (mobile && (r.height < 32 || r.width < 32) && !e.closest('.chip, .badge')) out.push(['prst', `malé tlačítko ${Math.round(r.width)}×${Math.round(r.height)}: ${name(e)}`]);
    if (r.right > W + 1) out.push(['vycuhuje', `vyčuhuje z displeje: ${name(e)}`]);
  }
  for (const e of document.querySelectorAll('#app *')) {
    if (!e.childNodes.length || ![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    if (!vis(e)) continue;
    const fs = parseFloat(getComputedStyle(e).fontSize);
    if (fs < 12) out.push(['pismo', `písmo ${fs}px: ${name(e)}`]);
  }
  const emoji = (document.querySelector('#app')?.innerText.match(/\p{Extended_Pictographic}/gu) || []).filter(x => !/[©®™]/.test(x));
  if (emoji.length) out.push(['emoji', `${emoji.length}× emoji: ${[...new Set(emoji)].slice(0, 8).join(' ')}`]);
  const words = (document.querySelector('#app')?.innerText || '').split(/\s+/).length;
  return { out, words, height: Math.round(document.documentElement.scrollHeight / innerHeight * 10) / 10, dock: dr ? Math.round(innerHeight - dr.top) : 0 };
};

const b = await chromium.launch();
const report = {};
for (const [dev, opts] of Object.entries(DEVICES)) {
  mkdirSync(`${OUT}/${dev}`, { recursive: true });
  const ctx = await b.newContext({ ...opts, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  let errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  for (const r of ROUTES) {
    errs = [];
    const t0 = Date.now();
    await p.goto(`${BASE}#/${r}`); await p.waitForLoadState('networkidle').catch(() => {});
    // Přeblikání: porovná obsah po 300 ms a po 1500 ms (text se nemá skokem měnit, když se nic nenačítá).
    await p.waitForTimeout(300); const early = await p.evaluate(() => document.querySelector('#app')?.innerText.length || 0);
    await p.waitForTimeout(1200); const late = await p.evaluate(() => document.querySelector('#app')?.innerText.length || 0);
    const res = await p.evaluate(inspect);
    if (Math.abs(late - early) > 200) res.out.push(['blikani', `obsah se po načtení změnil o ${late - early} znaků (kostra místo skoku?)`]);
    for (const e of [...new Set(errs)]) res.out.push(['konzole', e.slice(0, 160)]);
    res.ms = Date.now() - t0;
    await p.screenshot({ path: `${OUT}/${dev}/${r}.png` });
    (report[r] ||= {})[dev] = res;
  }
  await ctx.close();
}
await b.close();
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1));
let md = `# Kontrola adminu (${new Date().toLocaleString('cs-CZ')})\n\nSloupce: slova na obrazovce, délka v obrazovkách, nálezy. Snímky ve složce podle zařízení.\n`;
for (const [r, d] of Object.entries(report)) {
  md += `\n## ${r}\n`;
  for (const [dev, x] of Object.entries(d)) {
    const kinds = x.out.reduce((a, [k]) => (a[k] = (a[k] || 0) + 1, a), {});
    md += `- **${dev}**: ${x.words} slov, ${x.height} obrazovky, ${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ') || 'bez nálezů'}\n`;
    for (const [k, t] of x.out.filter(([k]) => k !== 'prst' && k !== 'pismo').slice(0, 6)) md += `  - ${k}: ${t}\n`;
  }
}
writeFileSync(`${OUT}/report.md`, md);
console.log(md);
