// Data a rychlost: záchranná cesta seznamu, souběhy, výpadky, hlášky. Zkouší se rovnou vrstva api.js / remote.js v běžící stránce.
import { buildItems } from '../data/10-objednavky.mjs';
const wait = ms => new Promise(r => setTimeout(r, ms));
const kolik = (t, name) => t.calls.filter(c => c.name === name).length;
const api = (t, fn, arg = null) => t.page.evaluate(`(async () => (${fn})(await import('./js/data/api.js'), ${JSON.stringify(arg)}))()`); // jako text: stránka má CSP bez eval
const BEZ_OBJEDNAVEK = 'zalohy'; // stránka, která si o seznam objednávek sama neříká
const TAB = { admin_theme_backups: () => ({ snapshots: [], restores: [] }) };

export const testy = {
  'seznam jde rychlou cestou a jen jednou, i když si o něj řekne víc částí naráz': async ({ open, eq }) => {
    const t = await open({ route: BEZ_OBJEDNAVEK, rpc: TAB, delay: { admin_orders_fast: 300 } });
    const n = kolik(t, 'admin_orders_fast');
    await api(t, m => Promise.all([m.items(true), m.items(), m.items(true), m.orders()]).then(() => 1));
    eq(kolik(t, 'admin_orders_fast') - n, 1, 'počet volání'); eq(kolik(t, 'admin_orders_with_fulfilment'), 0, 'stará funkce');
  },
  'když rychlá funkce chybí nebo spadne, převezme to stará a pět minut se rychlá nezkouší': async ({ open, RpcError, eq, ok }) => {
    const t = await open({ route: BEZ_OBJEDNAVEK, rpc: { ...TAB, admin_orders_fast: () => { throw new RpcError('column x does not exist'); } } });
    const n = kolik(t, 'admin_orders_fast');
    const [a, b] = await api(t, async m => { const x = await m.items(true); await new Promise(r => setTimeout(r, 3100)); return [x.length, (await m.items(true)).length]; });
    ok(a > 100 && a === b, 'seznam se nenačetl'); eq(kolik(t, 'admin_orders_fast') - n, n ? 0 : 1, 'rychlá se zkouší znovu'); ok(kolik(t, 'admin_orders_with_fulfilment') >= 2, 'stará nepřevzala');
  },
  'portréty jedné objednávky mají pořád stejné pořadí, ať je databáze vrátí jakkoli': async ({ open, ok, eq }) => {
    let i = 0; const t = await open({ route: BEZ_OBJEDNAVEK, rpc: { ...TAB, admin_orders_fast: () => { const r = buildItems(40); i++; if (i % 2) for (let k = 0; k + 1 < r.length; k++) if (r[k].at === r[k + 1].at) { [r[k], r[k + 1]] = [r[k + 1], r[k]]; } return r; } } });
    const [a, b] = await api(t, async m => { const x = (await m.items(true)).map(y => y.code); await new Promise(r => setTimeout(r, 3100)); return [x, (await m.items(true)).map(y => y.code)]; });
    ok(a.length > 40); eq(a, b, 'pořadí se změnilo');
  },
  'schválený portrét se nevrátí do fronty, když odpověď odešla ještě před schválením': async ({ open, eq, ok }) => {
    const zive = buildItems(30); let n = 0;
    const t = await open({ route: BEZ_OBJEDNAVEK, rpc: { ...TAB,
      admin_orders_fast: async () => { const ted = structuredClone(zive); await wait(++n === 1 ? 900 : 50); return ted; }, // první odpověď je pomalá a ukazuje stav před zápisem
      admin_order_qc: ({ p_item }) => { Object.assign(zive.find(x => x.id === p_item), { production: 'ready_to_print' }); return { ok: true }; } } });
    const r = await api(t, async (m, id) => { const stary = m.items(true); await new Promise(z => setTimeout(z, 250)); await m.qcDecide(id, 1, 'approve'); const novy = await m.items(); const st = l => l.find(x => x.id === id).production;
      const pozde = await stary; return { novy: st(novy), pozde: st(pozde), potom: st(await m.items()) }; }, zive[0].id);
    ok(n >= 2, 'nenačetlo se znovu'); eq(r, { novy: 'ready_to_print', pozde: 'ready_to_print', potom: 'ready_to_print' });
  },
  'uložení během načítání: stará odpověď se zahodí a načte se znovu': async ({ open, eq }) => {
    let stav = 'před', n = 0;
    const t = await open({ route: BEZ_OBJEDNAVEK, rpc: { ...TAB, admin_hori_tags: async () => { const s = stav; await wait(++n === 2 ? 700 : 40); return { s }; } } });
    const cti = () => t.page.evaluate(async () => { const [r, m] = await Promise.all([import('./js/remote.js'), import('./js/data/api.js')]); return r.use('zk', m.horiTags).data?.s; });
    for (let i = 0; i < 30 && !(await cti()); i++) await wait(100); eq(await cti(), 'před');
    await t.page.evaluate(async () => { const [r, m] = await Promise.all([import('./js/remote.js'), import('./js/data/api.js')]); r.reload('zk'); r.use('zk', m.horiTags); }); // druhé načtení je na cestě
    await wait(150); stav = 'po';
    await t.page.evaluate(async () => { const r = await import('./js/remote.js'); r.reload('zk'); }); // tohle dělá každá obrazovka po uložení
    await wait(900); const t0 = Date.now(); while (Date.now() - t0 < 4000 && (await cti()) !== 'po') await wait(150); eq(await cti(), 'po', 'zůstal starý stav');
  },
  'čtení se po výpadku sítě zkusí znovu, zápis nikdy a řekne, že nevíme': async ({ open, eq, ok }) => {
    const t = await open({ route: BEZ_OBJEDNAVEK, rpc: TAB }); const videno = { cteni: 0, zapis: 0 };
    await t.ctx.route('**/rpc/admin_hori_tags', r => (r.request().method() === 'OPTIONS' ? r.fallback() : ++videno.cteni === 1 ? r.abort() : r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: '{"a":1}' })));
    await t.ctx.route('**/rpc/admin_support_approve', r => (r.request().method() === 'OPTIONS' ? r.fallback() : (videno.zapis++, r.abort())));
    const r = await api(t, async m => { const c = await m.horiTags(); const z = await m.supportApprove('x', 'a', 'b').then(() => 'prošlo', e => [e.code, e.message]); return { c, z }; });
    eq(r.c, { a: 1 }); eq(videno.cteni, 2, 'čtení'); eq(videno.zapis, 1, 'zápis se zopakoval'); eq(r.z[0], 'UNSURE'); ok(/nevíme/.test(r.z[1]), r.z[1]);
  },
  'neznámý kód, anglická chyba databáze i časový limit skončí českou větou': async ({ open, RpcError, eq, ok }) => {
    const chyby = { admin_urgent_list: 'BRAND_NEW_CODE', admin_urgent_mails: 'relation "x" does not exist', admin_hori_tags: 'BATCH_EMPTY: nothing' };
    const t = await open({ route: BEZ_OBJEDNAVEK, rpc: { ...TAB, ...Object.fromEntries(Object.entries(chyby).map(([k, v]) => [k, () => { throw new RpcError(v); }])) } });
    await t.ctx.route('**/rpc/admin_tuzka_lessons', r => (r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: '{"code":"57014","message":"canceling statement due to statement timeout"}' })));
    const r = await api(t, m => Promise.all([m.urgentList(), m.urgentMails(), m.horiTags(), m.tuzkaLessons()].map(p => p.then(() => null, e => [e.code, e.message]))));
    t.errors.splice(0, 99, ...t.errors.filter(x => !/status of 500/.test(x))); // tuhle pětistovku si zkouška udělala sama
    for (const [, text] of r) ok(/^[A-ZČŘŠŽÚ].*\.$/.test(text) && !/[A-Z]{3,}_|relation|statement/.test(text), 'není to česká věta: ' + text);
    eq(r.map(x => x[0]), ['BRAND_NEW_CODE', 'DB_P0001', 'BATCH_EMPTY', '57014']); eq(r[2][1], 'Várka je prázdná.');
  },
  'odeslání do tiskárny přes Edge funkci: výpadek i neznámý kód mluví česky a nic se neopakuje': async ({ open, RpcError, ok, eq }) => {
    let n = 0; const t = await open({ route: BEZ_OBJEDNAVEK, rpc: TAB, fn: { 'mge-handoff': () => { n++; throw new RpcError(n === 1 ? 'MGE_CANNOT_CANCEL' : 'SOMETHING_ODD'); } } });
    const [a, b] = await api(t, async m => { const p = () => m.mgeAction('cancel', { id: 1 }).then(() => '', e => e.message); return [await p(), await p()]; });
    eq(n, 2); eq(a, 'Tiskárna už zrušení nedovolí (asi je ve výrobě).'); ok(!/SOMETHING/.test(b) && / /.test(b), b);
    await t.ctx.route('**/functions/v1/mge-handoff', r => (r.request().method() === 'OPTIONS' ? r.fallback() : (n++, r.abort())));
    const c = await api(t, m => m.mgeAction('send', {}).then(() => '', e => e.message)); eq(n, 3, 'poslalo se víckrát'); ok(/nevíme/.test(c), c);
  },
  'starý údaj po neúspěšném obnovení je označený časem a po nápravě proužek zmizí': async ({ open, RpcError, ok }) => {
    let rozbite = false; const t = await open({ device: 'iPhone SE', route: 'zalohy', rpc: { admin_theme_backups: () => { if (rozbite) throw new RpcError('XX_YY'); return TAB.admin_theme_backups(); } } });
    ok(!(await t.page.$('.data-pruh')), 'proužek svítí i nad čerstvými daty'); rozbite = true;
    const posun = ms => t.page.evaluate(x => { const d = Date.now; Date.now = () => d() + x; }, ms);
    await posun(6 * 60e3); await t.page.evaluate(async () => { (await import('./js/ui.js')).refresh(); }); await wait(1200);
    const text = await t.page.textContent('.data-pruh').catch(() => ''); ok(/^Stav z \d/.test(text), 'proužek chybí: ' + text); ok(await t.page.$('.page h1'), 'data zmizela');
    rozbite = false; await posun(6 * 60e3); await t.page.click('.data-pruh button'); await wait(1200); ok(!(await t.page.$('.data-pruh')), 'proužek zůstal');
  },
  'seznam objednávek přes 1,5 MB se uloží v zařízení, odkazy na obrázky ne': async ({ open, ok }) => {
    const t = await open({ route: 'objednavky', rpc: { admin_orders_fast: () => buildItems(2600) }, wait: 2500 });
    const uloziste = () => t.page.evaluate(() => new Promise((res, rej) => { const o = indexedDB.open('atelier-cache-11', 1); o.onerror = rej; o.onsuccess = () => { const s = o.result.transaction('r').objectStore('r'), k = s.getAllKeys(), v = s.getAll(); v.onsuccess = () => res(k.result.map((x, i) => [x, v.result[i].j.length])); }; }));
    let r = []; for (let i = 0; i < 20 && !r.some(x => x[0] === 'orders'); i++) { await wait(400); r = await uloziste(); }
    const orders = r.find(x => x[0] === 'orders'); ok(orders?.[1] > 1_500_000, 'seznam se neuložil: ' + JSON.stringify(orders)); ok(!r.some(x => /^sig/.test(x[0])), 'ukládají se podepsané odkazy');
  },
};

// ---- výpadky a přihlášení ----
const KEY = 'nsl-admin-auth', HLAVICKY = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' };
const mail = 'ukazka@example.cz', dokud = async (f, ms = 8000) => { const t0 = Date.now(); for (;;) { const v = await f().catch(() => false); if (v || Date.now() - t0 > ms) return v; await wait(120); } };
const text = p => p.evaluate(() => document.getElementById('app').innerText);
const brana = p => dokud(() => p.evaluate(() => !!document.querySelector('#app .gate input[type=email]')));
const token = e => { const b = o => Buffer.from(JSON.stringify(o)).toString('base64url'), exp = Math.floor(Date.now() / 1000) + 36000, user = { id: '00000000-0000-4000-8000-00000000000' + (e === mail ? 1 : 2), email: e, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, factors: [{ id: 'f1', factor_type: 'totp', status: 'verified' }] };
  return { access_token: [b({ alg: 'HS256', typ: 'JWT' }), b({ sub: user.id, email: e, role: 'authenticated', aal: 'aal2', amr: [{ method: 'totp', timestamp: exp }], session_id: 's', exp }), 'x'].join('.'), refresh_token: 'x', token_type: 'bearer', expires_in: 36000, expires_at: exp, user }; };
const vyprsi = p => p.evaluate(k => { const s = JSON.parse(localStorage.getItem(k)); s.expires_at = Math.floor(Date.now() / 1000) - 10; localStorage.setItem(k, JSON.stringify(s)); }, KEY);
const zrychli = (p, z, na) => p.evaluate(([z, na]) => { const s = setTimeout; window.setTimeout = (f, ms, ...a) => s(f, ms === z ? na : ms, ...a); }, [z, na]); // časový limit nečekat doopravdy
const ulozeno = p => p.evaluate(() => new Promise((res, rej) => { const o = indexedDB.open('atelier-cache-11', 1); o.onupgradeneeded = () => o.result.createObjectStore('r'); o.onerror = rej; o.onsuccess = () => { const v = o.result.transaction('r').objectStore('r').getAll(); v.onsuccess = () => { o.result.close(); res(v.result.map(x => x.who)); }; }; }));
const jenJednou = t => t.ctx.addInitScript(k => { if (sessionStorage.getItem('bez')) localStorage.removeItem(k); }, KEY); // zkušební server jinak přihlašuje při každém načtení stránky
const sit = t => t.errors.splice(0, 99, ...t.errors.filter(x => !/Failed to fetch/.test(x))); // výpadek si zkouška udělala sama
async function prihlasit(t, e, heslo = 'x') {
  await t.ctx.unroute('**/auth/v1/token**');
  await t.ctx.route('**/auth/v1/token**', r => (r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 200, headers: HLAVICKY, body: JSON.stringify(token(e)) })));
  await t.ctx.route('**/auth/v1/user**', r => (r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 200, headers: HLAVICKY, body: JSON.stringify(token(e).user) })));
  await t.ctx.route('**/rpc/admin_whoami', r => (r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 200, headers: HLAVICKY, body: JSON.stringify({ member: true, email: e, role: 'editor' }) })));
  await t.page.fill('.gate input[type=email]', e); await t.page.fill('.gate input[type=password]', heslo); await t.page.press('.gate input[type=password]', 'Enter');
}

Object.assign(testy, {
  'když se nepovede ani opakované načtení, „Načítám“ zmizí a zůstane hláška': async ({ open, RpcError, ok }) => {
    const spatne = () => { throw new RpcError('BOOM_X'); };
    for (const [route, rpc] of [['chat', 'admin_chat_threads'], ['inbox', 'admin_support_list'], ['objednavky', 'admin_orders_fast']]) {
      const t = await open({ route, rpc: { [rpc]: spatne, admin_orders_with_fulfilment: spatne }, delay: { [rpc]: 200 } });
      const stav = () => t.page.evaluate(() => { const m = document.querySelector('#app .main'); return { ceka: !!m.querySelector('.skeleton, [aria-busy="true"]') || /Načítám/.test(m.innerText), hlaska: /nepodařilo|nepovedl|nejde/i.test(m.innerText) }; });
      const hotovo = async () => { const s = await stav(); return !s.ceka && s.hlaska; };
      ok(await dokud(hotovo), route + ': první chyba není vidět'); const pocet = () => kolik(t, rpc) + kolik(t, 'admin_orders_with_fulfilment'), n = pocet();
      await t.page.evaluate(async () => { (await import('./js/remote.js')).reload(); }); // tlačítko „Zkusit znovu“ i návrat připojení
      ok(await dokud(async () => pocet() > n), route + ': nezkusilo se znovu'); await wait(700);
      ok(await dokud(hotovo, 3000), route + ': po druhé chybě zůstalo načítání ' + JSON.stringify(await stav())); await t.page.close();
    }
  },
  'odhlášení v jiné kartě ukáže přihlášení hned, nové přihlášení tam ji zase otevře': async ({ open, ok }) => {
    const t = await open({ route: BEZ_OBJEDNAVEK, rpc: TAB }), druha = await t.ctx.newPage(); await druha.goto('https://admin.test/atelier/?data=api#/zalohy'); await druha.waitForSelector('#app .main');
    const relace = await druha.evaluate(k => { const v = localStorage.getItem(k); localStorage.removeItem(k); return v; }, KEY);
    ok(await brana(t.page), 'karta zůstala otevřená: ' + (await text(t.page)).slice(0, 60));
    await druha.evaluate(([k, v]) => localStorage.setItem(k, v), [KEY, relace]); ok(await dokud(() => t.page.$('#app .main')), 'po přihlášení jinde se neotevřela');
  },
  'karta, která o odhlášení neví, ho pozná z odpovědi serveru': async ({ open, ok, eq }) => {
    const t = await open({ route: BEZ_OBJEDNAVEK, rpc: TAB });
    await t.ctx.route('**/rpc/admin_hori_tags', r => (r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 401, headers: HLAVICKY, body: '{"code":"42501","message":"permission denied for function admin_hori_tags"}' })));
    const kod = () => api(t, m => m.horiTags().then(() => '', e => e.code));
    eq(await kod(), 'DB_42501'); ok(await t.page.$('#app .main'), 'přihlášený člověk skončil na přihlášení'); // odmítnuté právo není odhlášení
    await t.page.evaluate(k => localStorage.removeItem(k), KEY); eq(await kod(), 'ADMIN_SIGN_IN_REQUIRED'); ok(await brana(t.page), 'přihlášení se neukázalo');
  },
  'zaseknutá obnova přihlášení: čtení i zápis skončí v limitu a zápis řekne, že neodešel': async ({ open, ok, eq }) => {
    const t = await open({ route: BEZ_OBJEDNAVEK, rpc: { ...TAB, admin_support_approve: () => ({ ok: true }) } });
    let pust; const mlci = new Promise(z => { pust = z; }); await t.ctx.route('**/auth/v1/token**', async r => { if (r.request().method() !== 'OPTIONS') await mlci; return r.fallback(); }); // server mlčí, dokud ho nepustíme
    await zrychli(t.page, 25000, 900); await zrychli(t.page, 45000, 900); await vyprsi(t.page);
    const r = await Promise.race([wait(9000).then(() => 'visí'), api(t, m => { const co = p => p.then(() => 'prošlo', e => [e.code, e.message]); return Promise.all([co(m.horiTags()), co(m.supportApprove('x', 'a', 'b')), co(m.mgeAction('send', {}))]); })]);
    ok(r !== 'visí', 'volání se nevrátila'); eq(r[0][0], 'TIMEOUT', 'čtení');
    for (const x of r.slice(1)) { eq(x[0], 'OFFLINE', 'zápis'); ok(/nic se neodeslalo|nic neodeslalo/.test(x[1]), x[1]); }
    pust(); await wait(1500); eq((await api(t, m => m.horiTags().then(() => 1))), 1, 'po obnově přihlášení se nečte'); // opožděná obnova nesmí zápis dodatečně poslat
    eq([kolik(t, 'admin_support_approve'), kolik(t, 'mge-handoff')], [0, 0], 'zápis odešel'); ok(await t.page.$('#app .main'), 'skončilo to na přihlášení');
  },
  'zápis, na který server neodpověděl včas, dál říká, že nevíme': async ({ open, ok, eq }) => {
    const t = await open({ route: BEZ_OBJEDNAVEK, rpc: { ...TAB, admin_support_approve: () => ({ ok: true }) }, delay: { admin_support_approve: 6000 } }); await zrychli(t.page, 45000, 700);
    const r = await api(t, m => m.supportApprove('x', 'a', 'b').then(() => 'prošlo', e => [e.code, e.message])); eq(r[0], 'UNSURE'); ok(/nevíme/.test(r[1])); eq(kolik(t, 'admin_support_approve'), 1);
  },
  'uložená data: bez přihlášeného se smažou, při výpadku sítě zůstanou': async ({ open, ok, eq }) => {
    const t = await open({ route: 'objednavky', wait: 2200 }); ok(await dokud(async () => (await ulozeno(t.page)).length), 'nic se neuložilo');
    await t.ctx.route('**/auth/v1/token**', r => r.abort()); await t.ctx.route('**/rest/v1/**', r => r.abort()); // síť pryč a přihlášení zrovna vyprší
    await t.ctx.addInitScript(k => { if (sessionStorage.getItem('bez')) return; const s = JSON.parse(localStorage.getItem(k)); s.expires_at = 1; localStorage.setItem(k, JSON.stringify(s)); }, KEY);
    await t.page.reload(); await wait(2500); ok(await t.page.$('#app .main'), 'výpadek vyhodil člověka na přihlášení'); ok((await ulozeno(t.page)).length, 'výpadek smazal uložená data');
    await jenJednou(t); await t.page.evaluate(() => sessionStorage.setItem('bez', '1')); await t.page.reload(); ok(await brana(t.page), 'není přihlášení'); eq(await dokud(async () => (await ulozeno(t.page)).length === 0), true, 'data zůstala v zařízení'); sit(t);
  },
  'po vypršení a novém přihlášení se stránka hned načte, jiný účet po prvním nic nenajde': async ({ open, ok, eq }) => {
    let pryc = false; const t = await open({ route: 'objednavky', wait: 1800 }); const p = t.page;
    await t.ctx.route('**/rest/v1/rpc/**', r => (!pryc || r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 401, headers: HLAVICKY, body: '{"code":"PGRST301","message":"JWT expired"}' })));
    const odmitni = () => t.ctx.route('**/auth/v1/token**', r => (r.request().method() === 'OPTIONS' ? r.fallback() : r.fulfill({ status: 400, headers: HLAVICKY, body: '{"code":400,"error_code":"refresh_token_not_found","msg":"Invalid Refresh Token"}' })));
    await p.evaluate(async () => { localStorage.setItem('zk', '0'); addEventListener('nk:signout', () => localStorage.setItem('zk', '1')); const z = (await import('./js/tuzka.js')).chats; z[0].draft = 'rozepsáno prvním'; });
    const znovu = async () => { pryc = true; await odmitni(); await vyprsi(p); await p.evaluate(async () => { (await import('./js/remote.js')).reload(); (await import('./js/data/api.js')).addressTodos().catch(() => {}); /* objednávky má stránka v paměti, na server jde až další dotaz */ }); ok(await brana(p), 'přihlášení se neukázalo'); await wait(400); pryc = false; };
    const stav = () => p.evaluate(async () => ({ uklid: localStorage.getItem('zk'), koncept: (await import('./js/tuzka.js')).chats.some(c => c.draft === 'rozepsáno prvním') }));
    const nacteno = () => dokud(async () => { const x = await p.evaluate(() => document.querySelector('#app .main')?.innerText || ''); return /#\d{4}/.test(x) && !/Zkusit znovu|vypršelo/.test(x); }, 6000);
    await znovu(); await prihlasit(t, mail); ok(await nacteno(), 'po přihlášení se objednávky nenačetly: ' + (await text(p)).slice(-160)); eq(await stav(), { uklid: '0', koncept: true }, 'stejnému člověku se smazala práce');
    await znovu(); await prihlasit(t, 'druha@example.cz'); ok(await nacteno(), 'druhému účtu se objednávky nenačetly'); eq(await stav(), { uklid: '1', koncept: false }, 'druhý účet vidí práci prvního');
    ok(await dokud(async () => (await ulozeno(p)).length), 'nic se neuložilo'); ok((await ulozeno(p)).every(x => x === 'druha@example.cz'), 'v zařízení zůstala data prvního');
  },
  'odhlášení bez spojení odhlásí aspoň tohle zařízení a řekne to': async ({ open, ok, eq }) => {
    const t = await open({ route: 'objednavky', wait: 2200 }); await dokud(async () => (await ulozeno(t.page)).length);
    await t.ctx.route('**/auth/v1/logout**', r => (r.request().method() === 'OPTIONS' ? r.fallback() : r.abort()));
    await t.page.evaluate(async () => { (await import('./js/auth.js')).signOut(); }); ok(await brana(t.page), 'nic se nestalo');
    ok(await dokud(async () => /Odhlášeno jen v tomhle zařízení/.test(await text(t.page))), 'chybí vysvětlení'); eq(await t.page.evaluate(k => localStorage.getItem(k), KEY), null, 'přihlášení zůstalo');
    eq(await dokud(async () => (await ulozeno(t.page)).length === 0), true, 'data zůstala v zařízení'); sit(t);
  },
});
