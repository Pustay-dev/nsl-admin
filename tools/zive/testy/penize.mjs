// Peníze, Kalendář, Kukátko. Správné součty jsou spočítané ručně v data/20-penize.mjs (RUCNE), ne tímhle kódem.
import { readFileSync } from 'node:fs';
import { RUCNE, dnes, den, finance } from '../data/20-penize.mjs';

const text = (p, sel) => p.locator(sel).first().innerText().then(t => t.replace(/\u00a0/g, ' ').replace(/−/g, '-'));
const cislo = t => Number((String(t).replace(/[\u00a0\s]/g, '').replace(/−/g, '-').match(/-?\d+(,\d+)?/) || ['NaN'])[0].replace(',', '.'));
const kc = v => Math.sign(v) * Math.round(Math.abs(v)); // jak ho ukáže obrazovka
const NAZVY = ['orders', 'sales', 'refunds', 'ads', 'ai', 'prod', 'other', 'vat', 'company', 'margin'];
async function csv(p) {
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-act="csv"]')]);
  const [h, ...r] = readFileSync(await d.path(), 'utf8').replace(/^\uFEFF/, '').split('\n').map(x => x.split(';'));
  return { name: d.suggestedFilename(), rows: r.map(x => Object.fromEntries(h.map((k, i) => [k, x[i]]))) };
}
const secti = (rows, k) => Math.round(rows.reduce((a, r) => a + Number((r[k] || '0').replace(',', '.')), 0) * 100) / 100;
async function sedi({ page: p }, R, dni, { ok, eq }) {
  const pat = await p.locator('.fin-table tfoot td').allInnerTexts();
  NAZVY.forEach((k, i) => eq(cislo(pat[i + 1]), kc(k === 'refunds' ? -R[k] : R[k]), `řádek Celkem, ${k}`));
  for (const [el, k] of [['fin-trzby', 'sales'], ['fin-vratky', 'refunds'], ['fin-reklama', 'ads'], ['fin-ai', 'ai'], ['fin-vyroba', 'prod'], ['fin-vydaje', 'company'], ['fin-marze', 'margin']]) eq(cislo(await text(p, `[data-el="${el}"] .kpi-value`)), kc(k === 'refunds' ? -R[k] : R[k]), `karta ${k}`);
  // řádky tabulky: každý je zaokrouhlený, proto smí součet ujet nejvýš o půl koruny na den
  const radky = await p.locator('.fin-table tbody tr').evaluateAll(rs => rs.map(r => [...r.cells].map(c => c.innerText)));
  NAZVY.forEach((k, i) => { const s = radky.reduce((a, r) => a + (cislo(r[i + 1]) || 0), 0), ma = k === 'refunds' ? -R[k] : R[k]; ok(Math.abs(s - ma) <= dni / 2, `sloupec ${k}: řádky dají ${s}, má být ${ma}`); });
  // graf: tržby i zisk v bublinách sloupců
  const tipy = await p.locator('.fin-chart .col').evaluateAll(c => c.map(x => x.dataset.tip.replace(/−/g, '-'))); eq(tipy.length, dni, 'sloupců v grafu');
  for (const [k, re] of [['sales', /Tržby (.+?) Kč/], ['margin', /Zisk (.+?) Kč/], ['prod', /Tisk a doprava (.+?) Kč/]]) { const s = tipy.reduce((a, t) => a + cislo(t.replace(/\u00a0/g, ' ').match(re)[1]), 0); ok(Math.abs(s - R[k]) <= dni / 2, `graf ${k}: ${s}, má být ${R[k]}`); }
  const c = await csv(p); eq(c.rows.length, dni, 'řádků v CSV');
  for (const [col, k] of [['objednavky', 'orders'], ['trzby', 'sales'], ['reklama', 'ads'], ['ai', 'ai'], ['tisk_doprava', 'prod'], ['ostatni', 'other'], ['dph', 'vat'], ['firemni_vydaje', 'company'], ['zisk', 'margin']]) eq(secti(c.rows, col), R[k], `CSV ${col}`);
  eq(secti(c.rows, 'vratky'), -R.refunds, 'CSV vratky'); return c;
}
const obdobi = (p, k) => p.click(`[data-act="fin-preset"][data-arg="${k}"]`).then(() => p.waitForTimeout(150));

export const testy = {
  '7, 14 a 30 dní: karty, graf, tabulka a CSV dají ručně spočítaný součet': async ({ open, ok, eq }) => {
    const t = await open({ route: 'finance' }), p = t.page;
    await obdobi(p, 'd7'); await sedi(t, RUCNE.d7, 7, { ok, eq });
    await p.selectOption('.fin-more', 'd14'); await p.waitForTimeout(150); await sedi(t, RUCNE.d14, 14, { ok, eq });
    await obdobi(p, 'd30'); await sedi(t, RUCNE.d30, 30, { ok, eq });
  },
  'vlastní období psané do polí dá stejný součet jako stejně dlouhá předvolba': async ({ open, ok, eq }) => {
    const t = await open({ route: 'finance' }), p = t.page;
    await p.fill('[data-change="fin-from"]', den(dnes(), -6)); await p.waitForTimeout(1000);
    await sedi(t, RUCNE.d7, 7, { ok, eq });
    await p.fill('[data-change="fin-from"]', '2025-01-01'); await p.waitForTimeout(1000);
    eq(await p.inputValue('[data-change="fin-from"]'), '2026-10-12', 'datum před začátkem prodeje se má srovnat na první den s čísly');
  },
  'celé období: složené starší dny drží součet a jdou rozbalit': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone SE', route: 'finance' }), p = t.page, dni = finance().days.length, zisk = finance().days.reduce((a, d) => a + d.revenue - (d.ads || 0) - d.generation - d.printing - d.fees - d.vat - d.company, 0);
    const soucet = async () => (await p.locator('.fin-table tbody tr td:last-child').allInnerTexts()).reduce((a, x) => a + cislo(x), 0);
    ok(await p.locator('.fin-rest').count(), 'chybí řádek se staršími dny'); ok(Math.abs(await soucet() - zisk) < dni / 2, 'součet se složenými dny nesedí');
    const tydny = await p.locator('.fin-chart .col').evaluateAll(c => c.map(x => x.dataset.tip.match(/Zisk (.+?)\sKč/)[1])); ok(tydny.length <= 45 && Math.abs(tydny.reduce((a, x) => a + cislo(x), 0) - zisk) < dni / 2, 'graf po týdnech má jiný zisk než tabulka');
    ok(await p.locator('.fin-chart .bar.rev').first().evaluate(e => e.getBoundingClientRect().width >= 3), 'sloupce grafu nejsou na telefonu vidět');
    await p.click('[data-k="fin-all"]'); await p.waitForTimeout(150);
    eq(await p.locator('.fin-table tbody tr').count(), dni, 'po rozbalení všechny dny'); ok(Math.abs(await soucet() - zisk) < dni / 2, 'součet po rozbalení nesedí');
  },
  'chybějící vstup není nula: reklama, dnešek, kus bez ceny, vratka na cestě': async ({ open, ok }) => {
    const t = await open({ route: 'finance' }), p = t.page; await obdobi(p, 'd7');
    const r = await p.locator('.fin-table tbody tr').allInnerTexts();
    ok(/zatím není/.test(r[0]) && /zatím/.test(r[0]), 'dnešek není označený: ' + r[0]); ok(/chybí/.test(r[3]) && !/\t0.Kč\t100/.test(r[3]), 'den bez reklamy: ' + r[3]); ok(/čeká/.test(r[6]), 'vratka na cestě: ' + r[6]);
    await p.click('.fin-chybi summary'); const lede = await text(p, '.fin-chybi'); ok(/Co chybí \(4\)/.test(lede) && /Dnešek ještě běží/.test(lede) && /Chybí útrata za reklamu za 1 den/.test(lede) && /2 kusy nemají/.test(lede), 'úvod stránky mlčí: ' + lede);
    const c = await csv(p); ok(c.rows.at(-1).reklama === '' && c.rows.at(-4).reklama === '' && c.rows.at(-1).poznamka, 'CSV má za neznámou reklamu číslo');
    await obdobi(p, 'today'); ok(/zatím není/.test(await text(p, '[data-el="fin-reklama"] .kpi-value')), 'karta Reklama za dnešek má být „zatím není“');
  },
  'den před spuštěním Mety bez útraty se hlásí jako chybějící': async ({ open, ok }) => {
    const f = finance(); f.meta_ads_from = dnes(); // dřív se takový den tiše počítal jako 0 Kč
    const t = await open({ route: 'finance', rpc: { admin_finance_summary_v3: () => f } }); await obdobi(t.page, 'd7');
    await t.page.click('.fin-chybi summary'); ok(/Chybí útrata za reklamu za 1 den/.test(await text(t.page, '.fin-chybi')), 'chybějící den se tváří jako nula');
  },
  'klik kamkoli do řádku ukáže rozpis dne, který vyjde na haléř': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone SE', route: 'finance' }), p = t.page; await obdobi(p, 'd7');
    await p.locator('.fin-table tbody tr').nth(1).locator('td').last().click(); await p.waitForTimeout(100);
    const v = (await p.locator('.fin-det .fin-receipt dd').allInnerTexts()).map(cislo), sum = Math.round(v.slice(0, -1).reduce((a, x) => a + x, 0) * 100) / 100;
    eq(v.at(-1), 3779.55, 'zisk dne'); eq(sum, 3779.55, 'položky dohromady');
    ok(await p.locator('.fin-table tbody tr').nth(1).locator('td').last().evaluate(e => e.getBoundingClientRect().right <= innerWidth), 'Zisk je na telefonu mimo obrazovku');
    await p.locator('.fin-day-b').nth(1).click(); await p.waitForTimeout(100); eq(await p.locator('.fin-det').count(), 0, 'druhý klik zavře');
  },
  'výpadek: chyba má tlačítko, a když spadne jen obnova, stará čísla to přiznají': async ({ open, RpcError, ok }) => {
    let jede = false; const t = await open({ route: 'finance', rpc: { admin_finance_summary_v3: () => { if (!jede) throw new RpcError('REQUEST_FAILED'); return finance(); } } }), p = t.page;
    await p.waitForSelector('.fin-err [data-act="fin-retry"]', { timeout: 8000 }); jede = true; await p.click('.fin-err [data-act="fin-retry"]'); await p.waitForSelector('.fin-kpis .kpi-value');
    jede = false; await p.evaluate(() => { const d = Date.now; Date.now = () => d() + 90000; }); await obdobi(p, 'd7'); await p.waitForSelector('.fin-stale', { timeout: 4000 }); ok(/nepodařilo obnovit/.test(await text(p, '.fin-stale')));
  },
  'uložená čísla z minulých dnů přiznají, z kterého dne jsou': async ({ open, RpcError, ok }) => {
    let pada = false; const t = await open({ route: 'finance', rpc: { admin_finance_summary_v3: () => { if (pada) throw new RpcError('REQUEST_FAILED'); return finance(); } }, wait: 2600 }), p = t.page;
    const zestarle = await p.evaluate(async () => { const d = await new Promise((o, x) => { const r = indexedDB.open('atelier-cache-11', 1); r.onsuccess = () => o(r.result); r.onerror = () => x(r.error); }); let v, tx, s;
      for (let i = 0; i < 40 && !v; i++) { if (i) await new Promise(r => setTimeout(r, 200)); tx = d.transaction('r', 'readwrite'); s = tx.objectStore('r'); v = await new Promise(o => { const r = s.get('finance'); r.onsuccess = () => o(r.result); }); } if (!v) return null; v.at -= 3 * 864e5; s.put(v, 'finance'); await new Promise(o => { tx.oncomplete = o; }); d.close(); return new Date(v.at).getDate() + '. ' + (new Date(v.at).getMonth() + 1) + '.'; });
    ok(zestarle, 'čísla se do telefonu neuložila'); pada = true; await p.reload(); await p.waitForSelector('.fin-stale', { timeout: 8000 });
    const s = await text(p, '.fin-stale'); ok(s.includes('jsou z ' + zestarle), `chybí datum ${zestarle}: ${s}`);
  },
  'telefon: jedna věta s částkou, výhrady schované a sloupec Zisk vidět i na 320 px': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone SE', route: 'finance' }), p = t.page, lede = await text(p, '.lede');
    ok(/^Zisk po nákladech za .+ je .+ Kč \(.+ z tržeb\)\.$/.test(lede), 'úvod: ' + lede); ok(!await p.locator('.fin-chybi li').first().isVisible(), 'výhrady mají být schované');
    const w = await p.evaluate(() => { const b = document.querySelector('.fin-table').closest('.table-wrap'); return [b.scrollWidth, b.clientWidth, innerWidth]; }); eq(w[2], 320); ok(w[0] <= w[1], `tabulka je širší než obrazovka: ${w}`);
    await p.click('.fin-chybi summary'); await obdobi(p, 'd7'); ok(await p.locator('.fin-chybi li').first().isVisible(), 'rozbalené se po překreslení zavřelo');
    ok(!/AIPA/.test(await text(p, '.finance')) && /na objednávku · odhad/.test(await text(p, '[data-el="fin-ai"]')), 'karta AI');
  },
  'nejlepší den není ten, kterému chybí cena tisku nebo reklama; Kapitál říká, jaký zisk ukazuje': async ({ open, ok }) => {
    const t = await open({ route: 'dnes' }), p = t.page; await p.waitForSelector('[data-act="zisk-range"][data-arg="d30"]', { timeout: 8000 }); await p.click('[data-act="zisk-range"][data-arg="d30"]'); await p.waitForTimeout(200);
    const s = await text(p, '[data-el="graf-zisku"] .meta'); ok(/nejlepší den .* 4 680 Kč/.test(s), s); // 4 770 má dva kusy bez ceny, 6 700 nemá reklamu
    ok(/Zisk po firemních výdajích/.test(await text(p, '.proj-profit')), 'Kapitál: ' + await text(p, '.proj-profit'));
  },
  'DPH a firemní výdaj: den jde přepočítat a karty říkají, co je s DPH': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone SE', route: 'finance' }), p = t.page; await obdobi(p, 'd7');
    await p.locator('.fin-table tbody tr').nth(4).locator('td').last().click(); await p.waitForTimeout(100);
    const v = (await p.locator('.fin-det .fin-receipt dd').allInnerTexts()).map(cislo), r = await text(p, '.fin-det .fin-receipt');
    eq(v.at(-1), 2952, 'zisk dne'); eq(Math.round(v.slice(0, -1).reduce((a, x) => a + x, 0) * 100) / 100, 2952, 'položky dohromady');
    ok(/DPH ze Slovenska/.test(r) && /DPH ze zisku/.test(r) && /Firemní výdaje/.test(r) && /Meta, s DPH 21 %/.test(r), r);
    ok(/slovenské tržby 2 420 Kč/.test(await text(p, '[data-el="fin-dph"]')) && /s DPH 21 %/.test(await text(p, '[data-el="fin-ai"]')), 'karty');
  },
  'firemní výdaj z Peněz: dvojklik zapíše jednou jako výdaj Firmy a zisk se načte znovu': async ({ open, ok, eq }) => {
    for (const device of ['iPhone SE', undefined]) {
      const t = await open({ device, route: 'finance', delay: { admin_team_entry_save: 300 } }), p = t.page, kolik = n => t.calls.filter(c => c.name === n).length;
      await p.waitForSelector('[data-el="firemni-vydaje"] .cap-entry'); ok(/celkem 8 690,?5?0? ?Kč|celkem 8 691 Kč/.test(await text(p, '[data-el="firemni-vydaje"] .meta')), 'součet: ' + await text(p, '[data-el="firemni-vydaje"] .meta'));
      const pred = kolik('admin_finance_summary_v3'); await p.click('[data-el="firemni-vydaje"] [data-act="cap-new-co"]'); await p.fill('.cap-form [name=title]', 'Účetní'); await p.fill('.cap-form [name=amount]', '1 210');
      await p.evaluate(() => { const f = document.querySelector('.cap-form'); f.requestSubmit(); f.requestSubmit(); }); await p.waitForFunction(() => !document.querySelector('.cap-form'), null, { timeout: 8000 }); await p.waitForTimeout(700);
      const z = t.calls.filter(c => c.name === 'admin_team_entry_save'); eq(z.length, 1, 'zápisů'); ok(kolik('admin_finance_summary_v3') > pred, 'zisk se nenačetl znovu'); ok(/Účetní/.test(await text(p, '[data-el="firemni-vydaje"]')), 'výdaj není v seznamu');
      ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'stránka přetéká do strany');
    }
  },
  'odkaz ze serveru v kalendáři vede jen na https': async ({ open, eq, ok }) => {
    const { rpc } = await import('../data/20-penize.mjs'); let i = 0;
    const t = await open({ route: 'kalendar', rpc: { admin_provoz_kalendar: (a, c) => { const r = structuredClone(rpc.admin_provoz_kalendar(a, c)); i = 0; r.radky.forEach(x => { x.zdroj_url = i++ ? 'javascript:window.__js=1' : 'https://gls.example/'; }); return r; } } });
    eq(await t.page.locator('.kal a[href^="javascript"]').count(), 0); ok(await t.page.locator('.kal a[href="https://gls.example/"]').count() <= 1);
  },
  'přepínací číslice po zaseknutí stránky skončí na správném čísle': async ({ open, eq }) => {
    const t = await open({ route: 'finance', context: { reducedMotion: 'no-preference' }, wait: 2500 }), p = t.page;
    await p.evaluate(() => new Promise(res => { document.querySelector('[data-act="fin-preset"][data-arg="d7"]').click(); requestAnimationFrame(() => requestAnimationFrame(() => { const e = performance.now() + 2500; while (performance.now() < e); res(); })); }));
    await p.waitForTimeout(400); eq(cislo(await p.locator('[data-el="fin-marze"] .flap').innerText()), kc(RUCNE.d7.margin), 'na kartě zůstala rozjetá číslice');
  },
  'kapitál: dvojklik zapíše jednou, „2 500,-“ je 2 500 Kč, chyba nechá text': async ({ open, RpcError, ok, eq }) => {
    let pada = true; const zapsano = [];
    const t = await open({ route: 'dnes', delay: { admin_team_entry_save: 400 }, rpc: { admin_team_entry_save: a => { if (pada) throw new RpcError('CAPITAL_DATE_INVALID'); zapsano.push(a); return { id: 'x' }; } } }), p = t.page;
    await p.click('[data-act="cap-new"]'); await p.fill('.cap-form [name=title]', 'Plátna'); await p.fill('.cap-form [name=amount]', '2 500,-');
    const odesli = () => p.evaluate(() => { const f = document.querySelector('.cap-form'); f.requestSubmit(); f.requestSubmit(); });
    await odesli(); await p.waitForSelector('#toasts .toast.warn', { timeout: 8000 }); eq(await p.inputValue('.cap-form [name=title]'), 'Plátna', 'po chybě zmizel text'); ok(/Datum/.test(await text(p, '#toasts')), 'chyba bez vysvětlení');
    pada = false; await odesli(); await p.waitForFunction(() => !document.querySelector('.cap-form'), null, { timeout: 8000 }); await p.waitForTimeout(500); eq(zapsano.length, 1, 'zápisů'); eq(zapsano[0].p_amount, 2500, 'částka');
  },
  'kalendář: klik na den ukáže proč a jde z něj zapsat výjimka': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone SE', route: 'kalendar', delay: { admin_provoz_save: 300 } }), p = t.page, kdy = den(dnes(), 2);
    await p.click(`[data-act="kal-day"][data-arg="GLSCZ|${kdy}"]`); await p.waitForTimeout(100); ok(/běžného týdne/.test(await text(p, '.kal-info')), 'nevysvětlil se důvod');
    await p.click('.kal-info [data-act="kal-new"]'); eq(await p.inputValue('.kal-dlg [name=od]'), kdy, 'datum se nepřeneslo'); await p.fill('.kal-dlg [name=zdroj]', 'GLS, telefon');
    await p.evaluate(() => { const f = document.querySelector('.kal-dlg'); f.requestSubmit(); f.requestSubmit(); }); await p.waitForTimeout(900);
    eq(t.calls.filter(c => c.name === 'admin_provoz_save').length, 1, 'dvojklik uložil víckrát'); ok(/nejede/.test(await p.getAttribute(`[data-arg="GLSCZ|${kdy}"].kal-d`, 'class')), 'den se nezměnil');
  },
  'kalendář: rozepsané přežije zavření i zrušené mazání, chyba ho nechá': async ({ open, RpcError, ok, eq }) => {
    const t = await open({ route: 'kalendar', rpc: { admin_provoz_save: () => { throw new RpcError('PROVOZ_OVERLAP'); } } }), p = t.page;
    await p.click('[data-k="kal-edit-2"]'); await p.fill('.kal-dlg [name=poznamka]', 'Rozepsaná věta'); await p.click('.kal-dlg [data-act="kal-del"]'); await p.waitForTimeout(100); await p.click('.layer-back', { position: { x: 5, y: 5 } }); await p.waitForTimeout(100);
    eq(await p.inputValue('.kal-dlg [name=poznamka]'), 'Rozepsaná věta', 'po zrušeném mazání'); eq(t.calls.filter(c => c.name === 'admin_provoz_remove').length, 0, 'smazalo se bez souhlasu');
    await p.click('.kal-dlg [type=submit]'); await p.waitForTimeout(300); ok(/už záznam je/.test(await text(p, '#toasts'))); eq(await p.inputValue('.kal-dlg [name=poznamka]'), 'Rozepsaná věta', 'po chybě');
    await p.click('.layer-back', { position: { x: 5, y: 5 } }); await p.waitForTimeout(100); await p.click('[data-k="kal-edit-2"]'); eq(await p.inputValue('.kal-dlg [name=poznamka]'), 'Rozepsaná věta', 'po zavření vedle');
  },
  'Obnovit v kalendáři a v Kukátku vždycky odpoví': async ({ open, ok }) => {
    const t = await open({ route: 'kalendar' }), p = t.page; await p.click('[data-act="kal-reload"]'); await p.waitForTimeout(400); ok(/aktuální/.test(await text(p, '#toasts')), 'kalendář mlčí');
    await t.go('kukatko'); await p.click('[data-act="kk-reload"]'); await p.waitForTimeout(500); ok(/čísla|Čísla/.test(await text(p, '#toasts')), 'Kukátko mlčí'); ok(await p.locator('.kk-big-n').count() === 5, 'čísla při obnově zmizela');
  },
  'Kukátko: košík se poměřuje s portréty a změna filtru stránku nevyprázdní': async ({ open, ok }) => {
    const t = await open({ route: 'kukatko', delay: { admin_kukatko_cached: 500 }, wait: 1500 }), p = t.page, kos = await p.locator('.kk-fun-row').nth(4).innerText();
    ok(/[^\d]33,3/.test(kos), 'košík 400 z 1 200 portrétů má být 33,3 %: ' + kos); ok(await p.locator('.kk-fun-row .kk-bar').first().evaluate(e => e.offsetHeight > 0 && e.offsetWidth > 100), 'pruhy cesty zákazníka nejsou vidět');
    await p.click('[data-act="kk-range"][data-arg="7"]'); await p.waitForTimeout(150); ok(await p.locator('.kk-big-n').count() === 5, 'při načítání stránka zmizela'); await p.waitForTimeout(700); ok(await p.locator('.kk-col-bar').count() === 7, 'graf nemá 7 dní');
  },
};
