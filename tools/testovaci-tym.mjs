// Testovací tým: projde admin jako Jakub, Vojta a Tonda a změří, jestli se ke svému cíli doklikají (Jakub 1. 1. 2027).
// Jen ukázková data na localhostu. Všechno mimo localhost se blokuje, takže test nemůže nic odeslat, vrátit ani vytisknout.
//   node tools/testovaci-tym.mjs /tmp/tym [nahled|atelier]
// Výstup: report.md, vysledky.json a snímek konce každé cesty. Návratový kód 1 = někdo ke svému cíli nedošel.
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
const OUT = process.argv[2] || '/tmp/tym', VER = process.argv[3] || 'atelier';
const BASE = `http://localhost:${process.env.PORT || 8765}/${VER}/?data=mock`;
fs.mkdirSync(OUT, { recursive: true });

// Krok = [popis, selektor nebo funkce, volitelně text k napsání]. Cíl = text nebo selektor, který musí být na konci vidět.
// Do menu se jde tak, jak by šel člověk: nejdřív položka menu, pak záložka. Adresy se ručně nepíšou.
const menu = id => ['menu', id];
const CESTY = [
  { kdo: 'Jakub', cil: 'Co dnes hoří', kroky: [], konec: '[data-act="hori-row"]' },
  { kdo: 'Jakub', cil: 'Najít objednávku podle čísla', kroky: [menu('objednavky'), ['napsat', '[data-k="orders-q"]', '1263'], ['klik', '[data-k="ol-9001263"]']], konec: '[data-layer]' },
  { kdo: 'Jakub', cil: 'Zvětšit fotku návrhu webu', kroky: [menu('navrhy'), ['klik', '[data-act="nav-zoom"]']], konec: '[data-el="nahled"]' },
  { kdo: 'Jakub', cil: 'Rozhodnout návrh webu', kroky: [menu('navrhy'), ['klik', '[data-act="nav-set"][data-status="approved"]']], konec: '.nav-next >> text=/nasadí/', bez: 'text=/otevřít vlákno/i' },
  { kdo: 'Jakub', cil: 'Kdy jede tiskárna', kroky: [menu('kalendar')], konec: '[data-act="kal-edit"]' },
  { kdo: 'Jakub', cil: 'Kolik čeká ve výrobě', kroky: [menu('tisk')], konec: '#main h1' },
  { kdo: 'Vojta', cil: 'Otevřít nejvážnější zprávu', kroky: [menu('inbox'), ['klik', '[data-el="zprava"]']], konec: '[data-act="in-unread"]' },
  { kdo: 'Vojta', cil: 'Ze zprávy na objednávku', kroky: [menu('inbox'), ['klik', '[data-el="zprava"]'], ['klik', '#main a[href*="/o/"], #main a[href*="objednavky/"]']], konec: '[data-layer]' },
  { kdo: 'Vojta', cil: 'Najít zákazníka', kroky: [menu('zakaznici')], konec: '#main input' },
  { kdo: 'Vojta', cil: 'Kde je zásilka', kroky: [menu('gls')], konec: '#main h1' },
  { kdo: 'Vojta', cil: 'Vytvořit kód na Mini', kroky: [menu('mini')], konec: 'text=Vytvořit kód' },
  { kdo: 'Vojta', cil: 'Napsat týmu', kroky: [menu('chat'), ['klik', '#main a[href*="chat/"]']], konec: 'textarea, [contenteditable="true"]' },
  { kdo: 'Tonda', cil: 'Tržby za 7 dní', kroky: [menu('finance'), ['klik', '[data-act="days"]']], konec: 'text=/Kč/' },
  { kdo: 'Tonda', cil: 'Recenze pro reklamu', kroky: [menu('zpetna-vazba')], konec: '#main h1' },
];
// Nejde projít nad ukázkovými daty (stránka je má jen naživo): Zeď, odeslání odpovědi, úprava portrétu, odeslání do tisku, prohlížení portrétu z objednávky (ukázková data nemají obrázky). V reportu to neuvádět jako hotové.
const ZARIZENI = { pocitac: { viewport: { width: 1440, height: 900 } }, telefon: { ...devices['iPhone 13'], defaultBrowserType: undefined } };

const browser = await chromium.launch();
const vysledky = [];
async function projdi(c, zar) {
  const ctx = await browser.newContext({ ...ZARIZENI[zar], colorScheme: 'dark', locale: 'cs-CZ', timezoneId: 'Europe/Prague' });
  await ctx.route('**/*', r => (/^(http:\/\/localhost[:/]|data:|blob:)/.test(r.request().url()) ? r.continue() : r.abort()));
  await ctx.addInitScript(() => localStorage.setItem('atelier.look', '{"theme":"dark"}')); // tmavé téma je hlavní
  const p = await ctx.newPage(), chyby = [];
  p.on('pageerror', e => chyby.push(String(e.message).slice(0, 160)));
  const v = { kdo: c.kdo, cil: c.cil, zar, kliku: 0, ok: false, kde: '' };
  const klik = async s => { const l = p.locator(s).filter({ visible: true }).first(); await l.click({ timeout: 4000 }); v.kliku++; await p.waitForTimeout(450); };
  const jdi = async id => {
    const odkaz = `a[href="#/${id}"]`, vidim = s => p.locator(s).filter({ visible: true }).count();
    if (zar === 'telefon') { // kolečko dole je zkratka; jistá cesta je stránka Menu
      await p.evaluate(() => { location.hash = '#/menu'; }); v.kliku++; await p.waitForTimeout(450);
    }
    if (await vidim(`.nav-item[href="#/${id}"]`)) return klik(`.nav-item[href="#/${id}"]`);
    const sbal = p.locator('[data-act="nav-fold"][aria-expanded="false"]').filter({ visible: true });
    if (await sbal.count()) { await sbal.first().click(); v.kliku++; await p.waitForTimeout(300); if (await vidim(`.nav-item[href="#/${id}"]`)) return klik(`.nav-item[href="#/${id}"]`); }
    // stránka je záložka: zkus položky menu, dokud se neobjeví (člověk to najde napoprvé, počítá se 1 klik)
    const ids = await p.locator('.nav-item').filter({ visible: true }).evaluateAll(a => a.map(x => x.getAttribute('href')));
    for (const h of ids) {
      if (zar === 'telefon') { await p.evaluate(() => { location.hash = '#/menu'; }); await p.waitForTimeout(250); }
      await p.locator(`.nav-item[href="${h}"]`).filter({ visible: true }).first().click(); await p.waitForTimeout(350);
      if (await vidim('.page-tabs ' + odkaz)) { v.kliku++; return klik('.page-tabs ' + odkaz); }
    }
    throw new Error('v menu není cesta na ' + id);
  };
  try {
    await p.goto(BASE + '#/dnes'); await p.waitForSelector('#main h1', { timeout: 15000 }); await p.waitForTimeout(600);
    for (const k of c.kroky) {
      v.kde = k[0] + ' ' + k[1];
      if (k[0] === 'menu') await jdi(k[1]);
      else if (k[0] === 'napsat') { await p.locator(k[1]).filter({ visible: true }).first().fill(k[2], { timeout: 4000 }); await p.waitForTimeout(500); }
      else await klik(k[1]);
    }
    v.kde = 'na konci není vidět výsledek';
    await p.locator(c.konec).filter({ visible: true }).first().waitFor({ timeout: 4000 });
    if (c.bez && await p.locator(c.bez).filter({ visible: true }).count()) { v.kde = 'admin ho pošle do Clauda'; throw new Error(v.kde); }
    v.ok = true; v.kde = '';
  } catch (e) { v.chyba = String(e.message).split('\n')[0].slice(0, 140); }
  const m = await p.evaluate(() => { const el = document.querySelector('#main'); return { slov: (el?.innerText || '').split(/\s+/).filter(Boolean).length, obrazovek: +((el?.scrollHeight || 0) / innerHeight).toFixed(1), polozekMenu: document.querySelectorAll('.rail .nav-item, .menu-page .nav-item').length }; }).catch(() => ({}));
  Object.assign(v, m, { chybyStranky: chyby });
  await p.screenshot({ path: `${OUT}/${c.kdo}-${zar}-${CESTY.indexOf(c) + 1}.png` }).catch(() => {});
  await ctx.close(); vysledky.push(v);
}
const fronta = CESTY.flatMap(c => Object.keys(ZARIZENI).map(z => [c, z]));
await Promise.all(Array.from({ length: 6 }, async () => { while (fronta.length) await projdi(...fronta.shift()); }));
await browser.close();
vysledky.sort((a, b) => CESTY.findIndex(c => c.cil === a.cil) - CESTY.findIndex(c => c.cil === b.cil) || a.zar.localeCompare(b.zar));
fs.writeFileSync(`${OUT}/vysledky.json`, JSON.stringify(vysledky, null, 1));
const spatne = vysledky.filter(v => !v.ok || v.chybyStranky.length);
fs.writeFileSync(`${OUT}/report.md`, `# Testovací tým (${VER})\n\n${vysledky.length - vysledky.filter(v => !v.ok).length} z ${vysledky.length} cest došlo do cíle, kliknutí celkem ${vysledky.reduce((s, v) => s + v.kliku, 0)}\n\n| Kdo | Cíl | Zařízení | Došel | Kliků | Slov | Obrazovek | Kde to drhne |\n|---|---|---|---|---|---|---|---|\n${vysledky.map(v => `| ${v.kdo} | ${v.cil} | ${v.zar} | ${v.ok ? 'ano' : 'NE'} | ${v.kliku} | ${v.slov} | ${v.obrazovek} | ${v.kde} ${v.chybyStranky.join('; ')} |`).join('\n')}\n`);
console.log(fs.readFileSync(`${OUT}/report.md`, 'utf8'));
process.exit(spatne.length ? 1 : 0);
