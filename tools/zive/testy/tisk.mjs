// Tisk, Zásilky, Mini zdarma. Hlavní: nic neodejde dvakrát, po nejasné odpovědi se ověřuje a neopakuje, odejde přesně to, co je vidět.
import { rpc as zaklad } from '../data/20-tisk.mjs';
const pocet = (t, n) => t.calls.filter(c => c.name === n).length, posledni = (t, n) => t.calls.filter(c => c.name === n).at(-1);
const run = t => t.calls.filter(c => c.name === 'mge-handoff' && c.args.action === 'run').length;
const vyber = async (t, n) => { for (let i = 0; i < n; i++) { await t.page.locator('[data-change="tisk-sel"]:not(:checked):not([disabled]) + .box').first().click(); await t.page.waitForTimeout(60); } };
const text = async (t, s) => (await t.page.locator(s).innerText()).replace(/\s+/g, ' ');
const okno = '[data-el="tisk-potvrzeni"]', vysl = '[data-el="tisk-vysledek"]', ANO = '[data-act="tisk-ano"]', POSLAT = '[data-act="tisk-send"]';
const potvrdit = async t => { await t.page.waitForSelector(ANO); await t.page.waitForTimeout(650); await t.page.click(ANO); };

export const testy = {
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
  'odpověď se ztratila, ale server várku zařadil: nic se neopakuje a řekne se, že je u tiskárny': async ({ open, eq, ok, RpcError }) => {
    const t = await open({ route: 'tisk', rpc: { admin_mge_enqueue: (a, c) => { zaklad.admin_mge_enqueue(a, c); throw new RpcError('upstream request timeout'); } } });
    await vyber(t, 2); await t.page.click(POSLAT); await potvrdit(t);
    await t.page.waitForSelector(vysl); const x = await text(t, vysl);
    ok(/je 2 z 2/.test(x) && /Znovu je neposílejte/.test(x), x); eq(pocet(t, 'admin_mge_enqueue'), 1);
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
  'když nejde ani ověřit, odesílání se zamkne, dokud se neověří': async ({ open, eq, ok, RpcError }) => {
    let spadlo = false;
    const t = await open({ route: 'tisk', rpc: {
      admin_mge_enqueue: (a, c) => { zaklad.admin_mge_enqueue(a, c); spadlo = true; throw new RpcError('connection lost'); },
      admin_mge_overview: (a, c) => { if (spadlo) throw new RpcError('connection lost'); return zaklad.admin_mge_overview(a, c); } } });
    await vyber(t, 1); await t.page.click(POSLAT); await potvrdit(t);
    await t.page.waitForSelector('[data-act="tisk-overit"]', { timeout: 15000 });
    ok(await t.page.locator(POSLAT).isDisabled(), 'odeslat jde i při nejasném stavu');
    spadlo = false; await t.page.click('[data-act="tisk-overit"]'); await t.page.waitForSelector(vysl + '.is-ok');
    ok(/je 1 z 1/.test(await text(t, vysl)), 'po ověření'); eq(pocet(t, 'admin_mge_enqueue'), 1);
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
