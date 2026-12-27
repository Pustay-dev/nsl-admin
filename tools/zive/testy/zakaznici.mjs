// Zákazníci a Zeď: procházení jednoho za druhým, seznam a stěna, které se nehýbou pod rukou, a mazání fotky.
import { uuid, now } from '../data/10-objednavky.mjs';
const Z = n => uuid(500000 + n), KARTA = '#layer [data-el="detail-relace"]';
const jmeno = p => p.locator(KARTA + ' h2').innerText();
const kolik = (t, name) => t.calls.filter(c => c.name === name).length;
const poll = async p => { await p.evaluate(async () => { (await import('/atelier/js/ui.js')).ui.f.zl.at = 0; }); await p.waitForTimeout(5600); }; // obnovení na pozadí hned, ne až za 20 s
const novy = (t, n) => { const vzor = t.state.sessions[80]; t.state.sessions.push({ ...vzor, id: Z(9000 + n), ref: 'N' + n, email: `novy${n}@example.cz`, last: Date.now() + n }); };
const prejed = async (t, sel, dx, uprostred) => { // opravdový dotyk přes DevTools
  const c = await t.ctx.newCDPSession(t.page); let b = null; for (let i = 0; i < 30 && !b; i++) { b = await t.page.locator(sel).first().boundingBox(); if (!b) await t.page.waitForTimeout(100); } // překreslení může prvek na okamžik vyměnit
  const x = b.x + b.width / 2 - dx / 2, y = b.y + Math.min(b.height / 2, 200);
  await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i <= 6; i++) { if (i === 3) await uprostred?.(); await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx * i / 6, y: y + i }] }); }
  await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await t.page.waitForTimeout(250);
};
const pockej = async (p, f, arg) => { for (let i = 0; i < 100; i++) { if (await p.evaluate(f, arg)) return; await p.waitForTimeout(150); } throw new Error('nedočkal se'); }; // waitForFunction na async funkci nečeká
const radky = p => p.waitForSelector('.zl-table tbody tr');
const obrazky = p => p.locator('.zed-t img').count();

export const testy = {
  '„Objednáno“ je na počítači jen ve sloupci, na telefonu pod e-mailem': async ({ open, ok, eq }) => {
    for (const [device, videt] of [['pc', false], ['iPhone SE', true]]) {
      const t = await open({ device, route: 'zakaznici' }); await radky(t.page); const o = t.page.locator('.zl-kde', { hasText: 'Objednáno' }).first(); ok(await o.count(), 'nikdo s objednávkou');
      eq(await o.isVisible(), videt, device);
      await t.page.fill('[data-k="zl-q"]', t.state.sessions.find(x => !x.ords.length && x.email).email); await t.page.waitForFunction(() => document.querySelectorAll('.zl-table tbody tr').length === 1, null, { timeout: 8000 }); ok(await t.page.locator('.zl-kde').first().isVisible(), 'stav bez objednávky má být vidět všude: ' + device);
    }
    const t = await open({ route: 'zakaznici/' + Z(1) }); ok(!/Inbox/.test(await t.page.locator(KARTA).innerText()), 'v kartě je slovo Inbox');
  },
  'další zákazník je připravený předem, šipka na něj nečeká': async ({ open, ok, eq }) => {
    const t = await open({ route: 'zakaznici', delay: { admin_session: 900, admin_session_references: 900 } }), p = t.page;
    await p.locator('.zl-table tbody tr').first().click();
    await pockej(p, async id => { const r = await import('/atelier/js/remote.js'); const d = r.peek('sess:' + id), th = (await import('/atelier/js/ui.js')).ui.f.zl.th; return d && r.peek('refs:' + id)?.every(x => th['r:' + x.path]) && d.images.every(i => th['i:' + i.id]); }, Z(1)); await p.waitForTimeout(200); // data i obrázky se připravily samy
    await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150);
    eq(await jmeno(p), 'zakaznik1@example.cz'); eq(await p.locator(KARTA + ' .zl-gal .skeleton').count(), 0, 'nic se nenačítá');
    ok(await p.locator(KARTA + ' .zl-img img').count() > 3, 'obrázky jsou vidět hned');
    await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(150); eq(await jmeno(p), 'zakaznik0@example.cz');
    await p.keyboard.press('Escape'); await p.waitForTimeout(200); eq(await p.evaluate(() => location.hash), '#/zakaznici');
  },
  'pořadí při procházení drží, i když se seznam na pozadí přerovná': async ({ open, eq }) => {
    const t = await open({ route: 'zakaznici' }), p = t.page;
    await p.locator('.zl-table tbody tr').nth(2).click(); await p.waitForTimeout(400);
    t.state.sessions[2].last = Date.now() + 5e6; novy(t, 1); await poll(p);
    await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300); eq(await jmeno(p), 'zakaznik3@example.cz');
  },
  'na konci načtené stránky se pokračuje na další': async ({ open, ok }) => {
    const t = await open({ route: 'zakaznici' }), p = t.page;
    await p.locator('.zl-table tbody tr').nth(47).click(); await p.waitForTimeout(700);
    const bylo = new Set([await jmeno(p)]);
    for (let i = 0; i < 6; i++) { await p.keyboard.press('ArrowRight'); await p.waitForTimeout(250); bylo.add(await p.evaluate(() => location.hash)); }
    ok(bylo.size === 7, 'prošlo šest dalších zákazníků, je ' + bylo.size);
  },
  'seznam se dočítá sám a obnovení na pozadí ho nezkrátí': async ({ open, ok, eq }) => {
    const t = await open({ route: 'zakaznici', delay: { admin_sessions: 150 } }), p = t.page, radku = () => p.locator('.zl-table tbody tr').count();
    for (let i = 0; i < 14 && await radku() < 260; i++) { await p.evaluate(() => scrollTo(0, 1e6)); await p.waitForTimeout(400); }
    eq(await radku(), 260); const y = await p.evaluate(() => scrollY); await poll(p);
    eq(await radku(), 260, 'po obnovení'); ok(Math.abs(await p.evaluate(() => scrollY) - y) < 3, 'stránka neposkočila');
  },
  'obnovení na pozadí nezahodí právě načítanou další stránku': async ({ open, eq }) => {
    const t = await open({ route: 'zakaznici' }), p = t.page;
    await p.route('**/rpc/admin_sessions', async r => { if (JSON.parse(r.request().postData()).p_offset) await new Promise(z => setTimeout(z, 6500)); await r.fallback(); });
    await radky(p); await p.evaluate(() => scrollTo(0, 1e6)); await p.waitForTimeout(300); await poll(p);
    await p.waitForFunction(() => document.querySelectorAll('.zl-table tbody tr').length === 100, null, { timeout: 8000 });
  },
  'nový zákazník neposune seznam pod rukou, jen se ohlásí': async ({ open, eq }) => {
    const t = await open({ device: 'iPhone SE', route: 'zakaznici' }), p = t.page, prvni = () => p.locator('.zl-table tbody tr b').first().innerText();
    await radky(p); await p.evaluate(() => scrollTo(0, 900)); await p.waitForTimeout(400); const kdo = await prvni();
    novy(t, 1); novy(t, 2); await poll(p); eq(await prvni(), kdo);
    await p.click('[data-act="zl-nove"]'); await p.waitForTimeout(500); eq(await prvni(), 'novy2@example.cz'); eq(await p.locator('[data-act="zl-nove"]').count(), 0);
  },
  'číslo objednávky je skutečné, nikdy ne kus vnitřního čísla': async ({ open, ok, eq }) => {
    const pomalu = { admin_orders_fast: 1500, admin_orders_with_fulfilment: 1500 }, t = await open({ route: 'zakaznici/' + Z(1), delay: pomalu, wait: 500 }), p = t.page, cislo = () => p.locator(KARTA + ' .list-row b').first().innerText();
    eq(await cislo(), 'Objednávka', 'než se číslo dočte'); await p.waitForTimeout(2200); ok(/#3489$/.test(await cislo()), 'je ' + await cislo());
    await p.locator(KARTA + ' .list-row').first().click(); await p.waitForTimeout(300); ok(await p.locator('#layer [data-el="detail-objednavky"]').count(), 'proklik na objednávku');
  },
  'výpadek serveru: karta řekne co dělat a jde to zkusit znovu': async ({ open, RpcError, ok, eq }) => {
    let vypadek = true; const { rpc } = await import('../data/20-zakaznici.mjs');
    const jen = name => (a, c) => { if (vypadek) throw new RpcError('Server neodpověděl.'); return rpc[name](a, c); };
    const t = await open({ route: 'zakaznici', rpc: { admin_session: jen('admin_session'), admin_session_references: jen('admin_session_references') } }), p = t.page;
    await p.locator('.zl-table tbody tr').first().click(); await p.waitForTimeout(400);
    ok(/nepodařilo načíst/.test(await p.locator(KARTA).innerText()), 'hláška'); vypadek = false;
    await p.click('[data-act="zl-retry"]'); await p.waitForTimeout(500); ok(await p.locator(KARTA + ' .zl-img').count() > 0, 'načetlo se');
  },
  'fotky, které se nenačetly, se netváří jako „žádné fotky“': async ({ open, RpcError, ok }) => {
    const t = await open({ route: 'zakaznici/' + Z(3), rpc: { admin_session_references: () => { throw new RpcError('x'); } } });
    await t.page.waitForSelector(KARTA + ' [data-act="zl-retry"]'); const text = await t.page.locator(KARTA).innerText(); ok(/Fotky se nepodařilo načíst/.test(text) && !/Žádné fotky/.test(text), text.slice(0, 300));
  },
  'přejetí prstem vede na dalšího zákazníka a v otevřené fotce na další fotku': async ({ open, eq, ok }) => {
    const t = await open({ device: 'iPhone SE', route: 'zakaznici' }), p = t.page;
    await p.locator('.zl-table tbody tr').first().click(); await p.waitForSelector(KARTA + ' .zl-img img'); await p.waitForTimeout(500);
    await prejed(t, KARTA + ' .drawer-body', -140); eq(await jmeno(p), 'zakaznik1@example.cz'); await prejed(t, KARTA + ' .drawer-body', 140); eq(await jmeno(p), 'zakaznik0@example.cz');
    await prejed(t, KARTA + ' .drawer-body', -30); eq(await jmeno(p), 'zakaznik0@example.cz', 'krátký pohyb nic nedělá');
    const prekresli = () => p.evaluate(async () => { document.getElementById('layer')._html = null; (await import('/atelier/js/ui.js')).refresh(); });
    await prejed(t, KARTA + ' .drawer-body', -140, prekresli); eq(await jmeno(p), 'zakaznik1@example.cz', 'překreslení uprostřed gesta'); await prejed(t, KARTA + ' .drawer-body', 140);
    await p.locator(KARTA + ' .zl-img').first().click(); await p.waitForTimeout(400); await prejed(t, '#layer .lightbox img', -140); await p.waitForTimeout(300);
    ok(/^2 \//.test(await p.locator('.lb-pos').innerText()), 'druhá fotka'); eq(await jmeno(p), 'zakaznik0@example.cz', 'zákazník pod fotkou zůstal');
  },
  'zeď: fotka se smaže až po potvrzení, jednou, a chyba je vidět': async ({ open, RpcError, ok, eq }) => {
    let chyba = true; const { fn } = await import('../data/20-zakaznici.mjs');
    const t = await open({ route: 'zed', delay: { 'atelier-photo-remove': 300 }, fn: { 'atelier-photo-remove': (a, c) => { if (chyba) throw new RpcError('Úložiště neodpovídá.'); return fn['atelier-photo-remove'](a, c); } } }), p = t.page;
    await p.click('[data-src="photos"]'); await p.waitForTimeout(600); const id = await p.locator('.zed-t').first().getAttribute('data-id');
    await p.locator('.zed-t').first().click(); await p.waitForTimeout(400);
    await p.dblclick('.zed-del'); await p.waitForTimeout(500); eq(kolik(t, 'atelier-photo-remove'), 0, 'dvojklik nic nesmaže'); // druhý klik padl vedle okna a zavřel ho, nebo okno čeká
    if (!await p.locator('.dialog .btn-danger').count()) await p.click('.zed-del');
    await p.dblclick('.dialog .btn-danger'); await p.waitForTimeout(700); eq(kolik(t, 'atelier-photo-remove'), 1, 'jedno volání');
    ok(/nesmazala/.test(await p.locator('#toasts').innerText()), 'chyba je vidět'); eq(await p.locator(`.zed-t[data-id="${id}"]`).count(), 1);
    if (await p.locator('.zed-lb').isHidden()) { await p.locator('.zed-t').first().click(); await p.waitForTimeout(400); }
    chyba = false; await p.click('.zed-del'); await p.waitForTimeout(200); await p.click('.dialog .btn-danger'); await p.waitForTimeout(700);
    eq(t.calls.filter(c => c.name === 'atelier-photo-remove').map(c => c.args.photo_id), [id, id]); eq(await p.locator(`.zed-t[data-id="${id}"]`).count(), 0);
  },
  'zeď: nové portréty neposunou dlaždice, dokud ji člověk používá': async ({ open, eq, ok }) => {
    const t = await open({ route: 'zed' }), p = t.page, prvni = () => p.locator('.zed-t').first().getAttribute('data-id');
    t.state.wallNew = [1, 2].map(n => ({ id: Z(8000 + n), thumb: `x/${n}/thumb.webp`, preview: `x/${n}/preview.webp`, at: new Date(now + 9e5 - n).toISOString(), session: Z(1), item: null, has_file: false }));
    await p.click('[data-src="all"]'); await p.waitForTimeout(500); t.state.wallNew.unshift({ ...t.state.wallNew[0], id: Z(8009), at: new Date(now + 99e5).toISOString() });
    const pred = await prvni(); for (let i = 0; i < 10; i++) { await p.mouse.move(400 + i, 300); await p.waitForTimeout(900); }
    eq(await prvni(), pred, 'nic se nepohnulo'); ok(await p.locator('.zed-new').isVisible(), 'nové jsou ohlášené'); await p.click('.zed-new'); eq(await prvni(), Z(8009));
  },
  'zeď: výpadek obrázků nesmaže dlaždice a po připojení se načtou': async ({ open, ok, eq }) => {
    const t = await open({ route: 'chat' }), p = t.page; let vypadek = true;
    await p.route('**/storage/v1/object/sign/**', r => (vypadek ? r.abort() : r.fallback()));
    await t.go('zed', 5000); const n = await p.locator('.zed-t').count(); ok(n >= 60, 'dlaždice zůstaly, je ' + n); eq(await obrazky(p), 0); ok(await p.locator('.zed-t.is-miss').count() > 0, 'je vidět, že se nenačetly');
    vypadek = false; await p.evaluate(() => dispatchEvent(new Event('online'))); await p.waitForTimeout(900); ok(await obrazky(p) >= 60, 'po připojení se načetly');
  },
  'zeď: z fotky na zákazníka a zpátky na stejnou fotku, šipkou dál': async ({ open, ok, eq }) => {
    const t = await open({ route: 'zed' }), p = t.page, ktera = () => p.locator('.zed-lb').getAttribute('data-id'), ids = await p.locator('.zed-t').evaluateAll(a => a.slice(0, 5).map(x => x.dataset.id));
    await p.locator('.zed-t').nth(2).click(); await p.waitForTimeout(500); await p.click('.zed-cust'); await p.waitForTimeout(500); ok(await p.locator(KARTA).isVisible(), 'karta');
    await p.keyboard.press('Escape'); await p.waitForTimeout(300); eq(await ktera(), ids[2]);
    await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300); eq(await ktera(), ids[3]); await p.keyboard.press('Escape'); await p.waitForTimeout(100); ok(await p.locator('.zed-lb').isHidden(), 'zavřeno');
  },
};
