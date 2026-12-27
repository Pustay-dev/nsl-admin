// Společný základ: hledání, překreslování bez ztráty textu, záchrana spadlé akce, výpadek sítě, kolečko.
const hledej = async (p, q) => { await p.fill('[data-k="pal-q"]', q); await p.waitForTimeout(250); return p.$$eval('.pal-item', x => x.map(y => y.innerText.replace(/\s+/g, ' ').trim())); };
// Stránka je v klidu, když se půl vteřiny nepřekreslila (na vytíženém stroji dočítá déle).
const klid = async p => { for (let i = 0; i < 20; i++) { await p.evaluate(() => { const x = document.querySelector('#main').firstElementChild; if (x) x._klid = 1; }); await p.waitForTimeout(500); if (await p.evaluate(() => document.querySelector('#main').firstElementChild?._klid === 1 && !document.querySelector('#main .skeleton'))) return; } };
const krok = p => p.waitForTimeout(300);
export const testy = {
  'hledání najde objednávku podle čísla, jména bez diakritiky, telefonu i kódu portrétu': async ({ open, ok }) => {
    const { page: p } = await open({ device: 'pc', route: 'kalendar' });
    await p.keyboard.press('Control+k'); await p.waitForTimeout(500);
    for (const q of ['3478', '#3478', '# 3478', '600 000 112', '+420600000112']) ok((await hledej(p, q))[0]?.startsWith('#3478'), 'nenašlo ' + q);
    ok((await hledej(p, 'nemcova')).some(x => x.includes('Lucie Němcová')), 'jméno bez diakritiky');
    ok((await hledej(p, '10712')).some(x => x.includes('portrét 10712')), 'kód portrétu');
    await p.keyboard.press('Enter'); await krok(p);
    ok(/[?&]o=\d+/.test(p.url()), 'Enter neotevřel objednávku: ' + p.url());
  },
  'hledání řekne, že se seznam načítá, a po načtení výsledek ukáže': async ({ open, ok }) => {
    const { page: p } = await open({ device: 'iPhone SE', route: 'kalendar', delay: { admin_orders_with_fulfilment: 2500, admin_support_list: 2500 } });
    await p.click('.topbar [data-act="palette"]'); await p.waitForSelector('.palette'); await p.fill('[data-k="pal-q"]', '3478'); await krok(p);
    const t = await p.textContent('.palette'); ok(/Načítám/.test(t), 'mlčí při načítání'); ok(!/Nic jsme nenašli/.test(t), 'tvrdí, že nic není');
    await p.waitForFunction(() => /#3478/.test(document.querySelector('.pal-list').textContent), null, { timeout: 8000 });
  },
  'hledání při chybě serveru řekne, co se nenačetlo, a nabídne opakování': async ({ open, RpcError, ok }) => {
    let pad = true;
    const { page: p } = await open({ device: 'pc', route: 'kalendar', rpc: { admin_support_list: () => { if (pad) throw new RpcError('SERVER_DOWN'); return { rows: [], counts: {} }; } } });
    await p.keyboard.press('Control+k'); await krok(p); ok(/Nepodařilo se načíst zprávy/.test(await p.textContent('.palette')), 'chyba se neukázala');
    pad = false; await p.click('[data-act="pal-znovu"]'); await p.waitForFunction(() => !/Nepodařilo/.test(document.querySelector('.palette').textContent), null, { timeout: 4000 });
  },
  'překreslení na pozadí nesmaže rozepsaný text, fokus ani kurzor': async ({ open, ok, eq }) => {
    const { page: p } = await open({ device: 'pc', route: 'kalendar' });
    await p.evaluate(async () => { // pole, které si obrazovka nepamatuje, vložené do stránky přes její vlastní překreslení
      const main = document.querySelector('#main'), { vymen } = await import('./js/kresleni.js'); window._v = n => vymen(main, `<div class="page"><h1>Zpráv ${n}</h1><form data-submit="zk"><div><input name="poznamka" value=""><textarea name="text"></textarea></div></form></div>`); window._v(1);
    });
    await p.fill('[name="poznamka"]', 'první pole'); await p.click('[name="text"]'); await p.keyboard.type('rozepsaný text'); await p.keyboard.press('ArrowLeft');
    const s = await p.evaluate(() => { const el = document.activeElement; window._v(2); return { h: document.querySelector('#main h1').textContent, stejne: el === document.activeElement, v: el.value, c: el.selectionStart, jine: document.querySelector('[name="poznamka"]').value }; });
    eq(s, { h: 'Zpráv 2', stejne: true, v: 'rozepsaný text', c: 13, jine: 'první pole' });
    await p.evaluate(() => document.querySelector('form').requestSubmit()); await p.evaluate(() => window._v(3));
    eq(await p.inputValue('[name="text"]'), '', 'po odeslání se text nesmí vrátit');
  },
  'změna počtu v menu nepřekreslí stránku': async ({ open, ok }) => {
    let n = 1;
    const { page: p } = await open({ device: 'pc', route: 'objednavky', rpc: { admin_web_proposals: () => ({ pending: n, rows: [] }) } });
    await klid(p); await p.evaluate(() => { document.querySelector('#main .page')._znacka = 1; });
    const pred = await p.textContent('[data-el="nav-navrhy"]'); n = 7;
    await p.evaluate(async () => (await import('./js/remote.js')).reload('web-proposals')); await p.waitForTimeout(600);
    ok(await p.textContent('[data-el="nav-navrhy"]') !== pred, 'počet se nezměnil'); ok(await p.evaluate(() => document.querySelector('#main .page')._znacka === 1), 'stránka se zbytečně překreslila');
  },
  'spadlá akce i odmítnutý slib skončí českou hláškou': async ({ open, ok }) => {
    const t = await open({ device: 'pc', route: 'kalendar' }), p = t.page;
    await p.evaluate(async () => { const { default: k } = await import('./js/screens/kalendar.js'); k.act.zkA = () => { null.x; }; k.act.zkB = async () => { throw new Error('INTERNAL_CODE_X'); }; for (const a of ['zkA', 'zkB']) document.querySelector('#main .page').insertAdjacentHTML('afterbegin', `<button data-act="${a}">${a}</button>`); });
    for (const a of ['zkA', 'zkB']) { await p.click(`[data-act="${a}"]`); await krok(p); const h = await p.textContent('#toasts'); ok(/Akce se nedokončila/.test(h), a + ' bez hlášky'); ok(!/INTERNAL|null/.test(h), 'vnitřní kód v hlášce'); await p.click('[data-act="toast-close"]'); }
    t.errors.length = 0; // chyby jsou v téhle zkoušce schválně
  },
  'pád jedné stránky nechá menu a ostatní stránky fungovat': async ({ open, ok }) => {
    const t = await open({ device: 'pc', route: 'dnes' }), p = t.page;
    await p.evaluate(async () => { const { default: k } = await import('./js/screens/kalendar.js'); k.render = () => { throw new Error('x'); }; });
    await t.go('kalendar'); ok(/nepodařilo zobrazit/.test(await p.textContent('#main')), 'chybí hláška'); await p.click('[data-el="nav-objednavky"]'); await krok(p);
    ok(/Objednávky/.test(await p.textContent('#main h1')), 'menu přestalo fungovat'); t.errors.length = 0;
  },
  'potvrzení: Zpět v prohlížeči ho zruší a akce neproběhne; druhé ťuknutí nespustí nic pod ním': async ({ open, ok, eq }) => {
    const t = await open({ device: 'pc', route: 'dnes' }), p = t.page; await t.go('kalendar');
    await p.evaluate(async () => { const { confirm } = await import('./js/ui.js'); window._c = 'čeká'; confirm({ title: 'Opravdu?' }).then(v => { window._c = v; }); }); await p.waitForTimeout(700);
    await p.goBack(); await krok(p); eq(await p.evaluate(() => window._c), false, 'odpověď'); ok(!(await p.$('.dialog')), 'okno zůstalo viset');
    await p.evaluate(async () => { const { confirm } = await import('./js/ui.js'); const { default: d } = await import('./js/screens/dnes.js'); window._pod = 0; d.act.zkPod = () => { window._pod++; }; confirm({ title: 'Opravdu?' }).then(v => { window._c = v; }); });
    await p.waitForSelector('[data-act="modal-ok"]'); const b = await (await p.$('[data-act="modal-ok"]')).boundingBox();
    await p.evaluate(([x, y]) => { const el = document.createElement('button'); el.dataset.act = 'zkPod'; el.textContent = 'pod'; el.id = 'pod'; el.style.cssText = `position:fixed;left:${x - 40}px;top:${y - 20}px;width:80px;height:40px;z-index:1`; document.body.append(el); }, [b.x + b.width / 2, b.y + b.height / 2]);
    await p.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2); await p.waitForTimeout(600); eq(await p.evaluate(() => [window._c, window._pod]), [true, 0], 'dvojklik');
    await p.click('#pod'); eq(await p.evaluate(() => window._pod), 1, 'běžný klik musí projít');
  },
  'výpadek sítě ukáže proužek, návrat ho zase schová': async ({ open, ok }) => {
    const { page: p, ctx } = await open({ device: 'iPhone SE', route: 'objednavky' });
    await ctx.setOffline(true); await krok(p); ok(/Bez připojení/.test(await p.innerText('#sit')), 'mlčí');
    ok(await p.evaluate(() => document.querySelector('.topbar').getBoundingClientRect().top >= document.querySelector('#sit').getBoundingClientRect().bottom - 1), 'proužek zakrývá horní lištu');
    await ctx.setOffline(false); await p.waitForTimeout(3000); ok(!(await p.isVisible('#sit')), 'proužek zůstal');
  },
  'telefon: sousední stránka v kolečku je na jedno ťuknutí a kolečko nezakrývá konec stránky': async ({ open, ok }) => {
    const { page: p } = await open({ device: 'iPhone SE', route: 'varka' });
    await p.tap('.wi[aria-label^="Tisk"]'); await p.waitForTimeout(900); ok(p.url().endsWith('#/tisk'), 'jedno ťuknutí neotevřelo Tisk: ' + p.url());
    for (const r of ['objednavky', 'provoz']) {
      await p.evaluate(x => { location.hash = '#/' + x; }, r); await p.waitForTimeout(400); await klid(p);
      const pod = await p.evaluate(async () => { scrollTo(0, 1e6); await new Promise(z => setTimeout(z, 200)); const w = document.querySelector('.wheel-lens-bg').getBoundingClientRect(); return [...document.querySelectorAll('#main button, #main a')].filter(e => { const b = e.getBoundingClientRect(); return e.checkVisibility() && b.width && b.bottom > w.top && b.top < innerHeight; }).map(e => e.textContent.trim().slice(0, 30)); });
      ok(!pod.length, r + ': pod kolečkem zůstalo ' + pod.join(', '));
    }
  },
  'po vypršení přihlášení je tlačítko Přihlásit volné a e-mail při překreslení nezmizí': async ({ open, ok, eq }) => {
    const { page: p } = await open({ device: 'iPhone SE', route: 'varka' });
    await p.evaluate(async () => { const { auth } = await import('./js/auth.js'); auth.step = 'login'; (await import('./js/ui.js')).refresh(); }); await krok(p);
    ok(!(await p.isVisible('.wheel-lens-bg')), 'kolečko leží přes přihlášení'); await p.fill('#g-email', 'a@b.cz');
    await p.evaluate(async () => (await import('./js/ui.js')).refresh()); await krok(p); eq(await p.inputValue('#g-email'), 'a@b.cz');
    await p.evaluate(async () => { const { auth } = await import('./js/auth.js'); auth.step = 'ok'; (await import('./js/ui.js')).refresh(); }); await krok(p);
    ok(await p.isVisible('#main h1'), 'po přihlášení se stránka nevrátila');
  },
  'překreslení mezi stiskem a puštěním tlačítka nespolkne klepnutí': async ({ open, eq }) => {
    const { page: p } = await open({ device: 'pc', route: 'kalendar' }); await klid(p);
    await p.evaluate(async () => { const { default: k } = await import('./js/screens/kalendar.js'); const puv = k.render; window._n = 0; window._t = 0; k.act.zkT = () => { window._t++; }; k.render = c => `<button data-act="zkT" id="zkt">kus ${window._n}</button>` + puv(c); (await import('./js/ui.js')).refresh(); }); await krok(p);
    await p.hover('#zkt'); await p.mouse.down(); await p.evaluate(async () => { window._n++; (await import('./js/ui.js')).refresh(); }); await p.waitForTimeout(60); await p.mouse.up(); await krok(p);
    eq(await p.evaluate(() => [window._t, document.querySelector('#zkt').textContent]), [1, 'kus 1']);
  },
  'přidržená klávesa neopakuje akci': async ({ open, eq }) => {
    const { page: p } = await open({ device: 'pc', route: 'kalendar' });
    await p.evaluate(async () => { const { default: k } = await import('./js/screens/kalendar.js'); window._k = 0; k.keys = e => { if (e.key === 'a') window._k++; }; document.activeElement?.blur(); });
    await p.keyboard.down('a'); await p.keyboard.down('a'); await p.keyboard.down('a'); await p.keyboard.up('a'); eq(await p.evaluate(() => window._k), 1);
  },
};
