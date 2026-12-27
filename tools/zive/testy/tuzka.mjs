// Tužka (návrhy kroků) a týmový chat: krok nejde dvakrát, míří na správnou objednávku, výpadek nic nesmaže.
const TISK = 'chat/20000000-0000-4000-8000-000000000001', REKLAMY = 'chat/20000000-0000-4000-8000-000000000002';
const potvrd = async p => { await p.waitForTimeout(400); await p.click('[data-act="modal-ok"]'); }; // okno prvních 350 ms klik nebere
const zeptej = async (p, text) => { await p.fill('[data-k="tz-q"]', text); await p.click('[data-k="tz-send"]'); };
const nacteno = async t => { await t.page.waitForSelector('.cm'); return t.page; };
const pocet = (t, name) => t.calls.filter(c => c.name === name).length;
const pockej = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 60)); } return false; };

const navrh = f => ({ 'atelier-tuzka': async (_, { state }) => { const { items } = await import('../data/10-objednavky.mjs'); const x = f(items(state)); return { text: 'Navrhuju:', looked: [], proposals: Array.isArray(x) ? x : [x] }; } });
const mikrofon = p => p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(), o = c.createOscillator(), d = c.createMediaStreamDestination(); o.connect(d); o.start(); window.__mic = d.stream; return d.stream; }; });
const nahraj = async (p, ms = 1300) => { await p.click('[data-act="chat-rec"]'); await p.waitForSelector('.is-rec'); await p.waitForTimeout(ms); };

export const testy = {
  'krok pro celou objednávku: id jiné objednávky, než je v okně, nejde spustit': async ({ open, ok, eq }) => {
    const t = await open({ route: 'tuzka', fn: navrh(its => { const id = its.find(i => i.order_name === '#3490').shopify_order_id;
      return [{ typ: 'uvolnit_hold', cislo: '#3489', objednavka_id: id }, { typ: 'zastavit_auto', cislo: '#3489', objednavka_id: id }, { typ: 'gls_priradit', cislo: '#3489', cislo_cil: '#3490', gls_radek: 'r1' }]; }) }), p = t.page;
    await zeptej(p, 'uvolni'); ok(await pockej(async () => (await p.locator('.tz-krok .txt-bad', { hasText: 'u objednávky #3490, ne u #3489' }).count()) === 3), 'kroky na jinou objednávku nejsou zastavené: ' + await p.locator('.tz-krok').allInnerTexts());
    eq(await p.locator('[data-act="tz-run"]').count(), 0, 'nesmí jít provést');
  },
  'krok pro celou objednávku: správné id projde a okno ukáže zákazníka, neznámé id neblokuje, jen varuje': async ({ open, ok, eq }) => {
    const t = await open({ route: 'tuzka', rpc: { admin_supplier_release_hold: () => ({ ok: true }) }, fn: navrh(its => [{ typ: 'uvolnit_hold', cislo: '#3489', objednavka_id: its.find(i => i.order_name === '#3489').shopify_order_id }, { typ: 'zastavit_auto', cislo: '#3489', objednavka_id: '123' }]) }), p = t.page;
    await zeptej(p, 'uvolni'); ok(await pockej(async () => /Petr Kučera/.test(await p.locator('.tz-krok').first().innerText())), 'chybí zákazník');
    ok(/Číslo objednávky se nepodařilo ověřit/.test((await p.locator('.tz-krok').last().innerText()).replace(/\u00a0/g, ' ')), 'chybí varování'); eq(await p.locator('[data-act="tz-run"]').count(), 2);
    await p.locator('[data-act="tz-run"]').first().click(); ok(/Petr Kučera/.test(await p.innerText('.dialog'))); await potvrd(p);
    ok(await pockej(() => pocet(t, 'admin_supplier_release_hold')), 'správný krok neprošel');
  },
  'Odeslat mail: okno ukáže jméno a adresu příjemce, i když se načtou až po otevření': async ({ open, ok, eq }) => {
    const { support } = await import('../data/20-inbox.mjs'); let m;
    const t = await open({ device: 'iPhone SE', route: 'tuzka', delay: { admin_support_get: 1200 }, fn: { 'atelier-tuzka': (_, { state }) => { m = support(state).find(x => x.order_name === '#3488'); return { text: 'Navrhuju:', looked: [], proposals: [{ typ: 'support_approve', cislo: '#3488', koncept: m.draft.id, predmet: 'Re: Dotaz', text: 'Dobrý den.', popis: 'Odpovědět.' }] }; } } }), p = t.page;
    await zeptej(p, 'mail'); await p.click('[data-act="tz-run"]'); ok(/zjišťuji/.test(await p.innerText('.dialog')), 'při načítání se má říct, že se příjemce zjišťuje');
    ok(await pockej(async () => { const d = await p.innerText('.dialog'); return d.includes(m.email) && d.includes(m.name); }), 'chybí příjemce: ' + await p.innerText('.dialog'));
    await potvrd(p); ok(await pockej(() => pocet(t, 'admin_support_approve')), 'mail neodešel'); eq(t.calls.find(c => c.name === 'admin_support_approve').args.p_draft_id, m.draft.id);
  },
  'krok s jiným důvodem není „Už bylo hotové“': async ({ open, ok, eq }) => {
    let n = 0; const t = await open({ route: 'tuzka', rpc: { admin_order_send_back: () => ({ ok: true }) }, fn: navrh(its => ({ typ: 'poslat_zpet', cislo: its[0].order_name, polozka: its[0].id, revize: its[0].revision, duvod: ++n === 1 ? 'Odstranit brýle' : 'Přidat psa' })) }), p = t.page;
    await zeptej(p, 'a'); await p.waitForSelector('[data-act="tz-run"]'); await zeptej(p, 'b'); ok(await pockej(async () => await p.locator('[data-act="tz-run"]').count() === 2));
    await p.locator('[data-act="tz-run"]').first().click(); await potvrd(p); ok(await pockej(() => p.locator('.tz-krok .badge.ok').count()), 'první krok neprošel');
    await p.waitForTimeout(300); eq(await p.locator('.tz-krok', { hasText: 'Už bylo hotové' }).count(), 0); eq(await p.locator('[data-act="tz-run"]').count(), 1, 'druhá úprava zmizela');
  },
  'nová objednávka nejde založit dvakrát: ani souběžně, ani z další odpovědi': async ({ open, ok, eq }) => {
    let n = 0; const t = await open({ route: 'tuzka', delay: { admin_order_followup: 1500 }, rpc: { admin_order_followup: () => ({ ok: true }) }, fn: navrh(() => ({ typ: 'nova_objednavka', cislo: n++ ? '3450' : '#3450', portrety: [], nove: [{ obrazek: '11111111-1111-4111-8111-111111111111', velikost: '40x60' }], popis: 'Založit ' + n })) }), p = t.page;
    await zeptej(p, 'a'); await p.waitForSelector('[data-act="tz-run"]'); await zeptej(p, 'b'); ok(await pockej(async () => await p.locator('[data-act="tz-run"]').count() === 2));
    for (let i = 0; i < 2; i++) { await p.locator('[data-act="tz-run"]').last().click(); await potvrd(p); await p.waitForTimeout(150); }
    ok(await pockej(async () => await p.locator('.tz-krok .badge.ok').count() === 2), 'druhý návrh zůstal otevřený'); eq(pocet(t, 'admin_order_followup'), 1, 'založila se dvakrát');
    await zeptej(p, 'c'); ok(await pockej(async () => await p.locator('.tz-krok').count() === 3)); eq(await p.locator('[data-act="tz-run"]').count(), 0, 'třetí návrh jde znovu provést');
  },
  'chat: odpojený mikrofon hlasovku neztratí': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone 15 Pro', route: TISK }), p = await nacteno(t); await mikrofon(p); await nahraj(p);
    await p.evaluate(() => __mic.getTracks().forEach(x => x.stop())); ok(await pockej(() => p.locator('[data-act="chat-vd-send"]:not([disabled])').count()), 'hlasovka není k odeslání');
    eq(await p.locator('.is-rec').count(), 0, 'nahrávání jako by běželo dál'); await p.click('[data-act="chat-vd-send"]');
    ok(await pockej(() => pocet(t, 'admin_chat_send')), 'neodešla'); eq(t.calls.find(c => c.name === 'admin_chat_send').args.p_kind, 'voice');
  },
  'chat: Odeslat u už zastaveného rekordéru pošle hlasovku, a jen jednou': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone 15 Pro', route: TISK }), p = await nacteno(t); await mikrofon(p);
    await p.evaluate(() => { const start = MediaRecorder.prototype.start; MediaRecorder.prototype.start = function (...a) { window.__rec = this; return start.apply(this, a); }; }); await nahraj(p);
    await p.evaluate(() => { __rec.stop(); document.querySelector('[data-act="chat-rec-stop"]').click(); });
    ok(await pockej(() => pocet(t, 'admin_chat_send')), 'hlasovka zmizela'); await p.waitForTimeout(500); eq(pocet(t, 'admin_chat_send'), 1);
  },
  'chat: čekající hlasovku widget nesmaže a před zavřením stránky se zeptá': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone 15 Pro', route: TISK }), p = await nacteno(t); await mikrofon(p); await nahraj(p); await p.click('[data-act="chat-rec-review"]'); await p.waitForSelector('[data-act="chat-vd-send"]:not([disabled])');
    await t.go('dnes'); await p.evaluate(async () => { (await import('/atelier/js/screens/chat.js')).quickVoice(); }); await p.waitForTimeout(900);
    eq(await p.locator('.is-rec').count(), 0, 'začalo nové nahrávání'); eq(await p.locator('.is-vprev').count(), 1, 'hlasovka zmizela');
    let dotaz = 0; p.on('dialog', d => { dotaz++; d.accept(); }); await p.reload(); eq(dotaz, 1, 'varování před zavřením'); ok(await pockej(() => p.locator('.cm').count()));
    await p.reload(); eq(dotaz, 1, 'bez hlasovky se nemá ptát');
  },
  'chat: Zahodit při ověřování zprávu neodešle a tlačítka jsou vypnutá': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone 15 Pro', route: TISK }), p = await nacteno(t); let bad = true;
    await t.ctx.route('**/rpc/admin_chat_send', r => (bad ? r.abort() : r.fallback())); await p.fill('[data-k="chat-draft"]', 'Tohle zahodím'); await p.click('.chat-send-txt'); await p.waitForSelector('[data-act="chat-again"]');
    bad = false; await t.ctx.route('**/rpc/admin_chat_messages', async r => { await new Promise(z => setTimeout(z, 1500)); r.fallback(); }); await p.click('[data-act="chat-again"]');
    ok(await pockej(async () => /Ověřuji…/.test(await p.innerText('.cm-fail')), 800), 'chybí Ověřuji…'); eq(await p.locator('.cm-fail button:disabled').count(), 2);
    await p.evaluate(() => { const b = document.querySelector('[data-act="chat-drop"]'); b.disabled = false; b.click(); }); await p.waitForTimeout(4500);
    eq(await p.locator('.cm-txt', { hasText: 'Tohle zahodím' }).count(), 0); eq(t.state.chat.z.filter(m => m.body === 'Tohle zahodím').length, 0, 'odešla, i když ji člověk zahodil');
  },
  'chat: neodeslaný text přežije zahození stránky na pozadí a po odeslání se nevrací': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone 15 Pro', route: TISK }), p = await nacteno(t); let bad = true; const ulozeno = () => p.evaluate(() => localStorage.getItem('atelier.chat.drafts') || '');
    await t.ctx.route('**/rpc/admin_chat_send', r => (bad ? r.abort() : r.fallback())); await p.fill('[data-k="chat-draft"]', 'Neodešlo mi to'); await p.click('.chat-send-txt'); await p.waitForSelector('[data-act="chat-again"]');
    ok((await ulozeno()).includes('Neodešlo mi to'), 'text není uložený'); eq(await p.inputValue('[data-k="chat-draft"]'), '');
    await p.fill('[data-k="chat-draft"]', 'další'); await p.waitForTimeout(600); ok(/Neodešlo mi to.*další/.test(await ulozeno()), 'psaní neodeslaný text přepsalo');
    bad = false; await p.click('[data-act="chat-again"]'); ok(await pockej(async () => !(await p.locator('.cm.temp').count())), 'zpráva visí'); ok(!(await ulozeno()).includes('Neodešlo'), 'odeslaný text zůstal v rozepsaných'); eq(await p.inputValue('[data-k="chat-draft"]'), 'další');
  },
  'chat na počítači sám neotevře nepřečtenou konverzaci': async ({ open, ok, eq }) => {
    const t = await open({ route: 'dnes' }), p = t.page; await t.go('chat', 1500);
    eq(await p.evaluate(() => location.hash), '#/chat'); ok(/Vyberte konverzaci/.test((await p.innerText('.chat-conv')).replace(/\u00a0/g, ' '))); eq(pocet(t, 'admin_chat_messages'), 0, 'zprávy se označily za přečtené');
  },
  'úkoly: změna kolegy mezitím moji neztratí, i s kurzorem v poli': async ({ open, ok, eq, RpcError }) => {
    const U = (id, title) => ({ id, title, who: ['jakub'], pinned: false, done: false }), db = { revision: 1, tasks: [U('a', 'A')] };
    const t = await open({ route: 'dnes', rpc: { admin_team_tasks_get: () => ({ ...db }), admin_team_tasks_save: ({ p_tasks, p_revision }) => { if (p_revision !== db.revision) throw new RpcError('TASKS_CHANGED'); db.tasks = p_tasks; return { revision: ++db.revision }; } } }), p = t.page;
    await p.waitForTimeout(700); db.tasks = [...db.tasks, U('y', 'od kolegy')]; db.revision++;
    await p.fill('[data-k="task-new"]', 'MŮJ'); await p.press('[data-k="task-new"]', 'Enter'); await p.keyboard.type('rozepsan');
    ok(await pockej(() => ['A', 'od kolegy', 'MŮJ'].every(x => db.tasks.some(y => y.title === x))), 'na serveru je jen ' + db.tasks.map(x => x.title)); eq(await p.inputValue('[data-k="task-new"]'), 'rozepsan');
    await p.fill('[data-k="task-new"]', ''); await p.focus('[data-k="task-new"]'); db.tasks = [...db.tasks, U('z', 'druhý od kolegy')]; db.revision++; await p.evaluate(() => dispatchEvent(new Event('visibilitychange')));
    ok(await pockej(() => p.locator('.task-title', { hasText: 'druhý od kolegy' }).count()), 'prázdné pole s kurzorem zastavilo načtení');
  },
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
