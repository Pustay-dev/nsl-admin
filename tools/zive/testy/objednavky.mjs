// Objednávky: zákazník volá (najít, říct kde to je), změna adresy, storno, faktura. Peníze a adresa: nic dvakrát, nic potichu.
import * as M from '../data/20-objednavky.mjs';
import { items } from '../data/10-objednavky.mjs';
const ceka = (t, sel, o) => t.page.waitForSelector(sel, { timeout: 8000, ...o }), pocet = (t, jm) => t.calls.filter(c => c.name === jm).length;
const text = (t, sel) => t.page.locator(sel).first().innerText().then(x => x.replace(/\u00a0/g, ' '));
// Čeká na text, ne na čas: na vytíženém stroji pevná pauza nestačí.
const az = (t, sel, re, msg) => t.page.waitForFunction(([s, r]) => new RegExp(r).test((document.querySelector(s)?.innerText || '').replace(/\u00a0/g, ' ')), [sel, re.source], { timeout: 12000 }).catch(async () => { throw new Error(`${msg || sel}: chybí ${re} v „${(await t.page.locator(sel).first().innerText({ timeout: 300 }).catch(() => 'nic')).slice(0, 160)}“`); });
// Vlastní odpovědi vždy navrch: jiná oblast může mít stejnou funkci jen naznačenou.
const otevri = async (open, o = {}) => { const t = await open({ route: 'objednavky', ...o, rpc: { ...M.rpc, ...o.rpc }, fn: { ...M.fn, ...o.fn } });
  if (/\d{4}/.test(o.route || '')) { await t.page.waitForSelector('[data-el^="adresa"]', { timeout: 20000 }); await t.page.waitForTimeout(300); } // detail je celý, tlačítka se už nepřekreslují
  return t; };
const pad = async t => { let n = 0; await t.page.route('**/functions/v1/atelier-*', r => { if (r.request().method() === 'OPTIONS') return r.fallback(); n++; return r.abort(); }); return () => n; };
const radky = t => t.page.$$eval('.ob-karta', l => l.map(x => x.textContent.match(/#\d+/)?.[0]));

export const testy = {
  'hledání najde číslo, jméno, telefon, e-mail i kód portrétu': async ({ open, ok, eq }) => {
    const t = await otevri(open); await ceka(t, '.ob-karta');
    const hledej = async q => { await t.page.fill('[data-k="orders-q"]', q); await t.page.waitForTimeout(300); return radky(t); };
    for (const q of ['#3451', '3451', ' # 3451 ']) eq((await hledej(q))[0], '#3451', 'číslo ' + q);
    ok((await hledej('dolezalova eva')).includes('#3485'), 'jméno bez diakritiky a obráceně');
    for (const q of ['600 000 105', '+420 600 000 105', '00420600000105']) eq(await hledej(q), ['#3485'], 'telefon ' + q);
    ok((await hledej('ZAKAZNIK5@example.cz')).includes('#3485'), 'e-mail');
    const kod = items(t.state).find(i => i.order_name === '#3480').code;
    eq(await hledej(String(kod)), ['#3480'], 'kód portrétu');
    await hledej('xyzxyz'); ok(/nesedí žádná/.test(await text(t, '.orders .empty')), 'prázdný výsledek řekne co dál');
  },
  'hledání mimo zapnutý filtr objednávku neschová a Enter ji otevře': async ({ open, ok }) => {
    const t = await otevri(open, { route: 'objednavky/s/blocked' }); await ceka(t, '.ob-karta');
    await t.page.fill('[data-k="orders-q"]', '3440'); await ceka(t, '.o-jinde');
    await t.page.press('[data-k="orders-q"]', 'Enter'); await ceka(t, '[data-el="kde-je"]');
    ok(/#3440/.test(await text(t, '.drawer-head')), 'otevřela se jiná objednávka');
  },
  'detail hned ukáže, kde portrét je, i když server odpovídá pomalu': async ({ open, ok }) => {
    const t = await otevri(open, { delay: { admin_order_recipient: 6000, admin_support_list: 6000 } }); await ceka(t, '.ob-karta');
    const t0 = Date.now(); await t.page.evaluate(() => { location.hash = '#/objednavky/3440'; }); await ceka(t, '[data-el="kde-je"]');
    ok(Date.now() - t0 < 4500, 'trvalo ' + (Date.now() - t0) + ' ms');
    ok(/600 000 150/.test(await text(t, '.o-facts')), 'telefon');
    await ceka(t, '[data-el="adresa"]', { timeout: 15000 }); const kde = await text(t, '[data-el="kde-je"]');
    ok(/Na cestě/.test(kde) && /90000001850/.test(kde), kde); ok(!/V tiskárně/.test(await text(t, '.drawer-head')), 'štítek tvrdí něco jiného');
  },
  'výpadek při otevření detailu má tlačítko, které pomůže': async ({ open, RpcError, ok }) => {
    let spadne = true; const t = await otevri(open, { route: 'objednavky/7000000000685', rpc: { admin_order_recipient: (a, c) => { if (spadne) throw new RpcError('X'); return M.rpc.admin_order_recipient(a, c); } } });
    await ceka(t, '[data-el="adresa-chybi"]'); spadne = false; await t.page.click('[data-el="adresa-chybi"] button'); await ceka(t, '[data-el="adresa"]');
    ok(/#3485/.test(await text(t, '.drawer-head')));
  },
  'změna adresy: rozepsané přežije obnovení, dvojklik zapíše jednou': async ({ open, ok, eq }) => {
    const t = await otevri(open, { route: 'objednavky/3485', delay: { 'atelier-address': 700 } });
    await t.page.click('[data-act="o-addr-edit"]'); await t.page.fill('[data-k="o-addr-address1"]', 'Nová 7'); await t.page.fill('[data-k="o-addr-note"]', 'volal');
    await t.page.evaluate(() => dispatchEvent(new Event('nk:items-fresh'))); await t.page.waitForTimeout(600);
    eq(await t.page.inputValue('[data-k="o-addr-address1"]'), 'Nová 7', 'rozepsané'); eq(await t.page.evaluate(() => document.activeElement.dataset.k), 'o-addr-note', 'kurzor');
    await t.page.click('[data-k="o-addr-ok"]'); await ceka(t, '[data-el="potvrdit-adresu"]');
    ok(/Nová 7/.test(await text(t, '.o-zmeny')) && !/PSČ/.test(await text(t, '.o-zmeny')), 'v potvrzení má být jen to, co se mění');
    await t.page.dblclick('[data-act="modal-ok"]').catch(() => {}); await t.page.waitForTimeout(200);
    await t.page.locator('[data-k="o-addr-ok"]').click({ force: true, timeout: 500 }).catch(() => {}); await az(t, '[data-el="adresa"]', /Nová 7/, 'nová adresa v detailu');
    eq(pocet(t, 'atelier-address'), 1, 'počet zápisů');
  },
  'změna adresy u odeslané řekne, že na balíku se nezmění': async ({ open, ok }) => {
    const t = await otevri(open, { route: 'objednavky/3440' }); await t.page.click('[data-act="o-addr-edit"]'); await t.page.fill('[data-k="o-addr-city"]', 'Olomouc');
    await t.page.click('[data-k="o-addr-ok"]'); await ceka(t, '[data-el="potvrdit-adresu"]'); const p = await text(t, '[data-el="potvrdit-adresu"]');
    ok(/Nezmění se u GLS/.test(p) && /90000001850/.test(p), p);
  },
  'adresa: výpadek spojení nesmaže formulář a neopakuje se sám': async ({ open, ok, eq }) => {
    const t = await otevri(open, { route: 'objednavky/3485' }), n = await pad(t);
    await t.page.click('[data-act="o-addr-edit"]'); await t.page.fill('[data-k="o-addr-zip"]', ''); await t.page.click('[data-k="o-addr-ok"]');
    ok(/Doplňte: psč/.test(await text(t, '[data-el="adresa-chyba"]')), 'chybějící PSČ'); await t.page.fill('[data-k="o-addr-zip"]', '12000');
    await t.page.click('[data-k="o-addr-ok"]'); await t.page.click('[data-act="modal-ok"]');
    await az(t, '[data-el="adresa-chyba"]', /nevíme, jestli.*Shopify/, 'nejistota'); eq(await t.page.inputValue('[data-k="o-addr-zip"]'), '12000'); eq(n(), 1, 'počet pokusů');
  },
  'storno: jasné peníze, jedno odeslání, objednávka pak zrušená': async ({ open, ok, eq }) => {
    const t = await otevri(open, { route: 'objednavky/3485', delay: { 'atelier-cancel': 600 } });
    await t.page.click('[data-act="o-cancel-open"]'); await ceka(t, '[data-el="zrusit-form"]'); await t.page.waitForTimeout(400); // rychlejší klik na stejné místo admin bere jako dvojklik a zahodí
    ok(/Peníze se nevrátí/.test(await text(t, '[data-el="zrusit-form"]')), 'výchozí bez vrácení');
    await t.page.check('[data-k="o-cancel-refund"]'); await t.page.fill('[data-k="o-cancel-note"]', 'volal'); await t.page.press('[data-k="o-cancel-note"]', 'Enter'); await t.page.waitForTimeout(200);
    eq(await t.page.locator('[data-el="potvrdit-zruseni"]').count(), 0, 'Enter v poznámce nesmí rušit');
    await t.page.click('[data-k="o-cancel-ok"]'); await ceka(t, '[data-el="potvrdit-zruseni"]');
    const p = await text(t, '[data-el="potvrdit-zruseni"]'); ok(/Peníze se vrátí zákazníkovi/.test(p) && /3 619 Kč/.test(p), p);
    await t.page.click('[data-act="modal-ok"]'); await t.page.locator('[data-k="o-cancel-ok"]').click({ force: true, timeout: 400 }).catch(() => {}); await ceka(t, '[data-el="zruseno"]');
    const v = t.calls.filter(c => c.name === 'atelier-cancel'); eq(v.length, 1, 'počet storn'); eq(v[0].args, { order: '#3485', reason: 'CUSTOMER', note: 'volal', refund: true }, 'co odešlo');
  },
  'storno: chyba serveru i výpadek jsou vidět u tlačítka': async ({ open, RpcError }) => {
    const t = await otevri(open, { route: 'objednavky/3485', fn: { 'atelier-cancel': () => { throw new RpcError('SUPPLIER_SEND_IN_PROGRESS'); } } });
    const zkus = async (re, msg) => { await t.page.waitForTimeout(800); await t.page.click('[data-k="o-cancel-ok"]:not([disabled])'); // po chybě se ještě dočítá skutečný stav
      await t.page.click('[data-act="modal-ok"]'); await az(t, '[data-el="storno-chyba"]', re, msg); };
    await t.page.click('[data-act="o-cancel-open"]'); await t.page.waitForTimeout(400); await zkus(/Zrovna se odesílá do tisku/, 'srozumitelná chyba');
    await pad(t); await zkus(/nevíme, jestli.*Shopify/, 'nejistota po výpadku');
  },
  'faktura: psaní neodskočí, zavření nesmaže úpravy, vystaví se jednou': async ({ open, ok, eq }) => {
    const t = await otevri(open, { device: 'iPhone SE', route: 'dnes?o=3485', delay: { admin_order_invoice_issue: 500 } });
    await t.page.evaluate(() => { window.print = () => { window.__tisk = (window.__tisk || 0) + 1; }; });
    await t.page.click('[data-act="o-inv-open"]'); await ceka(t, '[data-k="inv-city"]'); await t.page.tap('[data-k="inv-city"]');
    const y = await t.page.$eval('.inv-wrap', e => { e.scrollTop = 220; return e.scrollTop; }); await t.page.keyboard.type('X'); await t.page.waitForTimeout(150);
    ok(Math.abs(await t.page.$eval('.inv-wrap', e => e.scrollTop) - y) < 60, 'okno odskočilo'); ok(/X/.test(await text(t, '.inv-parties')), 'náhled se nepřekreslil');
    await t.page.click('.inv-dialog [aria-label="Zavřít fakturu"]'); await t.page.click('[data-act="o-inv-open"]'); await ceka(t, '[data-el="faktura-rozepsano"]');
    ok(/X/.test(await t.page.inputValue('[data-k="inv-city"]')), 'úpravy zmizely');
    await t.page.click('[data-k="inv-ok"]'); await t.page.locator('[data-k="inv-ok"]').click({ force: true, timeout: 300 }).catch(() => {}); await az(t, '.inv-title', /20260001/, 'číslo');
    await t.page.waitForFunction(() => window.__tisk, null, { timeout: 5000 }); eq(pocet(t, 'admin_order_invoice_issue'), 1, 'počet vystavení'); eq(await t.page.evaluate(() => window.__tisk), 1, 'tisk');
  },
  'faktura: doklad má celý název firmy a žádnou vlajku, chyba serveru je česky': async ({ open, RpcError, ok, eq }) => {
    const t = await otevri(open, { route: 'objednavky/3483' }); await t.page.click('[data-act="o-inv-open"]'); await ceka(t, '[data-k="inv-company"]');
    eq(await t.page.inputValue('[data-k="inv-company"]'), 'Vymyšlená firma s dlouhým názvem, s.r.o.', 'firma'); eq(await t.page.inputValue('[data-k="inv-dic"]'), 'CZ12345678', 'DIČ');
    eq(await t.page.locator('.inv-sheet .cflag').count(), 0, 'vlajka na dokladu'); ok(await t.page.locator('.drawer .cflag, .inv-bar .cflag').count(), 'vlajky se vůbec nenačetly, zkouška by nic neověřila');
    const x = await otevri(open, { route: 'objednavky/3483', rpc: { admin_order_invoice: () => { throw new RpcError('ORDER_DATA_NOT_FOUND'); } } }); await x.page.click('[data-act="o-inv-open"]');
    await az(x, '.inv-dialog', /nemáme data ze Shopify/, 'chyba'); eq(await x.page.locator('.inv-dialog [data-act="o-inv-again"]').count(), 1, 'zkusit znovu');
  },
  'věta pro zákazníka: kopírovat jde jen to, co víme jistě': async ({ open, RpcError, ok, eq }) => {
    const t = await otevri(open, { route: 'objednavky/3485' }), kopie = x => x.page.locator('[data-act="o-copy"]').count();
    eq(await kopie(t), 0, 'čeká na kontrolu'); await t.go('objednavky/3450'); await ceka(t, '[data-act="o-copy"]');
    const v = await t.page.evaluate(async () => { const { kdeJe } = await import('/atelier/js/screens/objednavky.js'), k = (zas, its) => kdeJe({ adresa: { stav_zasilek: { zasilky: zas } } }, its).map(x => x.veta + (x.balik ? ' ' + x.balik : '')).join(' | ').replace(/\u00a0/g, ' ');
      const ven = { stav: 'doruceno', dopravce: 'GLS', portrety: [1] }, a = { kod: 1, stav: 'fulfilled' };
      return [k([], [{ kod: 1, stav: 'submitted', gls: '900' }]), k([], [{ kod: 1, stav: 'submitted' }, { kod: 2, stav: 'submitted' }]), k([], [{ kod: 1, stav: 'cancelled' }]), k([ven], [a, { kod: 2, stav: 'cancelled' }]),
        k([ven, { stav: 'tiskarna', dotisk: true, portrety: [1] }], [a]), k([ven, { stav: 'fronta', dotisk: true, portrety: [1] }], [a])]; });
    eq(v, ['Portrét už má číslo zásilky GLS 900', 'Portréty se právě vyrábějí. Jakmile je převezme dopravce, půjde zásilka sledovat.', 'Objednávka je zrušená, do tisku nepůjde.', 'Portrét dopravce doručil. | 1 portrét je zrušený.',
      'Portrét dopravce doručil. | Nový výtisk se vyrábí v tiskárně.', 'Portrét dopravce doručil. | Nový výtisk teprve půjde do tiskárny.'], 'věty');
    const x = await otevri(open, { route: 'objednavky/3450', rpc: { admin_order_recipient: () => { throw new RpcError('X'); } } }); await ceka(x, '[data-el="adresa-chybi"]'); eq(await kopie(x), 0, 'stav zásilek se nenačetl');
    const y = await open({ route: 'objednavky/3450', rpc: M.rpc, fn: M.fn, delay: { admin_order_recipient: 5000 } }); await ceka(y, '[data-el="kde-je"]'); eq(await kopie(y), 0, 'stav zásilek ještě není'); await ceka(y, '[data-act="o-copy"]', { timeout: 12000 });
    await y.page.waitForTimeout(1800); await y.page.reload(); await ceka(y, '[data-el="adresa"]'); eq(await kopie(y), 0, 'uložená data z minula'); await ceka(y, '[data-act="o-copy"]', { timeout: 12000 });
  },
  'storno: když ho Shopify nevezme, zůstane to v panelu i po načtení stránky': async ({ open, eq }) => {
    let jde = false; const t = await otevri(open, { route: 'objednavky/3485', fn: { 'atelier-cancel': (b, c) => { if (jde) return { ok: true, refund: true, shopify: { status: 'requested' } }; const r = M.fn['atelier-cancel'](b, c); return { ...r, shopify: { status: 'failed', error: 'Access denied' } }; } } });
    await t.page.click('[data-k="o-cancel-open"]'); await t.page.waitForTimeout(400); await t.page.check('[data-k="o-cancel-refund"]'); await t.page.click('[data-k="o-cancel-ok"]'); await t.page.click('[data-act="modal-ok"]');
    const re = /V Shopify se zrušit nepovedlo\. Vrácení peněz ověřte v Shopify\./; await az(t, '[data-el="zruseno"]', re, 'hned');
    await t.go('objednavky'); await t.go('objednavky/3485'); await az(t, '[data-el="zruseno"]', re, 'po zavření'); await t.page.reload(); await az(t, '[data-el="zruseno"]', re, 'po načtení stránky');
    jde = true; await t.page.waitForTimeout(500); await t.page.click('[data-act="o-cancel-retry"]'); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForSelector('[data-el="storno-shopify"]', { state: 'detached', timeout: 8000 }); eq(pocet(t, 'atelier-cancel'), 2, 'volání');
  },
  'storno: po 45 vteřinách zůstane zamčené, dokud první volání neskončí': async ({ open, ok, eq }) => {
    const t = await otevri(open, { route: 'dnes' }); let k = 0, pust; await t.page.clock.install(); await t.go('objednavky/3485', 0);
    const krok = async n => { await t.page.clock.runFor(n); await t.page.waitForTimeout(300); }; await krok(3000); await krok(2000); await ceka(t, '[data-k="o-cancel-open"]');
    await t.page.route('**/functions/v1/atelier-cancel', async r => { if (r.request().method() === 'OPTIONS') return r.fallback(); k++; await new Promise(z => { pust = z; }); return r.abort(); });
    const klik = async s => { await t.page.locator(s).first().evaluate(e => e.click()); await krok(500); };
    await klik('[data-k="o-cancel-open"]'); await klik('[data-k="o-cancel-ok"]'); await klik('[data-act="modal-ok"]'); eq(k, 1, 'odesláno'); await krok(60000);
    ok(await t.page.locator('[data-k="o-cancel-ok"]').isDisabled(), 'tlačítko se odemklo'); ok(/čekáme na odpověď/.test(await text(t, '[data-el="storno-dlouho"]')), 'nic neříká, že se čeká');
    pust(); await t.page.waitForTimeout(300); await krok(1500); ok(/nevíme, jestli/.test(await text(t, '[data-el="storno-chyba"]')), 'výsledek'); ok(await t.page.locator('[data-k="o-cancel-ok"]').isEnabled(), 'po konci se neodemklo'); eq(k, 1, 'počet volání');
  },
  'faktura: Enter v poli ji nevystaví, dokud nemá číslo': async ({ open, eq }) => {
    const t = await otevri(open, { route: 'objednavky/3485' }); await t.page.evaluate(() => { window.print = () => {}; });
    await t.page.click('[data-act="o-inv-open"]'); await ceka(t, '[data-k="inv-ico"]'); await t.page.fill('[data-k="inv-ico"]', '12345678'); await t.page.press('[data-k="inv-ico"]', 'Enter'); await t.page.waitForTimeout(500);
    eq(pocet(t, 'admin_order_invoice_issue'), 0, 'Enter vystavil fakturu'); await t.page.click('[data-k="inv-ok"]'); await az(t, '.inv-title', /20260001/, 'tlačítko'); eq(pocet(t, 'admin_order_invoice_issue'), 1, 'počet vystavení');
  },
  'adresa: ztracená odpověď po zápisu formulář zavře a pošle do Shopify': async ({ open, ok, eq }) => {
    const t = await otevri(open, { route: 'objednavky/3485' });
    await t.page.route('**/functions/v1/atelier-address', async r => { if (r.request().method() === 'OPTIONS') return r.fallback(); M.fn['atelier-address'](JSON.parse(r.request().postData()), { state: t.state }); Object.values(t.state.zmenyAdres)[0][0].shopify = 'pending'; await r.abort(); });
    await t.page.click('[data-k="o-addr-edit"]'); eq(await t.page.evaluate(() => document.activeElement.dataset.k), 'o-addr-name', 'kurzor v prvním poli');
    await t.page.fill('[data-k="o-addr-address1"]', 'Nová 7'); await t.page.click('[data-k="o-addr-ok"]'); await t.page.click('[data-act="modal-ok"]');
    await az(t, '[data-el="adresa"]', /Nová 7[^]*U nás už je zapsaná, ověřte Shopify/, 'zpráva'); eq(await t.page.locator('[data-el="zmena-adresy"]').count(), 0, 'formulář zůstal');
  },
  'pozastaveno: důvod je od pozastaveného portrétu, ne od sousedního': async ({ open, ok }) => {
    const uprav = f => (a, c) => f(a, c).map(i => (i.order_name !== '#3489' ? i : i.id === f(a, c).find(x => x.order_name === '#3489').id ? { ...i, qc_notes: 'Cizí poznámka' } : { ...i, hold: 'PRINT_INPUT_INVALID' }));
    const svet = (await import('../data/10-objednavky.mjs')).rpc, t = await otevri(open, { route: 'objednavky/3489', rpc: { admin_orders_fast: uprav(svet.admin_orders_fast), admin_orders_with_fulfilment: uprav(svet.admin_orders_with_fulfilment) } });
    const p = await t.page.locator('.drawer .note.warn', { hasText: 'Pozastaveno' }).first().innerText(); ok(/Pozastaveno\.\s+\S/.test(p) && !/Cizí/.test(p), p);
  },
  'otevřený formulář je v záběru, zvětšená fotka neztratí fokus': async ({ open, ok, eq }) => {
    const zaber = (t, s) => t.page.$eval(s, e => { const r = e.getBoundingClientRect(), b = e.closest('.drawer-body').getBoundingClientRect(); return r.top >= b.top - 1 && r.top < b.bottom - 100; });
    const t = await otevri(open, { route: 'objednavky/3485', delay: { admin_order_print_path: 900 } }); await t.page.click('[data-k="o-cancel-open"]'); await t.page.waitForTimeout(300);
    ok(await zaber(t, '[data-el="zrusit-form"]'), 'storno mimo záběr'); eq(await t.page.evaluate(() => document.activeElement.dataset.k), 'o-cancel-h', 'fokus na nadpisu');
    await t.page.click('.drawer .o-pv'); await ceka(t, '.lb-x'); await t.page.waitForTimeout(1500); eq(await t.page.evaluate(() => document.activeElement.dataset.k), 'lb-x', 'fokus ve fotce');
    const m = await otevri(open, { device: 'iPhone SE', route: 'objednavky/3485' }); await m.page.tap('[data-k="o-addr-edit"]'); await m.page.waitForTimeout(400); ok(await zaber(m, '[data-el="zmena-adresy"]'), 'adresa mimo záběr'); ok(await m.page.evaluate(() => !document.activeElement.matches('input')), 'na telefonu se otevřela klávesnice');
  },
  'telefon: dvě objednávky na první obrazovce, žádost o úpravu jen jednou': async ({ open, ok, eq }) => {
    const t = await otevri(open, { device: 'iPhone 15 Pro' }); await ceka(t, '.ob-karta');
    const { r, nav } = await t.page.evaluate(() => ({ r: [...document.querySelectorAll('.ob-karta')].slice(0, 2).map(e => e.getBoundingClientRect().bottom), nav: innerHeight - 90 })); ok(r[1] <= nav, `druhá končí na ${r[1]}, menu začíná na ${nav}`);
    eq(await t.page.evaluate(() => [...document.querySelectorAll('.ob-karta')].map(e => [...e.querySelectorAll('.badge')].filter(b => /Žádost/.test(b.textContent) && b.getBoundingClientRect().width).length).filter(n => n > 1).length), 0, 'dvojité štítky');
    const cip = () => t.page.evaluate(() => { const c = document.querySelector('.status-chips'), a = c.querySelector('[aria-pressed="true"]').getBoundingClientRect(); return [Math.round(c.scrollLeft), a.left >= 0 && a.right <= innerWidth]; });
    await t.go('dnes'); await t.go('objednavky/s/submitted'); eq((await cip())[1], true, 'zapnutý filtr je za okrajem');
  },
  'panel nad jinou stránkou: každé tlačítko reaguje': async ({ open, ok }) => {
    const t = await otevri(open, { route: 'gls?o=3450' }); await ceka(t, '[data-act="o-copy"]');
    await t.page.click('[data-act="o-copy"]'); await ceka(t, '#toasts .toast'); await t.page.click('[data-el="o-email"]');
    ok(await t.page.waitForFunction(() => /#\/inbox/.test(location.hash), null, { timeout: 5000 }).catch(() => 0), 'e-mail nic neudělal');
  },
  'telefon: všechny stavy a tlačítka na displeji a na palec': async ({ open, eq }) => {
    const t = await otevri(open, { device: 'iPhone SE' }); await ceka(t, '.ob-karta');
    const male = sel => t.page.evaluate(s => [...document.querySelectorAll(s)].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5 || r.right > innerWidth + 1 || r.left < -1); }).map(e => e.className + ' ' + e.textContent.trim().slice(0, 20)), sel);
    eq(await male('.orders button:not(.chip), .orders a:not(.row-link), .orders .ob-karta, .orders input'), [], 'seznam'); // stavy jsou v posuvném řádku, ty za okraj smějí for (const o of ['3485', '3440']) { await t.go('objednavky/' + o, 900); eq(await t.page.evaluate(() => [...document.querySelectorAll('.od, .od-vse > *, .ob-cesta, .od-portrety .note')].filter(e => e.getBoundingClientRect().right > innerWidth - 8 || e.getBoundingClientRect().width < 200).map(e => e.className)), [], 'detail ' + o + ' se nevejde'); } eq(await male('.drawer button:not(.pcode), .drawer .btn, .o-facts a'), [], 'detail');
  },
};
