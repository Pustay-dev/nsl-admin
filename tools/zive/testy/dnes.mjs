// Dnes: čísla souhlasí s tím, co je po kliknutí, a akce v Hoří se neztratí ani neprovedou dvakrát.
import { items } from '../data/10-objednavky.mjs';
const cislo = async (page, sel) => Number((await page.locator(sel).first().innerText()).replace(/[^\d]/g, ''));
const text = (page, sel) => page.locator(sel).first().innerText();
const n = (t, name, f = () => true) => t.calls.filter(c => c.name === name && f(c.args)).length;
// Stránka je hotová, až jsou na ní všechny tři zdroje (Hoří, výroba, Zprávy); pevné čekání na vytíženém stroji nestačí.
const dnes = async (open, o = {}) => { const t = await open({ route: 'dnes', wait: 300, ...o }); for (const s of ['.hori > li', '#h-batch', '[data-el="ukol-zpravy"]', '[data-el="focus-board"] .task']) await t.page.waitForSelector(s, { timeout: 15000 }); await t.page.waitForTimeout(300); return t; };
const prvni = (t, co) => t.page.locator('.hori > li', { hasText: co });

export const testy = {
  'karta Kontrola říká stejné číslo jako stránka Kontrola, i po rozhodnutí; bez várky zůstane počet portrétů': async ({ open, eq, ok, RpcError }) => {
    const t = await dnes(open), sekce = async nazev => Number((await t.page.locator('.vd-list .vd-sec', { hasText: nazev }).innerText({ timeout: 3000 }).catch(() => '0')).replace(/[^\d]/g, ''));
    const over = async kdy => {
      await t.page.waitForFunction(() => /na vás/.test(document.querySelector('#h-batch')?.textContent)); await t.page.waitForTimeout(500);
      const ceka = await cislo(t.page, '#h-batch'), sub = await text(t.page, '.hero-sub'), samy = Number(sub.match(/(\d+) odejd/)?.[1]);
      await t.page.click('[data-el="zkontrolovat"]'); await t.page.waitForSelector('.vd-list'); await t.page.waitForTimeout(700);
      eq(ceka, await sekce(/ke schválení/i), 'čeká na vás ' + kdy); eq(samy, await cislo(t.page, '.vd-hero .vd-ring'), 'odejde samo ' + kdy); return ceka;
    };
    const cekaji = items(t.state).filter(i => i.production === 'awaiting_qc').length;
    eq(Number((await t.page.waitForFunction(() => document.querySelector('.hero-sub')?.textContent.match(/Celkem (\d+)/)?.[1]).then(h => h.jsonValue()))), cekaji, 'portrétů celkem');
    const pred = await over('na začátku');
    // jednu z nich někdo pustí a Kontrola už to ví: Dnes hned potom nesmí ukázat svůj starší stav
    const jde = (await t.page.evaluate(async () => (await (await import('/atelier/js/data/api.js')).batchToday()).orders)).find(o => o.plan?.forceable && !o.plan.drop.length && !o.mark);
    t.state.varka.marks[jde.order] = { mark: 'in', at: Date.now() };
    await t.page.evaluate(async () => { const { ui, set } = await import('/atelier/js/ui.js'); ui.f.vd.at = 0; set({}); }); await t.page.waitForTimeout(900); await t.go('dnes', 600);
    eq(await over('po rozhodnutí'), pred - 1, 'po rozhodnutí');
    const x = await open({ route: 'dnes', wait: 1500, rpc: { admin_batch_today: () => { throw new RpcError('X_SELHALO'); } } }); await x.page.waitForSelector('#h-batch');
    eq(await cislo(x.page, '#h-batch'), cekaji, 'bez várky'); ok(/portrét/.test(await text(x.page, '#h-batch')), 'bez várky mluví o portrétech');
  },
  '„Do Kontroly“ u schválených otevře Kontrolu na schválené objednávce': async ({ open, eq, ok }) => {
    const t = await dnes(open, { device: 'iPhone SE' }), schvalene = items(t.state).filter(i => i.production === 'ready_to_print').map(i => i.order_name);
    await t.page.click('[data-el="ukol-tisk"] ~ .flow-go'); await t.page.waitForSelector('#vd-focus'); await t.page.waitForTimeout(600);
    eq(new URL(t.page.url()).hash, '#/varka', 'stránka'); const nazev = (await text(t.page, '#vd-focus')).match(/#\d+/)?.[0]; ok(schvalene.includes(nazev), 'otevřená je ' + nazev);
    ok(await t.page.locator('[data-act="vd-send"]').isVisible(), 'chybí Odeslat hned');
  },
  'co člověk právě zapsal do Hoří, je hned vidět; „Řešíme“ není na konci, „Dorazí později“ ano': async ({ open, eq, ok }) => {
    const H = 36e5, r = (id, note, h, outcome = null) => ({ id, order_name: '#34' + id, note, done: false, created_at: new Date(Date.now() - h * H).toISOString(), outcome });
    for (const device of ['pc', 'iPhone SE']) {
      const l = [r(10, 'Dorazí', 1, 'dorazi'), r(11, 'Vracíme', 2, 'vraceni'), r(12, 'Řešíme GLS', 3, 'resime'), ...[4, 5, 6, 7, 8].map(h => r(10 + h, 'Starší ' + h, h * 10))];
      const t = await dnes(open, { device, rpc: { admin_urgent_list: () => l, admin_urgent_save: a => { const n = { ...r(99, a.p_note, 0), order_name: a.p_order_name }; l.push(n); return n; } } });
      const radky = () => t.page.locator('.hori .hori-text > b').allInnerTexts();
      eq((await radky())[0], 'Řešíme GLS', 'první řádek'); const limit = (await radky()).length;
      if (device !== 'pc') await t.page.click('[data-act="hori-new"]');
      await t.page.fill('.hori-new [name=order]', '#3490'); await t.page.fill('.hori-new [name=note]', 'Volat hned'); await t.page.press('.hori-new [name=note]', 'Enter'); await t.page.waitForTimeout(1000);
      eq((await radky())[0], 'Volat hned', 'nový řádek ' + device); eq((await radky()).length, limit, 'počet řádků ' + device);
      const b = await t.page.locator('.hori > li').first().boundingBox(), h = t.page.viewportSize().height; ok(b.y >= 0 && b.y + b.height < h - 60, 'řádek mimo obrazovku ' + device + ' ' + JSON.stringify(b));
      await t.page.click('[data-act="hori-vse"]'); await t.page.waitForTimeout(200); eq((await radky()).slice(-2), ['Dorazí', 'Vracíme'], 'vyřešené na konci');
      await t.close();
    }
  },
  'peníze: staré nebo neobnovené číslo řekne, z kdy je, a po obnově údaj zmizí': async ({ open, eq, ok, RpcError }) => {
    let padej = false; const { rpc } = await import('../data/20-penize.mjs'), puvodni = rpc.admin_finance_summary_v3 || (await import('../data/20-dnes.mjs')).rpc.admin_finance_summary_v3;
    const t = await dnes(open, { rpc: { admin_finance_summary_v3: (...a) => { if (padej) throw new RpcError('statement timeout'); return puvodni(...a); } } }), znovu = () => t.page.evaluate(async () => (await import('/atelier/js/remote.js')).reload('finance'));
    await t.page.waitForSelector('[data-el="projekt"] .proj-legend'); eq(await t.page.locator('.stav-z').count(), 0, 'čerstvá data');
    padej = true; await znovu(); await t.page.waitForSelector('[data-el="projekt"] .stav-z', { timeout: 8000 }); await t.page.waitForSelector('[data-el="graf-zisku"] .stav-z', { timeout: 3000 });
    ok(/^stav z \d{1,2}:\d{2}$/.test((await text(t.page, '.stav-z')).replace(/\s/g, ' ')), await text(t.page, '.stav-z')); eq(await t.page.locator('[data-el="vyplaty"] .stav-z').count(), 0, 'výplaty se obnovily');
    padej = false; await t.page.click('[data-act="dnes-reload"]'); await t.page.waitForFunction(() => !document.querySelector('.stav-z'), null, { timeout: 9000 });
    // Uložené číslo starší než 10 minut, které server ještě nepotvrdil: totéž bez chyby.
    await t.page.evaluate(async () => { const m = await import('/atelier/js/remote.js'), r = m.use('finance', async () => null); r.okAt = Date.now() - 3 * 864e5; r.at = Date.now(); });
    await t.page.waitForSelector('[data-el="projekt"] .stav-z', { timeout: 8000 }); ok(/\d+\. \d+\. \d/.test((await text(t.page, '.stav-z')).replace(/\s/g, ' ')), 'chybí datum: ' + await text(t.page, '.stav-z'));
  },
  'texty: množné číslo, tlačítko Claude na telefonu má nápis, štítek Návrh jde přečíst': async ({ open, eq, ok }) => {
    const t = await dnes(open, { device: 'iPhone SE' });
    const r = await t.page.evaluate(async () => { const { attention } = await import('/atelier/js/live.js'), z = [1, 2, 3].map(id => ({ id, stav: 'blocked', cislo: '#' + id, duvod: 'PRINT_INPUT_INVALID' })), a = attention({ zaseknute: z }, { konv: { n: 4, selhalo: 2, koncept: 2, rucne: 0 } }); return a.map(x => (x.title + '|' + x.sub).replace(/\s/g, ' ')); });
    eq(r, ['3 objednávky stojí a čekají na rozhodnutí|#1: Podklady pro tisk nejsou v pořádku · #2: Podklady pro tisk nejsou v pořádku · #3: Podklady pro tisk nejsou v pořádku', '4 konverzace čekají na odpověď|2 mají potíž s odesláním, 2 mají hotový návrh.'], 'texty');
    ok(/Claude/.test(await text(t.page, '.hori-ask')), 'tlačítko bez nápisu'); const b = await t.page.locator('.hori-ask').first().boundingBox(); ok(b.height >= 44 && b.x + b.width <= 320, JSON.stringify(b));
    await t.page.click('[data-act="hori-vse"]'); await t.page.waitForSelector('.hori-state.is-ready');
    const k = await t.page.evaluate(() => { const c = getComputedStyle(document.querySelector('.hori-state.is-ready')), L = s => { const v = s.match(/[\d.]+/g).slice(0, 3).map(x => x / 255).map(x => (x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4)); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; }, [x, y] = [L(c.color), L(c.backgroundColor)].sort((p, q) => q - p); return (x + .05) / (y + .05); });
    ok(k >= 4.5, 'kontrast ' + k.toFixed(2));
  },
  'řádek K vyřízení ukáže po kliknutí přesně tolik objednávek, i když zůstalo staré hledání': async ({ open, eq }) => {
    const t = await open({ route: 'objednavky', wait: 1500 });
    await t.page.fill('[data-k="orders-q"]', '3488'); await t.page.waitForTimeout(300); await t.go('dnes', 1500);
    for (const k of ['tisk', 'stoji']) {
      const ceka = await cislo(t.page, `[data-el="ukol-${k}"] .flow-title`);
      await t.page.click(`[data-el="ukol-${k}"]`); await t.page.waitForTimeout(600);
      eq(await t.page.locator('.ob-karta').count(), ceka, k);
      await t.go('dnes', 600);
    }
  },
  'počet konverzací souhlasí se Zprávami': async ({ open, eq }) => {
    const t = await dnes(open), ceka = await cislo(t.page, '[data-el="ukol-zpravy"] .flow-title');
    eq(await cislo(t.page, '.lede b'), ceka, 'věta nahoře');
    await t.go('prace', 1500); eq(await cislo(t.page, '[data-el="druh-zprava"] b'), ceka - 1, 'Práce'); // jedné odpověď teprve píše Tužka (pise.se.koncept@), s tou se nedá nic dělat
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
    await t.page.evaluate(() => localStorage.setItem('atelier.inbox.edit:k1', JSON.stringify({ body: 'Můj rozepsaný text', at: Date.now() })));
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
