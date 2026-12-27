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
