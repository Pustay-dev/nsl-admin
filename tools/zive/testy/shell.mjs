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
  'změna počtu u Práce nepřekreslí stránku': async ({ open, ok, eq }) => {
    const { page: p, go } = await open({ device: 'pc', route: 'prace/adresa', wait: 2500 }), cislo = async () => Number(await p.textContent('[data-el="misto-prace"] b'));
    await p.waitForSelector('.ukol[data-ukol]'); const klic = await p.getAttribute('.ukol', 'data-ukol');
    await go('kalendar', 800); await klid(p); const pred = await cislo(); await p.evaluate(() => { document.querySelector('#main .page')._znacka = 1; });
    await p.evaluate(async k => { localStorage.setItem('atelier.prace.zitra', JSON.stringify({ [k]: { do: Date.now() + 9e6, sig: '' } })); (await import('./js/ui.js')).refresh(); }, klic); await krok(p);
    eq(await cislo(), pred - 1, 'číslo u Práce'); ok(await p.evaluate(() => document.querySelector('#main .page')._znacka === 1), 'stránka se zbytečně překreslila');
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
    await t.go('kalendar'); ok(/nepodařilo zobrazit/.test(await p.textContent('#main')), 'chybí hláška'); await p.click('[data-el="misto-objednavky"]'); await krok(p);
    ok(/Koho hledáš/.test(await p.textContent('#main h1')), 'menu přestalo fungovat'); t.errors.length = 0;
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
  'telefon: každé ze tří míst je na jedno ťuknutí, celé v obrazovce a nezakrývá konec stránky': async ({ open, ok, eq }) => {
    for (const device of ['iPhone SE', 'iPhone 15 Pro']) {
      const { page: p, close } = await open({ device, route: 'objednavky', wait: 1200 });
      for (const [r, h] of [['prace', '#/prace'], ['firma', '#/firma'], ['objednavky', '#/objednavky']]) { await p.tap(`[data-el="misto-${r}"]`); await p.waitForTimeout(500); ok(p.url().endsWith(h), 'jedno ťuknutí neotevřelo ' + r); eq(await p.getAttribute(`[data-el="misto-${r}"]`, 'aria-current'), 'page'); }
      const v = await p.evaluate(() => [...document.querySelectorAll('.spod a')].map(e => { const b = e.getBoundingClientRect(), t = e.querySelector('span').getBoundingClientRect(); return { l: b.left, r: b.right, d: b.bottom, h: b.height, uvnitr: t.left >= b.left && t.right <= b.right }; })), [w, h] = await p.evaluate(() => [innerWidth, innerHeight]);
      eq(v.length, 3); v.forEach((x, i) => ok(x.l >= 0 && x.r <= w && x.d <= h && x.h >= 44 && x.uvnitr && (!i || x.l >= v[i - 1].r), `${device}: místo ${i + 1} se nevejde`));
      for (const r of ['objednavky', 'provoz', 'firma', 'finance']) {
        await p.evaluate(x => { location.hash = '#/' + x; }, r); await p.waitForTimeout(400); await klid(p);
        const pod = await p.evaluate(async () => { scrollTo(0, 1e6); await new Promise(z => setTimeout(z, 200)); const w = document.querySelector('.spod').getBoundingClientRect(); return [...document.querySelectorAll('#main button, #main a')].filter(e => { const b = e.getBoundingClientRect(); return e.checkVisibility() && b.width && b.bottom > w.top + 1 && b.top < innerHeight; }).map(e => e.textContent.trim().slice(0, 30)); });
        ok(!pod.length, `${device} ${r}: pod lištou zůstalo ${pod.join(', ')}`);
      }
      await close();
    }
  },
  'po vypršení přihlášení je tlačítko Přihlásit volné a e-mail při překreslení nezmizí': async ({ open, ok, eq }) => {
    const { page: p } = await open({ device: 'iPhone SE', route: 'varka' });
    await p.evaluate(async () => { const { auth } = await import('./js/auth.js'); auth.step = 'login'; (await import('./js/ui.js')).refresh(); }); await krok(p);
    ok(!(await p.isVisible('.spod')), 'menu leží přes přihlášení'); await p.fill('#g-email', 'a@b.cz');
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
  'dvojí ťuknutí nepotvrdí okno, které se pod prstem teprve otevřelo; jinde a později potvrzení projde hned': async ({ open, eq }) => {
    const { page: p } = await open({ device: 'iPhone SE', route: 'kalendar' }); await klid(p);
    const okno = async posun => { // tlačítko, které okno otevírá, leží přesně tam (nebo o kus výš), kde se objeví „Potvrdit“
      await p.evaluate(async () => { const { confirm, settle } = await import('./js/ui.js'); confirm({ title: 'Odeslat?' }); window._zavri = () => settle(false); }); await p.waitForSelector('[data-act="modal-ok"]'); await p.waitForTimeout(500);
      const b = await (await p.$('[data-act="modal-ok"]')).boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
      await p.evaluate(async ([x, y]) => { window._zavri(); const { confirm } = await import('./js/ui.js'), { default: k } = await import('./js/screens/kalendar.js'); window._c = 'čeká'; k.act.zkO = () => { confirm({ title: 'Odeslat?' }).then(v => { window._c = v; }); };
        document.querySelector('#zko')?.remove(); const el = document.createElement('button'); el.id = 'zko'; el.dataset.act = 'zkO'; el.textContent = 'x'; el.style.cssText = `position:fixed;left:${x - 25}px;top:${y - 25}px;width:50px;height:50px;z-index:40`; document.querySelector('.shell').append(el); }, [x, y - posun]); await krok(p);
      await p.touchscreen.tap(x, y - posun); await p.waitForSelector('[data-act="modal-ok"]'); return [x, y];
    };
    const stav = () => p.evaluate(() => [window._c, !!document.querySelector('[data-act="modal-ok"]')]);
    let [x, y] = await okno(0); await p.touchscreen.tap(x, y); await p.waitForTimeout(150); eq(await stav(), ['čeká', true], 'druhé ťuknutí');
    await p.waitForTimeout(450); await p.touchscreen.tap(x, y); await krok(p); eq(await stav(), [true, false], 'potvrzení po přečtení');
    [x, y] = await okno(120); await p.touchscreen.tap(x, y); await krok(p); eq(await stav(), [true, false], 'jinde na obrazovce hned');
  },
  'pod zvětšenou fotkou nejde klávesnicí schválit portrét: Tab zůstává ve fotce': async ({ open, ok }) => {
    const { page: p, calls } = await open({ device: 'pc', route: 'varka', wait: 1500 });
    await p.focus('.vd-f-img'); await p.keyboard.press('Enter'); await p.waitForSelector('.lightbox'); await krok(p); calls.length = 0;
    for (const k of [...Array(8).fill('Tab'), ...Array(4).fill('Shift+Tab')]) { await p.keyboard.press(k); ok(await p.evaluate(() => !!document.activeElement.closest('.lightbox')), k + ' utekl na ' + await p.evaluate(() => document.activeElement.outerHTML.slice(0, 90))); }
  },
  'zvětšená fotka nad detailem objednávky: Tab nejde do detailu pod ní': async ({ open, ok }) => {
    const { page: p } = await open({ device: 'pc', route: 'objednavky', wait: 1500 });
    await p.focus('a.row-link'); await p.keyboard.press('Enter'); await p.waitForSelector('#layer .o-pv'); await krok(p); await p.focus('#layer .o-pv'); await p.keyboard.press('Enter'); await p.waitForSelector('.lightbox'); await p.waitForTimeout(600);
    for (let i = 0; i < 8; i++) { await p.keyboard.press('Tab'); ok(await p.evaluate(() => !!document.activeElement.closest('.lightbox')), 'fokus utekl pod fotku'); }
  },
  'zkratky fungují i po zaškrtnutí políčka, v textu ne; nápověda zná Z a čísla důvodů': async ({ open, ok }) => {
    const { page: p } = await open({ device: 'pc', route: 'tisk', wait: 1500 });
    const box = p.locator('#main input[type=checkbox]').first(); await box.focus(); await p.keyboard.press('Space'); await krok(p);
    ok(await p.evaluate(() => document.activeElement.type === 'checkbox'), 'fokus nezůstal na políčku'); await p.keyboard.press('?'); await krok(p);
    const t = await p.innerText('.help'); ok(/vzít schválení zpět/.test(t) && /důvod vrácení/.test(t), 'v nápovědě chybí Z nebo čísla'); await p.keyboard.press('Escape'); await krok(p);
    await p.focus('#main [data-search], #main input[type=search], #main input.input'); await p.keyboard.type('?'); await krok(p); ok(!(await p.$('.help')), 'psaní otazníku otevřelo nápovědu');
  },
  'fokus z klávesnice je na hlavních tlačítkách vidět': async ({ open, ok }) => {
    for (const theme of ['dark']) {
      const { page: p, close } = await open({ device: 'pc', route: 'varka', theme, wait: 1500 });
      const krouzek = sel => p.evaluate(async sel => { const e = document.querySelector(sel); if (!e) return 'chybí ' + sel; e.focus({ focusVisible: true }); await new Promise(z => setTimeout(z, 350)); const c = document.createElement('i'); c.style.boxShadow = 'var(--ring)'; e.append(c); const chce = getComputedStyle(c).boxShadow; c.remove(); const m = getComputedStyle(e); return m.boxShadow === chce || (m.outlineStyle === 'solid' && parseFloat(m.outlineWidth) >= 3 && m.outlineColor === 'rgb(255, 211, 77)') ? '' : `${sel}: ${m.boxShadow} / ${m.outline}`; }, sel);
      await p.keyboard.press('Shift');
      for (const s of ['.vd-send:not([disabled])', '[data-act="vd-ok"]']) ok(!(await krouzek(s)), theme + ' ' + await krouzek(s));
      await p.keyboard.press('?'); await krok(p); ok(!(await krouzek('.dialog .btn-primary')), theme + ' okno: ' + await krouzek('.dialog .btn-primary')); await close();
    }
  },
  'Firma: z dlaždic se dá dojít na každou stránku a připomínka je po ruce': async ({ open, ok, eq }) => {
    for (const device of ['pc', 'tablet', 'iPhone SE']) {
      const { page: p, close, errors } = await open({ device, route: 'firma', wait: 1500 }), cile = await p.$$eval('.fi-dlazdice a', l => l.map(a => a.getAttribute('href')));
      for (const c of ['finance', 'chat', 'tuzka', 'navrhy', 'kalendar', 'zakaznici', 'zed', 'zpetna-vazba', 'videa', 'mini', 'provoz', 'styly', 'kukatko', 'zalohy']) ok(cile.includes('#/' + c), 'chybí ' + c);
      const orez = await p.$$eval('.fi-dlazdice > *', l => l.filter(e => [...e.querySelectorAll('b, small')].some(x => x.scrollWidth > x.clientWidth + 1) || e.getBoundingClientRect().right > innerWidth).map(e => e.textContent.trim().slice(0, 30))); eq(orez, [], device + ': nevejde se');
      const uzke = await p.$$eval('.task-title', l => l.filter(e => e.getBoundingClientRect().width < 110 && e.getBoundingClientRect().height > 60).map(e => e.textContent.trim().slice(0, 30))); eq(uzke, [], device + ': úkol nemá místo');
      if (device === 'iPhone SE') for (const c of cile) { await p.evaluate(x => { location.hash = x; }, c); await p.waitForTimeout(500); ok(await p.$('#main h1'), c + ' je bez nadpisu'); ok(!/nepodařilo zobrazit/.test(await p.textContent('#main')), c + ' spadla'); }
      await p.evaluate(() => { location.hash = '#/firma'; }); await p.waitForTimeout(400); await p.click('[data-el="pripominka-tlacitko"]'); await p.waitForTimeout(400); ok(await p.$('#layer [data-layer]'), device + ': připomínka se neotevřela'); eq(errors, [], 'chyby'); await close();
    }
  },
};
