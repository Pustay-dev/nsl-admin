// Tisk, Zásilky, Mini zdarma. Hlavní: nic neodejde dvakrát, po nejasné odpovědi se ověřuje a neopakuje, odejde přesně to, co je vidět.
import { rpc as zaklad } from '../data/20-tisk.mjs';
import { items as polozky } from '../data/10-objednavky.mjs';
const pocet = (t, n) => t.calls.filter(c => c.name === n).length, posledni = (t, n) => t.calls.filter(c => c.name === n).at(-1);
const run = t => t.calls.filter(c => c.name === 'mge-handoff' && c.args.action === 'run').length;
const vyber = async (t, n) => { for (let i = 0; i < n; i++) { await t.page.locator('[data-change="tisk-sel"]:not(:checked):not([disabled]) + .box').first().click(); await t.page.waitForTimeout(60); } };
const text = async (t, s) => (await t.page.locator(s).innerText()).replace(/\s+/g, ' ');
const okno = '[data-el="tisk-potvrzeni"]', vysl = '[data-el="tisk-vysledek"]', ANO = '[data-act="tisk-ano"]', POSLAT = '[data-act="tisk-send"]';
const potvrdit = async t => { await t.page.waitForSelector(ANO); await t.page.waitForTimeout(650); await t.page.click(ANO); };

const odeslat = async t => { await t.page.click(POSLAT); await potvrdit(t); };
// Odpověď na odeslání se ztratí cestou. zarad = server ji přitom stihl zpracovat. (Chyba P0001 ze serveru je naopak jasné „ne“.)
const ztrata = async (t, zarad) => { const n = { pokusu: 0 }; await t.page.route('**/rpc/admin_mge_enqueue', r => { if (r.request().method() !== 'POST') return r.fallback(); n.pokusu++; if (zarad) zaklad.admin_mge_enqueue(r.request().postDataJSON(), { state: t.state }); return r.abort(); }); return n; };
const starDotisk = c => (a, ctx) => { const o = structuredClone(zaklad.admin_mge_overview(a, ctx)); if (c.id) o.orders.push({ ...o.orders.find(x => x.status === 'submitted'), id: 'stara', order: c.id, name: c.name, created_at: new Date(Date.now() - 5 * 864e5).toISOString() }); return o; };
const hlasky = t => t.page.evaluate(() => { window.__t = []; new MutationObserver(() => { const x = document.getElementById('toasts').innerText.trim(); if (x) window.__t.push(x); }).observe(document.getElementById('toasts'), { childList: true, subtree: true }); });

export const testy = {
  'zásilky: měsíc staré bez čísla GLS nezakryjí čerstvé potíže': async ({ open, eq, ok }) => {
    const stary = (x, n, dni) => ({ ...x, id: '99' + n, name: '#10' + n, numbers: [], items_no_gls: 1, status: null, delivered_at: null, in_transit_at: null, event_at: null, hold: false, submitted_at: new Date(Date.now() - dni * 864e5).toISOString() });
    const t = await open({ route: 'gls', rpc: { admin_gls_board: (a, c) => { const b = structuredClone(zaklad.admin_gls_board(a, c)); const x = b.rows[0]; b.rows.unshift(stary(x, 33, 30), stary(x, 34, 29)); return b; } } });
    await t.page.waitForSelector('[data-el="gls-radek"]'); const r = await t.page.locator('[data-el="gls-radek"]').allInnerTexts();
    ok(r.length > 2, 'málo řádků'); ok(!/#1033|#1034/.test(r[0]), 'nahoře je měsíc stará'); ok(/#1034/.test(r.at(-1)), 'staré nejsou na konci'); await t.close();
  },
  'dvojklik ani držený Enter várku neodešle, jedno potvrzení ji pošle jednou': async ({ open, eq, ok }) => {
    const t = await open({ route: 'tisk', delay: { admin_mge_enqueue: 500 } });
    await vyber(t, 2);
    await t.page.focus(POSLAT);
    for (let i = 0; i < 12; i++) { await t.page.keyboard.press('Enter'); await t.page.waitForTimeout(40); }
    await t.page.waitForSelector(okno); eq(pocet(t, 'admin_mge_enqueue'), 0, 'držený Enter odeslal'); await t.page.keyboard.press('Escape');
    // druhý klik z dvojkliku dopadne na tlačítko v okně, které se pod prstem právě otevřelo
    await t.page.evaluate(([a, b]) => { document.querySelector(a).click(); const h = setInterval(() => { const x = document.querySelector(b); if (x) { clearInterval(h); x.click(); x.click(); } }, 5); }, [POSLAT, ANO]);
    await t.page.waitForSelector(okno); await t.page.waitForTimeout(150); eq(pocet(t, 'admin_mge_enqueue'), 0, 'dvojklik odeslal');
    await t.page.waitForTimeout(650); await t.page.evaluate(s => { const b = document.querySelector(s); b.click(); b.click(); b.click(); }, ANO);
    await t.page.waitForSelector(vysl); eq(pocet(t, 'admin_mge_enqueue'), 1, 'počet odeslání');
    ok(/2 z 2/.test(await text(t, vysl)), 'výsledek ukazuje 2 z 2');
  },
  'součet v liště a v okně je přesně to, co odejde, i když část výběru schová hledání': async ({ open, eq, ok }) => {
    const t = await open({ route: 'tisk' });
    await t.page.click('[data-act="tisk-all"]');
    const n = Object.keys(await t.page.evaluate(() => JSON.parse(sessionStorage.getItem('atelier.tisk.vyber')))).length;
    await t.page.fill('[data-k="tisk-q"]', '3490'); await t.page.waitForTimeout(200);
    const lista = await text(t, '[data-el="tisk-soucet"]');
    ok(new RegExp(`${n}\\sobjednávek`).test(lista) && new RegExp(`${n - 1} z nich schovává hledání`).test(lista), lista);
    await t.page.click(POSLAT); await t.page.waitForSelector(okno);
    eq(await t.page.locator(okno + ' .tisk-v-l li').count(), n, 'řádků v okně');
    const videt = (await t.page.locator(okno + ' .tisk-v-l b').allInnerTexts()).map(x => x.trim()).sort();
    await potvrdit(t); await t.page.waitForSelector(vysl);
    const poslano = posledni(t, 'admin_mge_enqueue').args.p_orders.map(id => t.state.mgeReady.find(x => x.id === id).name).sort();
    eq(poslano, videt, 'odesláno');
  },
  'odpověď se ztratila, ale server várku zařadil: nic se neopakuje a řekne se, že je u tiskárny': async ({ open, eq, ok }) => {
    const t = await open({ route: 'tisk' }), n = await ztrata(t, true);
    await vyber(t, 2); await odeslat(t);
    await t.page.waitForSelector(vysl); const x = await text(t, vysl);
    ok(/je 2 z 2/.test(x) && /Znovu je neposílejte/.test(x), x); eq(n.pokusu, 1, 'pokusů');
    eq(await t.page.evaluate(() => sessionStorage.getItem('atelier.tisk.vyber')), '{}', 'výběr');
  },
  'výpadek sítě: nic neodešlo, výběr zůstal a neopakuje se samo': async ({ open, eq, ok }) => {
    const t = await open({ route: 'tisk' }); let pokusu = 0;
    await t.page.route('**/rpc/admin_mge_enqueue', r => { if (r.request().method() === 'POST') pokusu++; return r.abort(); });
    await vyber(t, 3); await t.page.click(POSLAT); await potvrdit(t);
    await t.page.waitForSelector(vysl, { timeout: 15000 }); const x = await text(t, vysl);
    ok(/Neodešlo nic/.test(x), x); ok(/Odeslat 3/.test((await text(t, POSLAT)).replace(/\s/g, ' ')), 'výběr zmizel');
    await t.page.waitForTimeout(1500); eq(pokusu, 1, 'pokusů'); eq(run(t), 0, 'pumpa');
  },
  'když nejde ani ověřit, odesílání se zamkne; odemkne ho ověření, Obnovit stav, nebo po druhém nezdaru člověk': async ({ open, eq, ok, RpcError }) => {
    for (const jak of ['overit', 'sync', 'odemknout']) {
      let pada = false;
      const t = await open({ route: 'tisk', rpc: { admin_mge_overview: (a, c) => { if (pada) throw new RpcError('connection lost'); return zaklad.admin_mge_overview(a, c); } } }), n = await ztrata(t, jak !== 'odemknout');
      await vyber(t, 1); await t.page.click(POSLAT); await t.page.waitForSelector(ANO); pada = true; await potvrdit(t);
      await t.page.waitForSelector('[data-act="tisk-overit"]', { timeout: 15000 });
      ok(await t.page.locator(POSLAT).isDisabled(), 'odeslat jde i při nejasném stavu'); eq(await t.page.locator('[data-act="tisk-odemknout"]').count(), 0, 'odemknout hned napoprvé');
      if (jak === 'odemknout') {
        await t.page.click('[data-act="tisk-overit"]'); await t.page.click('[data-act="tisk-odemknout"]'); await t.page.waitForSelector(ANO);
        ok(/Můžou už být u tiskárny/.test(await text(t, '.tisk-okno')) && /dvakrát/.test(await text(t, '.tisk-okno')), 'okno neřeklo, co se může stát');
        await t.page.keyboard.press('Escape'); await t.page.waitForTimeout(150); ok(await t.page.locator(POSLAT).isDisabled(), 'zrušené okno odemklo');
        await t.page.click('[data-act="tisk-odemknout"]'); await potvrdit(t); await t.page.waitForTimeout(200); ok(await t.page.locator(POSLAT).isEnabled(), 'zůstalo zamčené');
      } else {
        pada = false; await t.page.click(`[data-act="tisk-${jak}"]`); await t.page.waitForSelector(vysl + '.is-ok');
        ok(/je 1 z 1/.test(await text(t, vysl)), 'po ověření');
      }
      eq(n.pokusu, 1, 'odeslání'); await t.close();
    }
  },
  'jasné odmítnutí: řekne důvod, výběr nechá, nezamkne a starý řádek dotisku nevydává za odeslaný': async ({ open, eq, ok, RpcError }) => {
    const c = {}, t = await open({ route: 'tisk', rpc: { admin_mge_overview: starDotisk(c), admin_mge_enqueue: () => { throw new RpcError('ADMIN_ROLE_INSUFFICIENT'); } } });
    Object.assign(c, t.state.mgeReady.find(x => x.printed)); await t.page.locator(`[data-k="tisk-sel-${c.id}"] + .box`).click();
    await odeslat(t); await t.page.waitForSelector(vysl); const x = await text(t, vysl);
    ok(/Neodešlo nic/.test(x) && /role editor/.test(x) && !/poslat znovu|ve frontě tiskárny je/i.test(x), x);
    ok((await t.page.evaluate(() => sessionStorage.getItem('atelier.tisk.vyber'))).includes(c.id), 'výběr zmizel'); ok(await t.page.locator(POSLAT).isEnabled(), 'zamčeno'); eq(run(t), 0, 'pumpa');
  },
  'ztracená odpověď u dotisku: starý řádek ve frontě se nepočítá jako odeslaný': async ({ open, eq, ok }) => {
    const c = {}, t = await open({ route: 'tisk', rpc: { admin_mge_overview: starDotisk(c) } }); await ztrata(t, false);
    Object.assign(c, t.state.mgeReady.find(x => x.printed)); await t.page.locator(`[data-k="tisk-sel-${c.id}"] + .box`).click();
    await odeslat(t); await t.page.waitForSelector(vysl, { timeout: 15000 }); ok(/Neodešlo nic/.test(await text(t, vysl)), await text(t, vysl)); eq(run(t), 0, 'pumpa');
  },
  'výsledek je vidět: telefon k němu dojede, na jiné stránce ho řekne hláška (i částečné odmítnutí a „ke kontrole“)': async ({ open, ok }) => {
    const t = await open({ device: 'iPhone SE', route: 'tisk' }); await t.page.click('[data-act="tisk-all"]'); await t.page.evaluate(() => scrollTo(0, 2500)); await t.page.waitForTimeout(150);
    await odeslat(t); await t.page.waitForSelector(vysl); await t.page.waitForTimeout(700);
    const b = await t.page.locator(vysl).boundingBox(); ok(b.y >= 50 && b.y < 300, 'výsledek mimo obrazovku: ' + JSON.stringify(b)); await t.close();
    for (const [jak, ceka] of [['cast', /1 z 2/], ['kontrola', /Ke kontrole: 1/], ['nevime', /Nevíme, jestli objednávky odešly/]]) {
      let pada = false, jednou = true;
      const u = await open({ route: 'tisk', delay: { admin_mge_enqueue: 900, admin_mge_overview: jak === 'nevime' ? 500 : 0 },
        rpc: { admin_mge_overview: (a, c) => { if (pada) throw new Error('x'); return zaklad.admin_mge_overview(a, c); },
          ...(jak === 'cast' && { admin_mge_enqueue: (a, c) => { const r = zaklad.admin_mge_enqueue({ ...a, p_orders: a.p_orders.slice(0, 1) }, c); r.orders.push({ order: a.p_orders[1], name: '#X', status: 'skipped', reasons: ['neúplná adresa'] }); return r; } }) },
        fn: jak === 'kontrola' ? { 'mge-handoff': b => (b.action === 'run' && jednou ? ((jednou = false), { enabled: true, results: [{ result: 'needs_review' }] }) : { enabled: true, results: [] }) } : {} });
      await hlasky(u); if (jak === 'nevime') await ztrata(u, false); await vyber(u, 2); await u.page.click(POSLAT); await u.page.waitForSelector(ANO); pada = jak === 'nevime'; await potvrdit(u);
      await u.go('dnes', 100); await u.page.waitForFunction(r => window.__t.some(x => new RegExp(r).test(x)), ceka.source, { timeout: 9000 }).catch(() => {});
      const h = await u.page.evaluate(() => window.__t); u.errors.length = jak === 'nevime' ? 0 : u.errors.length; ok(h.some(x => ceka.test(x)), jak + ': ' + JSON.stringify(h)); await u.close();
    }
  },
  'kdo během ověřování odejde, tomu se okno jinde neotevře; co mezitím odškrtne, neodejde': async ({ open, eq, ok }) => {
    const t = await open({ route: 'tisk', delay: { admin_mge_ready: 1200 }, wait: 2300 }); await vyber(t, 3);
    await t.page.click(POSLAT); await t.page.waitForTimeout(150); await t.go('dnes', 1900);
    eq(await t.page.locator('.tisk-okno').count(), 0, 'okno nad Dnes'); ok(/Nic se neodeslalo/.test(await text(t, '#toasts')), await text(t, '#toasts'));
    await t.go('tisk', 1500); await t.page.click(POSLAT); await t.page.waitForTimeout(150);
    const id = await t.page.locator('[data-change="tisk-sel"]:checked').first().getAttribute('data-arg'); await t.page.locator(`[data-k="tisk-sel-${id}"] + .box`).click();
    await potvrdit(t); await t.page.waitForSelector(vysl); const a = posledni(t, 'admin_mge_enqueue').args.p_orders; eq(a.length, 2, 'odešlo'); ok(!a.includes(id), 'odešla odškrtnutá');
  },
  'okno vypíše zvlášť, co ještě nikdo nezkontroloval; když se to nezjistí, přizná to': async ({ open, eq, ok, RpcError }) => {
    let pada = false; const s = (a, c) => { if (pada) throw new RpcError('X_Y_ERROR'); return polozky(c.state); };
    const t = await open({ route: 'tisk', rpc: { admin_orders_with_fulfilment: s, admin_orders_fast: s } }); await t.page.click('[data-act="tisk-all"]');
    const ids = Object.keys(await t.page.evaluate(() => JSON.parse(sessionStorage.getItem('atelier.tisk.vyber')))), ceka = ids.filter(id => polozky(t.state).some(i => i.shopify_order_id === id && i.qc === 'pending')).length;
    ok(ceka > 0 && ceka < ids.length, 'data nezkoušejí obojí'); await t.page.click(POSLAT); await t.page.waitForSelector(okno); const x = await text(t, okno);
    ok(new RegExp(`${ceka}\\sobjednávek ještě nikdo nezkontroloval`).test(x) && /Bez upozornění/.test(x) && !/V pořádku/.test(x), x); eq(await t.page.locator('[data-el="tisk-nezkontrolovane"] li').count(), ceka, 'řádků');
    await t.page.keyboard.press('Escape'); pada = true; await t.page.waitForTimeout(3100); await t.page.click(POSLAT); await t.page.waitForSelector(okno); ok(/Nepodařilo se zjistit, jestli portréty/.test(await text(t, okno)), await text(t, okno));
  },
  'telefon: při nejasném výsledku je „Ověřit, co odešlo“ pod prstem a číslo GLS má 44 px': async ({ open, eq, ok }) => {
    let pada = false; const t = await open({ device: 'iPhone SE', route: 'tisk' }); await ztrata(t, false);
    await t.page.route('**/rpc/admin_mge_overview', r => (pada && r.request().method() === 'POST' ? r.abort() : r.fallback()));
    await vyber(t, 1); await t.page.click(POSLAT); await t.page.waitForSelector(ANO); pada = true; await potvrdit(t); await t.page.waitForSelector('[data-act="tisk-overit"]', { timeout: 15000 }); await t.page.waitForTimeout(400);
    ok(await t.page.evaluate(() => { const e = document.querySelector('[data-act="tisk-overit"]'), b = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }), 'tlačítko je zakryté');
    eq(await t.page.locator(POSLAT).isVisible(), false, 'plovoucí Odeslat'); await t.go('gls'); ok((await t.page.locator('.gls-num').first().boundingBox()).height >= 44, 'číslo GLS');
  },
  'výběr přežije obnovení dat i nové načtení stránky': async ({ open, eq, ok }) => {
    const t = await open({ route: 'tisk' }); await vyber(t, 3);
    t.state.mgeReady.push({ ...t.state.mgeReady[0], id: 'novy', name: '#9999', num: 9999 });
    await t.page.click('[data-act="tisk-sync"]'); await t.page.waitForTimeout(700);
    ok(await t.page.locator('text=#9999').count(), 'nová data nedorazila');
    eq(await t.page.locator('[data-change="tisk-sel"]:checked').count(), 3, 'po obnovení');
    await t.page.reload(); await t.page.waitForSelector('[data-el="tisk-soucet"]');
    eq(await t.page.locator('[data-change="tisk-sel"]:checked').count(), 3, 'po načtení');
  },
  'co mezitím poslal kolega, v okně není a neodešle se; pozdější změna se nevynutí': async ({ open, eq, ok }) => {
    const t = await open({ route: 'tisk' }); await vyber(t, 3);
    const ids = Object.keys(await t.page.evaluate(() => JSON.parse(sessionStorage.getItem('atelier.tisk.vyber'))));
    zaklad.admin_mge_enqueue({ p_orders: [ids[0]], p_force: [] }, { state: t.state });
    await t.page.click(POSLAT); await t.page.waitForSelector(okno);
    ok(/asi ji někdo poslal/.test(await text(t, okno)), 'okno mlčí o zmizelé'); eq(await t.page.locator(okno + ' .tisk-v-l li').count(), 2);
    const x = t.state.mgeReady.find(r => r.id === ids[1]); x.soft = ['zákazník psal mail']; x.reasons = ['zákazník psal mail'];
    await potvrdit(t); await t.page.waitForSelector(vysl);
    const a = posledni(t, 'admin_mge_enqueue').args; eq(a.p_orders.includes(ids[0]), false, 'poslal i kolegovu'); eq(a.p_force.includes(ids[1]), false, 'vynutil neviděné');
    ok(/1 z 2/.test(await text(t, vysl)) && (await text(t, vysl)).includes(x.name), 'výsledek neřekl, co neodešlo');
  },
  'odeslání počká na právě zaškrtnutý Expres; když se neuloží, zaškrtnutí se vrátí': async ({ open, eq, ok, RpcError }) => {
    let pada = false;
    const t = await open({ route: 'tisk', delay: { admin_mge_set_urgent: 700 }, rpc: { admin_mge_set_urgent: (a, c) => { if (pada) throw new RpcError('ADMIN_ROLE_INSUFFICIENT'); return zaklad.admin_mge_set_urgent(a, c); } } });
    const id = await t.page.locator('tr:has([data-change="tisk-urg"]:not(:checked)):has([data-change="tisk-sel"]:not([disabled])) [data-change="tisk-urg"]').first().getAttribute('data-arg');
    await t.page.locator(`[data-k="tisk-sel-${id}"] + .box`).click(); await t.page.locator(`[data-k="tisk-urg-${id}"] + .box`).click();
    await t.page.click(POSLAT); await t.page.waitForSelector(okno); ok(/1×\sexpres/.test(await text(t, okno)), await text(t, okno));
    await potvrdit(t); await t.page.waitForSelector(vysl); eq(t.state.mgeOrders.find(x => x.order === id).manufacturing, 'EXP', 'výroba');
    pada = true; await t.page.click('[data-k="tisk-v-ready"]');
    const b = t.page.locator('[data-change="tisk-urg"]:not(:checked)').first(), k = await b.getAttribute('data-k');
    await t.page.locator(`[data-k="${k}"] + .box`).click(); await t.page.waitForTimeout(1300);
    eq(await t.page.locator(`[data-k="${k}"]`).isChecked(), false, 'zaškrtnutí po chybě');
  },
  'nejasná odpověď tiskárny: vrátit jde až po ověření, zkusit znovu proběhne jednou': async ({ open, eq, ok }) => {
    const t = await open({ route: 'tisk', delay: { admin_mge_resolve: 400 } });
    await t.page.click('[data-k="tisk-v-kontrola"]'); const r = t.page.locator('tr.is-kon').first();
    ok(/neodpověděla jasně/.test(await r.innerText()), await r.innerText());
    await r.locator('[data-act="tisk-drop"]').click(); await t.page.waitForTimeout(650);
    ok(await t.page.locator(ANO).isDisabled(), 'vrátit jde bez ověření'); await t.page.click('.tisk-overit'); ok(await t.page.locator(ANO).isEnabled(), 'po ověření má jít');
    await t.page.keyboard.press('Escape'); eq(pocet(t, 'admin_mge_resolve'), 0, 'zrušené okno zapsalo');
    await r.locator('[data-act="tisk-requeue"]').click(); await potvrdit(t); await t.page.waitForTimeout(100);
    ok(await r.locator('[data-act="tisk-requeue"]').isDisabled(), 'tlačítko během zápisu'); await t.page.waitForTimeout(900);
    eq(pocet(t, 'admin_mge_resolve'), 1); eq(posledni(t, 'admin_mge_resolve').args.p_action, 'requeue');
  },
  'iPhone SE: dlouhé jméno neroztáhne stránku a tlačítko Odeslat je vidět': async ({ open, eq, ok }) => {
    const t = await open({ device: 'iPhone SE', route: 'tisk' }); await t.page.click('[data-act="tisk-all"]'); await t.page.waitForTimeout(300);
    eq(await t.page.evaluate(() => innerWidth), 320, 'šířka stránky'); const b = await t.page.locator(POSLAT).boundingBox();
    ok(b.x >= 0 && b.x + b.width <= 320 && b.y + b.height <= 568, JSON.stringify(b));
    await t.go('gls'); eq(await t.page.evaluate(() => innerWidth), 320, 'zásilky');
  },
  'zásilky: nejdřív to, co vázne, s důvodem; hledání najde i doručené': async ({ open, ok }) => {
    const t = await open({ route: 'gls' }); const r = t.page.locator('[data-el="gls-radek"]');
    ok(await r.first().locator('.gls-proc b').count(), 'chybí důvod'); ok(!/Doručeno$/m.test(await r.first().innerText()), 'první je doručená');
    const x = t.state.gls.rows.find(z => z.status === 'DELIVERED' && z.name); await t.page.fill('[data-k="gls-q"]', x.name); await t.page.waitForTimeout(200);
    ok((await r.first().innerText()).includes(x.name), 'hledání doručenou nenašlo');
  },
  'problém se zásilkou: výpadek nesmaže poznámku a opakování nezaloží druhý řádek': async ({ open, eq, ok, RpcError }) => {
    let pada = true;
    const t = await open({ route: 'gls', rpc: { admin_urgent_ship: (a, c) => { if (pada) throw new RpcError('connection lost'); return zaklad.admin_urgent_ship(a, c); }, admin_urgent_save: (a, c) => { if (pada && a.p_id === 41) throw new RpcError('connection lost'); if (pada && String(a.p_id) === '41') throw new RpcError('connection lost'); return zaklad.admin_urgent_save(a, c); } } });
    await t.page.click('[data-arg="problemy"]'); await t.page.waitForTimeout(300);
    await t.page.fill('[data-k="urg-note-41"]', 'Moje nová poznámka'); await t.page.locator('[data-k="urg-new-order"]').focus(); await t.page.waitForTimeout(500);
    eq(await t.page.inputValue('[data-k="urg-note-41"]'), 'Moje nová poznámka', 'poznámka'); ok(await t.page.locator('[data-act="urg-note-znovu"]').count(), 'chybí Uložit znovu');
    await t.page.fill('[data-k="urg-new-order"]', '3455'); await t.page.fill('[data-k="urg-new-note"]', 'Rozbité'); await t.page.click('[data-submit="urg-add"] button'); await t.page.waitForTimeout(500);
    pada = false; await t.page.click('[data-submit="urg-add"] button'); await t.page.waitForTimeout(500);
    eq(t.state.urgent.filter(u => u.order_name === '#3455').length, 1, 'řádků pro #3455');
    await t.page.click('[data-act="urg-note-znovu"]'); await t.page.waitForTimeout(400); eq(t.state.urgent.find(u => u.id === 41).note, 'Moje nová poznámka', 'uložená');
  },
  'mini: výpadek varuje, že kód mohl vzniknout; na stejnou poznámku se zeptá': async ({ open, eq, ok }) => {
    const t = await open({ route: 'mini' }); let pokusu = 0; const btn = '[data-submit="mini-create"] button.btn-primary';
    await t.page.route('**/functions/v1/atelier-mini-kod', r => { if (r.request().method() === 'POST') pokusu++; return r.abort(); });
    await t.page.fill('[data-k="mini-note"]', '1045'); await t.page.dblclick(btn); await t.page.waitForSelector('.mini-nejasne'); eq(pokusu, 1); eq(await t.page.inputValue('[data-k="mini-note"]'), '1045', 'poznámka');
    await t.page.unroute('**/functions/v1/atelier-mini-kod'); await t.page.fill('[data-k="mini-note"]', '#3401'); await t.page.click(btn); await t.page.waitForSelector('.dialog');
    ok(/VIDEO-7KQ2M/.test(await text(t, '.dialog')), 'neřekl, který kód už platí'); eq(pocet(t, 'atelier-mini-kod'), 0);
  },
};
