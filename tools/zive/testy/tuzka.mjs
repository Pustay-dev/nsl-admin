// Tužka (návrhy kroků) a týmový chat: krok nejde dvakrát, míří na správnou objednávku, výpadek nic nesmaže.
const TISK = 'chat/20000000-0000-4000-8000-000000000001', REKLAMY = 'chat/20000000-0000-4000-8000-000000000002';
const potvrd = async p => { await p.waitForTimeout(400); await p.click('[data-act="modal-ok"]'); }; // okno prvních 350 ms klik nebere
const zeptej = async (p, text) => { await p.fill('[data-k="tz-q"]', text); await p.click('[data-k="tz-send"]'); };
const nacteno = async t => { await t.page.waitForSelector('.cm'); return t.page; };
const pocet = (t, name) => t.calls.filter(c => c.name === name).length;
const pockej = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 60)); } return false; };

export const testy = {
  'krok: potvrzení ukáže objednávku i velikost z → na, dvojklik zapíše jednou se správnými hodnotami': async ({ open, ok, eq }) => {
    const t = await open({ route: 'tuzka', rpc: { admin_order_change_size: () => ({ changed: true }) }, delay: { admin_order_change_size: 700 } }), p = t.page;
    await zeptej(p, 'velikost 3489'); await p.click('[data-act="tz-run"]');
    const d = await p.innerText('.dialog');
    ok(d.includes('#3489') && /40 × 60 cm → 60 × 90 cm|60 × 90 cm → 40 × 60 cm|20 × 30 cm → 60 × 90 cm/.test(d.replace(/\u00a0/g, ' ')), 'v okně chybí objednávka nebo velikost: ' + d);
    await p.waitForTimeout(400); await p.dblclick('[data-act="modal-ok"]'); await p.waitForTimeout(200);
    eq(await p.locator('[data-act="tz-run"]').count(), 0, 'při zápisu nesmí být Provést');
    ok(await pockej(() => p.locator('.tz-krok .badge.ok').count()), 'chybí Provedeno');
    const c = t.calls.filter(x => x.name === 'admin_order_change_size'); eq(c.length, 1, 'počet zápisů'); eq(c[0].args.p_size, '60x90');
  },
  'krok na portrét z jiné objednávky nejde spustit': async ({ open, ok, eq }) => {
    const t = await open({ route: 'tuzka', fn: { 'atelier-tuzka': async (_, { state }) => { const { items } = await import('../data/10-objednavky.mjs'); const i = items(state)[0]; return { text: 'Navrhuju:', looked: [], proposals: [{ typ: 'qc_approve', cislo: '#3480', polozka: i.id, revize: i.revision, popis: 'Schválit.' }] }; } } });
    await zeptej(t.page, 'schval'); ok(await pockej(async () => (await t.page.innerText('.tz-krok')).includes('#3490')), 'nevysvětlil, kam portrét patří');
    eq(await t.page.locator('[data-act="tz-run"]').count(), 0);
  },
  'krok: dvojí ťuknutí na Provést ani podržený Enter nic nezapíše bez přečtení okna': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone SE', route: 'tuzka', rpc: { admin_order_qc: () => ({ ok: true }) } }), p = t.page;
    await zeptej(p, 'schval 3490'); await p.waitForSelector('[data-act="tz-run"]');
    await p.evaluate(async () => { document.querySelector('[data-act="tz-run"]').click(); await new Promise(r => setTimeout(r, 120)); document.querySelector('[data-act="modal-ok"]').click(); }); await p.waitForTimeout(400);
    ok(await p.locator('[data-el="potvrdit-krok"]').count(), 'okno zmizelo'); await p.focus('[data-act="modal-ok"]');
    eq(await p.evaluate(() => document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true, cancelable: true }))), false, 'podržený Enter prošel'); eq(pocet(t, 'admin_order_qc'), 0);
    await p.click('[data-act="modal-ok"]'); ok(await pockej(() => p.locator('.tz-krok .badge.ok').count()), 'potvrzení po přečtení musí projít');
  },
  'krok při výpadku: řekne, že neví, a znovu až po upozornění': async ({ open, ok, eq }) => {
    const t = await open({ route: 'tuzka' }), p = t.page; let n = 0;
    await t.ctx.route('**/rpc/admin_order_qc', r => { n++; return r.abort(); });
    await zeptej(p, 'schval 3490'); await p.click('[data-act="tz-run"]'); await potvrd(p);
    ok(await pockej(async () => /nevíme, jestli krok prošel/.test(await p.innerText('.tz-krok'))), 'chybí vysvětlení');
    await p.waitForTimeout(800); eq(n, 1, 'krok se nesmí opakovat sám');
    await p.click('[data-act="tz-run"]'); ok(/už mohl projít/.test(await p.innerText('.dialog')), 'chybí varování v okně');
  },
  'stejný krok navržený podruhé se po provedení zamkne': async ({ open, ok, eq }) => {
    const t = await open({ route: 'tuzka', rpc: { admin_order_qc: () => ({ ok: true }) } }), p = t.page;
    await zeptej(p, 'schval 3490'); await p.waitForSelector('[data-act="tz-run"]'); await zeptej(p, 'schval 3490 prosím');
    ok(await pockej(async () => await p.locator('[data-act="tz-run"]').count() === 2), 'mají být dva návrhy');
    await p.locator('[data-act="tz-run"]').last().click(); await potvrd(p);
    ok(await pockej(async () => await p.locator('.tz-krok .badge.ok').count() === 2), 'druhý návrh zůstal otevřený'); eq(pocet(t, 'admin_order_qc'), 1);
  },
  'dotaz: výpadek ho nesmaže, jde poslat znovu a psát jde i při čekání': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone SE', route: 'tuzka', delay: { 'atelier-tuzka': 1500 } }), p = t.page; let bad = true;
    await t.ctx.route('**/functions/v1/atelier-tuzka', r => (bad ? r.abort() : r.fallback()));
    await zeptej(p, 'Co dnes hoří?'); await p.waitForSelector('[data-act="tz-retry"]'); ok(/Spojení\ss\sTužkou vypadlo/.test(await p.innerText('.tz-err')));
    bad = false; await p.click('[data-act="tz-retry"]'); await p.waitForSelector('[data-tz-ceka]'); await p.fill('[data-k="tz-q"]', 'další dotaz');
    ok(await pockej(async () => (await p.locator('.msg.tz').count()) === 1), 'odpověď nepřišla');
    eq(await p.inputValue('[data-k="tz-q"]'), 'další dotaz'); eq(await p.locator('.msg.team').count(), 1, 'dotaz se zdvojil');
  },
  'rozepsaný dotaz i nezodpovězený dotaz přežijí obnovení stránky': async ({ open, ok, eq }) => {
    const t = await open({ route: 'tuzka', delay: { 'atelier-tuzka': 9000 } }), p = t.page;
    await p.waitForTimeout(900); await zeptej(p, 'Kde vázne doprava?'); await p.fill('[data-k="tz-q"]', 'rozepsané'); await p.waitForTimeout(300);
    await p.reload(); ok(await pockej(() => p.locator('[data-act="tz-retry"]').count()), 'chybí nabídka zeptat se znovu'); eq(await p.inputValue('[data-k="tz-q"]'), 'rozepsané');
  },
  'chat: zpráva při výpadku zůstane, Zkusit znovu ji pošle jednou': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone SE', route: TISK }), p = await nacteno(t); let bad = true;
    await t.ctx.route('**/rpc/admin_chat_send', r => (bad ? r.abort() : r.fallback()));
    await p.fill('[data-k="chat-draft"]', 'Balíky odešly'); await p.click('.chat-send-txt'); await p.waitForSelector('[data-act="chat-again"]');
    bad = false; await p.dblclick('[data-act="chat-again"]'); ok(await pockej(async () => !(await p.locator('.cm.temp').count())), 'zpráva visí');
    eq(t.state.chat.z.filter(m => m.body === 'Balíky odešly').length, 1); eq(await p.locator('.cm-txt', { hasText: 'Balíky odešly' }).count(), 1);
  },
  'chat: zpráva došla, jen se ztratila odpověď serveru: podruhé se nepošle': async ({ open, ok, eq }) => {
    const t = await open({ route: TISK }), p = await nacteno(t), z = t.state.chat;
    await t.ctx.route('**/rpc/admin_chat_send', r => r.abort());
    await t.ctx.route('**/rpc/admin_chat_messages', r => r.abort());
    await p.fill('[data-k="chat-draft"]', 'Jen jednou'); await p.keyboard.press('Enter'); await p.waitForSelector('[data-act="chat-again"]');
    z.z.push({ ...z.z[0], id: z.dalsi(), body: 'Jen jednou', author: 'ukazka@example.cz', created_at: new Date().toISOString() });
    await t.ctx.unroute('**/rpc/admin_chat_messages'); const n = pocet(t, 'admin_chat_send');
    await p.click('[data-act="chat-again"]').catch(() => {}); ok(await pockej(async () => !(await p.locator('.cm.temp').count())), 'zpráva visí'); eq(pocet(t, 'admin_chat_send'), n, 'poslala se znovu');
  },
  'chat: dvě stejné zprávy po sobě na pomalé síti dojdou obě a žádná nezmizí': async ({ open, eq, ok }) => {
    const t = await open({ route: TISK, delay: { admin_chat_send: 500, admin_chat_messages: 300 } }), p = await nacteno(t);
    for (let i = 0; i < 2; i++) { await p.fill('[data-k="chat-draft"]', 'ok'); await p.keyboard.press('Enter'); await p.waitForTimeout(120); }
    eq(await p.locator('.cm-txt', { hasText: /^ok$/ }).count(), 2, 'hned po odeslání'); ok(await pockej(async () => !(await p.locator('.cm.temp').count()), 8000), 'zpráva visí');
    eq(await p.locator('.cm-txt', { hasText: /^ok$/ }).count(), 2, 'po doručení'); eq(t.state.chat.z.filter(m => m.body === 'ok').length, 2);
  },
  'chat: rozepsané drží u své konverzace, po přepnutí i obnovení stránky': async ({ open, eq, ok }) => {
    const t = await open({ route: TISK }), p = await nacteno(t);
    await p.fill('[data-k="chat-draft"]', 'pro tisk'); await t.go(REKLAMY); eq(await p.inputValue('[data-k="chat-draft"]'), '');
    await t.go('tuzka'); await t.go(TISK); eq(await p.inputValue('[data-k="chat-draft"]'), 'pro tisk');
    await p.waitForTimeout(500); await p.reload(); ok(await pockej(() => p.locator('[data-k="chat-draft"]').count())); eq(await p.inputValue('[data-k="chat-draft"]'), 'pro tisk');
  },
  'chat: dvojklik na Založit udělá jednu konverzaci': async ({ open, eq, ok }) => {
    const t = await open({ route: 'chat', delay: { admin_chat_thread_new: 600 } }), p = t.page;
    await p.click('[data-act="chat-new"]'); await p.fill('[data-k="cd-title"]', 'Sklad'); await p.locator('.chat-dlg .btn-primary').dblclick();
    ok(await pockej(async () => (await p.locator('.chat-head h2').innerText().catch(() => '')) === 'Sklad'), 'konverzace se neotevřela'); eq(pocet(t, 'admin_chat_thread_new'), 1);
  },
  'chat: klávesnice na iPhonu nezakryje pole pro psaní': async ({ open, ok }) => {
    const t = await open({ device: 'iPhone SE', route: TISK }), p = await nacteno(t);
    await p.evaluate(() => { document.documentElement.dataset.font = 'l'; }); const kraj = () => p.evaluate(() => ({ pole: document.querySelector('.chat-comp').getBoundingClientRect().bottom, hlava: document.querySelector('.chat-head').getBoundingClientRect().top }));
    const v = await kraj(); ok(v.pole <= 569, `při větším písmu končí pole na ${v.pole}, obrazovka má 568`);
    await p.evaluate(() => { Object.defineProperty(visualViewport, 'height', { value: 300, configurable: true }); visualViewport.dispatchEvent(new Event('resize')); });
    const b = await kraj(); ok(b.pole <= 301 && b.hlava >= 0, `pole končí na ${b.pole}, vidět je 300`);
  },
};
