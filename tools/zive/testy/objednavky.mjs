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
const radky = t => t.page.$$eval('tr.click b', l => l.map(x => x.textContent));

export const testy = {
  'hledání najde číslo, jméno, telefon, e-mail i kód portrétu': async ({ open, ok, eq }) => {
    const t = await otevri(open); await ceka(t, 'tr.click');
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
    const t = await otevri(open, { route: 'objednavky/s/blocked' }); await ceka(t, 'tr.click');
    await t.page.fill('[data-k="orders-q"]', '3440'); await ceka(t, '.o-jinde');
    await t.page.press('[data-k="orders-q"]', 'Enter'); await ceka(t, '[data-el="kde-je"]');
    ok(/#3440/.test(await text(t, '.drawer-head')), 'otevřela se jiná objednávka');
  },
  'detail hned ukáže, kde portrét je, i když server odpovídá pomalu': async ({ open, ok }) => {
    const t = await otevri(open, { delay: { admin_order_recipient: 6000, admin_support_list: 6000 } }); await ceka(t, 'tr.click');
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
    await t.page.click('[data-act="o-cancel-open"]'); await ceka(t, '[data-el="zrusit-form"]');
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
    await t.page.click('[data-act="o-cancel-open"]'); await zkus(/Zrovna se odesílá do tisku/, 'srozumitelná chyba');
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
  'panel nad jinou stránkou: každé tlačítko reaguje': async ({ open, ok }) => {
    const t = await otevri(open, { route: 'gls?o=3485' }); await ceka(t, '[data-el="kde-je"]');
    await t.page.click('[data-act="o-copy"]'); await ceka(t, '#toasts .toast'); await t.page.click('[data-el="o-email"]');
    ok(await t.page.waitForFunction(() => /#\/inbox/.test(location.hash), null, { timeout: 5000 }).catch(() => 0), 'e-mail nic neudělal');
  },
  'telefon: všechny stavy a tlačítka na displeji a na palec': async ({ open, eq }) => {
    const t = await otevri(open, { device: 'iPhone SE' }); await ceka(t, 'tr.click');
    const male = sel => t.page.evaluate(s => [...document.querySelectorAll(s)].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 43.5 || r.width < 43.5 || r.right > innerWidth + 1 || r.left < -1); }).map(e => e.className + ' ' + e.textContent.trim().slice(0, 20)), sel);
    eq(await male('.orders button, .orders a, .orders input'), [], 'seznam'); await t.go('objednavky/3440', 900); eq(await male('.drawer button:not(.pcode), .drawer .btn, .o-facts a'), [], 'detail');
  },
};
