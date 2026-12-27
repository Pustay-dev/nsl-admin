// Dnes: čísla souhlasí s tím, co je po kliknutí, a akce v Hoří se neztratí ani neprovedou dvakrát.
import { items } from '../data/10-objednavky.mjs';
const cislo = async (page, sel) => Number((await page.locator(sel).first().innerText()).replace(/[^\d]/g, ''));
const text = (page, sel) => page.locator(sel).first().innerText();
const n = (t, name, f = () => true) => t.calls.filter(c => c.name === name && f(c.args)).length;
// Stránka je hotová, až jsou na ní všechny tři zdroje (Hoří, výroba, Zprávy); pevné čekání na vytíženém stroji nestačí.
const dnes = async (open, o = {}) => { const t = await open({ route: 'dnes', wait: 300, ...o }); for (const s of ['.hori > li', '#h-batch', '[data-el="ukol-zpravy"]', '[data-el="focus-board"] .task']) await t.page.waitForSelector(s, { timeout: 15000 }); await t.page.waitForTimeout(300); return t; };
const prvni = (t, co) => t.page.locator('.hori > li', { hasText: co });

export const testy = {
  'počet portrétů ke kontrole je stejný na Dnes, v menu i v Kontrole': async ({ open, eq }) => {
    const t = await dnes(open);
    const cekaji = items(t.state).filter(i => i.production === 'awaiting_qc').length;
    eq(await cislo(t.page, '#h-batch'), cekaji, 'Dnes');
    const objednavek = Number((await text(t.page, '.hero-sub')).match(/Z\s(\d+)/)?.[1]);
    await t.page.click('.hero-actions a[href="#/objednavky/s/awaiting_qc"]'); await t.page.waitForSelector('tr[data-el^="objednavka-"]'); await t.page.waitForTimeout(300);
    eq(await cislo(t.page, '.status-chips .chip[aria-pressed="true"] .n'), objednavek, 'objednávky po kliknutí');
  },
  'řádek K vyřízení ukáže po kliknutí přesně tolik objednávek, i když zůstalo staré hledání': async ({ open, eq }) => {
    const t = await open({ route: 'objednavky', wait: 1500 });
    await t.page.fill('[data-k="orders-q"]', '3488'); await t.page.waitForTimeout(300); await t.go('dnes', 1500);
    for (const k of ['tisk', 'stoji']) {
      const ceka = await cislo(t.page, `[data-el="ukol-${k}"] .flow-title`);
      await t.page.click(`[data-el="ukol-${k}"]`); await t.page.waitForTimeout(600);
      eq(await t.page.locator('tr[data-el^="objednavka-"]').count(), ceka, k);
      await t.go('dnes', 600);
    }
  },
  'počet konverzací souhlasí se Zprávami': async ({ open, eq }) => {
    const t = await dnes(open), ceka = await cislo(t.page, '[data-el="ukol-zpravy"] .flow-title');
    eq(await cislo(t.page, '.lede b'), ceka, 'věta nahoře');
    eq(await cislo(t.page, 'a[href="#/inbox"] .nav-count'), ceka, 'menu');
  },
  'odškrtnutý mail zmizí hned, jde vrátit, a po chybě se vrátí sám': async ({ open, ok, eq, RpcError }) => {
    const t = await dnes(open, { delay: { admin_hori_done: 900 } }), radek = prvni(t, 'Chce peníze zpět').first();
    const pred = await cislo(t.page, '#h-hori + .meta');
    await radek.locator('.check').first().click(); await t.page.waitForTimeout(150);
    eq(await cislo(t.page, '#h-hori + .meta'), pred - 1, 'hned po ťuknutí');
    await t.page.waitForTimeout(1600);
    await t.page.click('[data-el="hori"] details summary'); await t.page.locator('[data-change="hori-mail-undo"]').first().click({ force: true }); await t.page.waitForTimeout(1600);
    eq(await cislo(t.page, '#h-hori + .meta'), pred, 'po vrácení');
    const x = await dnes(open, { rpc: { admin_hori_done: () => { throw new RpcError('X_SELHALO'); } } });
    await prvni(x, 'Chce peníze zpět').first().locator('.check').first().click(); await x.page.waitForTimeout(700);
    eq(await cislo(x.page, '#h-hori + .meta'), pred, 'po chybě'); ok(/neuložilo/.test(await text(x.page, '.toast')), 'hláška'); ok(!/X_SELHALO/.test(await text(x.page, '.toast')), 'kód v hlášce');
    eq(await prvni(x, 'Chce peníze zpět').first().locator('input').first().isChecked(), false, 'políčko po chybě');
  },
  'dvojklik na Přidat do Hoří zapíše jeden řádek a chyba nesmaže napsaný text': async ({ open, eq, RpcError }) => {
    const t = await dnes(open, { delay: { admin_urgent_save: 700 } });
    await t.page.fill('.hori-new [name=order]', '3444'); await t.page.fill('.hori-new [name=note]', 'Zavolat');
    await t.page.locator('.hori-new').evaluate(f => { f.requestSubmit(); document.querySelector('.hori-new').requestSubmit(); setTimeout(() => document.querySelector('.hori-new').requestSubmit(), 200); }); await t.page.waitForTimeout(1900);
    eq(n(t, 'admin_urgent_save'), 1, 'počet zápisů'); eq(await t.page.inputValue('.hori-new [name=note]'), '', 'pole po uložení');
    const x = await dnes(open, { rpc: { admin_urgent_save: () => { throw new RpcError('X_SELHALO'); } } });
    await x.page.fill('.hori-new [name=order]', '3444'); await x.page.fill('.hori-new [name=note]', 'Zavolat'); await x.page.press('.hori-new [name=note]', 'Enter'); await x.page.waitForTimeout(600);
    eq(await x.page.inputValue('.hori-new [name=note]'), 'Zavolat', 'text po chybě');
  },
  'výpadek: Hoří neřekne „nic nehoří“ a práce v něm jde dál, i když stav výroby nejde načíst': async ({ open, ok, RpcError }) => {
    const spadlo = () => { throw new RpcError('X_SELHALO'); };
    const t = await open({ route: 'dnes', rpc: { admin_urgent_mails: spadlo, admin_urgent_list: spadlo } }); await t.page.waitForSelector('[data-el="hori"] .note', { timeout: 8000 }).catch(() => {});
    ok(!/nic nehoří/.test(await text(t.page, '[data-el="hori"]')), 'tvrdí, že nic nehoří'); ok(/nepodařilo načíst/.test(await text(t.page, '[data-el="hori"]')), 'hláška');
    const x = await open({ route: 'dnes', rpc: { admin_orders_with_fulfilment: spadlo, admin_orders_fast: spadlo } }); await x.page.waitForSelector('.a-prace [data-act="dnes-reload"]', { timeout: 8000 });
    ok(await x.page.locator('.hori > li').count() > 0, 'Hoří chybí'); ok(await x.page.locator('.a-prace [data-act="dnes-reload"]').count() === 1, 'chybí Zkusit znovu');
  },
  'vrácené peníze: po potvrzení se rozhodne jednou a řádek zmizí': async ({ open, eq }) => {
    const t = await dnes(open, { delay: { admin_order_refund_resolve: 800 } });
    await t.page.locator('[data-act="refund-continue"]').first().click(); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(200);
    eq(await t.page.locator('[data-act="refund-continue"]').count(), 0, 'řádek hned po potvrzení'); await t.page.waitForTimeout(1600);
    eq(n(t, 'admin_order_refund_resolve'), 1, 'zápisů'); eq(await t.page.locator('[data-act="refund-continue"]').count(), 0, 'řádek po uložení');
  },
  'Použít odpověď nepřepíše vlastní rozepsaný text bez zeptání': async ({ open, ok, eq }) => {
    const t = await dnes(open, { rpc: { admin_support_get: ({ p_id }) => ({ message: { id: p_id, from_email: 'a@example.cz', received_at: new Date().toISOString(), status: 'awaiting_approval' }, draft: { id: 'k1', status: 'pending', body_text: 'x', attachments: [] }, actions: [], thread: [] }), admin_support_attachments: () => [] } });
    await t.page.evaluate(() => localStorage.setItem('atelier.inbox.edit:k1', JSON.stringify({ body: 'Můj rozepsaný text' })));
    await prvni(t, 'Chce peníze zpět').first().locator('.hori-main').click(); await t.page.waitForTimeout(500);
    await t.page.click('[data-act="hori-use"]'); await t.page.waitForSelector('[data-el="prepsat-odpoved"]'); await t.page.keyboard.press('Escape'); await t.page.waitForTimeout(300);
    ok(/rozepsaný/.test(await t.page.evaluate(() => localStorage.getItem('atelier.inbox.edit:k1'))), 'text přepsaný'); eq(new URL(t.page.url()).hash, '#/dnes', 'zůstal na Dnes');
  },
  'iPhone SE: první obrazovka ukáže Hoří i počty, nic menší než 12 px a nic nepřečuhuje': async ({ open, ok, eq }) => {
    const dlouhy = [{ id: 1, order_name: '#3401', note: 'Hotová položka s velmi dlouhou poznámkou, která se na úzký telefon nevejde', done: true }, { id: 2, order_name: '#3402', note: 'NejdelsiSlovoBezJedineMezeryKtereNekdoOmylemVlozilDoPoznamky', done: false }];
    const t = await dnes(open, { device: 'iPhone SE', rpc: { admin_urgent_list: () => dlouhy } }); await t.page.click('[data-el="hori"] details summary'); await t.page.waitForTimeout(200);
    ok((await t.page.locator('.dnes-pocty').boundingBox()).y < 200, 'počty nejsou nahoře'); ok((await t.page.locator('.hori > li').first().boundingBox()).y < 300, 'Hoří není na první obrazovce');
    const m = await t.page.evaluate(() => ({ siroko: Math.max(innerWidth, document.documentElement.scrollWidth) - screen.width, /* telefon při přetečení roztáhne i innerWidth */ vyska: document.documentElement.scrollHeight / innerHeight, male: [...document.querySelectorAll('.dnes *')].filter(e => e.offsetParent && [...e.childNodes].some(c => c.nodeType === 3 && c.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map(e => e.className + ':' + e.textContent.slice(0, 20)) }));
    eq(m.siroko, 0, 'šířka'); eq(m.male, [], 'malé písmo'); ok(m.vyska < 6, 'stránka má ' + m.vyska.toFixed(1) + ' obrazovek');
    eq(n(t, 'admin_team_payouts'), 0, 'sbalené peníze se nenačítají');
  },
};
