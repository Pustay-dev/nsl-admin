// Práce po jedné: jeden úkol přes celou obrazovku. Nic se nesmí stát dvakrát, potichu ani na úkolu, který člověk neviděl.
import { rpc as dnesRpc } from '../data/20-dnes.mjs';
const klic = t => t.page.evaluate(() => document.querySelector('.ukol')?.dataset.ukol || null);
const jede = async (t, ms = 7000) => { await t.page.waitForSelector('.ukol[data-ukol]', { timeout: ms }); await t.page.waitForTimeout(600); }; // 0,45 s ochrana proti dvojkliku
const bez = (t, re) => t.calls.filter(c => re.test(c.name));
const okBtn = '.ukol [data-act="vd-ok"]:not([disabled])';
const klid = async t => { let n = -1; await t.page.waitForTimeout(500); for (let i = 0; i < 12 && n !== t.calls.length; i++) { n = t.calls.length; await t.page.waitForTimeout(350); } };
const cislo = async t => Number(await t.page.textContent('.spod [data-el="misto-prace"] b'));

export const testy = {
  'úvod: počet sedí s kolečky i s dolní lištou, Začít otevře úkol': async ({ open, eq, ok }) => {
    const t = await open({ device: 'iPhone 15 Pro', route: 'prace', wait: 2500 });
    const n = Number((await t.page.textContent('h1')).match(/\d+/)[0]), soucet = (await t.page.$$eval('.dnes-druhy b', l => l.map(x => Number(x.textContent)))).reduce((a, b) => a + b, 0);
    eq(soucet, n, 'součet koleček'); eq(await cislo(t), n, 'dolní lišta');
    ok(await t.page.$eval('[data-el="zacit"]', el => el.getBoundingClientRect().bottom < document.querySelector('.spod').getBoundingClientRect().top), 'Začít není vidět bez posouvání');
    await t.page.click('[data-el="zacit"]'); await jede(t);
    ok((await klic(t)).startsWith('h:'), 'první má být to, co hoří'); ok(!(await t.page.isVisible('.spod')), 'při práci má být lišta schovaná');
  },
  'číslo Práce je na jiné stránce stejné, nebo žádné': async ({ open, eq }) => {
    const t = await open({ route: 'prace', wait: 2500 }), n = await cislo(t);
    for (const r of ['inbox', 'firma', 'tisk']) { await t.go(r); await t.page.waitForTimeout(700); eq(await cislo(t), n, r); }
  },
  'portrét: schválení uloží jednou a ukáže další': async ({ open, eq, ok }) => {
    const t = await open({ route: 'prace/portret', wait: 1500 }); await jede(t); await t.page.waitForSelector(okBtn); await t.page.waitForTimeout(700);
    const k = await klic(t); await t.page.evaluate(async () => { for (let i = 0; i < 4; i++) { document.querySelector('.ukol [data-act="vd-ok"]')?.click(); await new Promise(r => setTimeout(r, 90)); } }); await klid(t);
    eq(bez(t, /admin_batch_mark/).length, 1, 'počet zápisů'); ok(await klic(t) !== k, 'neukázal se další úkol'); ok((await klic(t)).startsWith('p:'), 'další má být zase portrét');
    ok((await t.page.textContent('.vd-strip')).includes('schválená'), 'chybí možnost vzít zpět');
  },
  'portrét: vrácení chce důvod a jde klávesami': async ({ open, eq, ok }) => {
    const t = await open({ route: 'prace/portret', wait: 1500 }); await jede(t); await t.page.waitForSelector(okBtn);
    await t.page.keyboard.press('1'); await t.page.waitForSelector('.ukol [data-el="duvod-vraceni"]');
    ok(await t.page.isDisabled('[data-k="vd-ret-ok"]'), 'bez důvodu nejde vrátit'); eq(bez(t, /batch_mark|qc|reject/).length, 0, 'zápis předem');
    await t.page.keyboard.press('Escape'); await t.page.waitForTimeout(200); ok(!(await t.page.$('.ukol [data-el="duvod-vraceni"]')), 'Esc nezavřel důvody'); ok(await t.page.$('.ukol[data-ukol]'), 'Esc nesmí zavřít celou práci');
  },
  'zpráva: odeslání pošle jednou a jde se dál': async ({ open, eq, ok }) => {
    const t = await open({ route: 'prace/zprava', wait: 1500 }); await jede(t);
    const k = await klic(t); await t.page.waitForSelector('.ukol .tl.ano[form="uk-odp"]:not([disabled])', { timeout: 6000 });
    await t.page.evaluate(async () => { for (let i = 0; i < 3; i++) { document.querySelector('.ukol .tl.ano[form="uk-odp"]')?.click(); await new Promise(r => setTimeout(r, 120)); } });
    await klid(t); if (await t.page.$('.dialog [data-act="modal-ok"]')) { await t.page.click('.dialog [data-act="modal-ok"]'); await klid(t); }
    eq(bez(t, /support_approve/).length, 1, 'počet odeslání'); ok(await klic(t) !== k, 'neukázal se další úkol');
    eq(await t.page.evaluate(() => location.hash), '#/prace/zprava', 'nesmí odskočit jinam');
  },
  'na zítra: úkol zmizí, nic se nezapíše a jde ho vrátit': async ({ open, eq, ok }) => {
    const t = await open({ route: 'prace', wait: 2500 }), n = await cislo(t);
    await t.go('prace/zasilka'); await jede(t); const k = await klic(t), zapisu = t.calls.length;
    await t.page.click('.uk-zitra'); await t.page.waitForTimeout(400); ok(await klic(t) !== k, 'zůstal na stejném');
    eq(t.calls.slice(zapisu).filter(c => /save|done|add|approve|mark|resolve/.test(c.name)).map(c => c.name), [], 'odložení nesmí nic zapsat');
    await t.go('prace'); await t.page.waitForTimeout(500); eq(await cislo(t), n - 1, 'počet po odložení');
    await t.page.click('[data-act="pr-vratit"]'); await t.page.waitForTimeout(400); eq(await cislo(t), n, 'počet po vrácení');
  },
  'úkol mezitím vyřídil kolega: další se nepodstrčí pod prst': async ({ open, ok, eq }) => {
    let pryc = false;
    const t = await open({ route: 'prace/adresa', wait: 1500, rpc: { admin_address_todos: (a, c) => (pryc ? [] : dnesRpc.admin_address_todos(a, c)) } }); await jede(t);
    ok((await klic(t)).startsWith('a:')); pryc = true;
    await t.page.evaluate(() => import('./js/remote.js').then(r => r.reload('addr-todos'))); await t.page.waitForSelector('[data-el="prace-mezitim"]', { timeout: 6000 });
    eq(await klic(t), null); await t.page.click('[data-act="pr-dal"]'); await jede(t); ok(await klic(t), 'má pokračovat dalším');
  },
  'vrácené peníze: storno se ptá a zrušení dotazu nic nezapíše': async ({ open, eq, ok }) => {
    const t = await open({ route: 'prace/penize', wait: 1500 }); await jede(t);
    await t.page.click('.ukol .tl.ano'); await t.page.waitForSelector('[data-el="potvrdit-storno"]'); await t.page.click('[data-el="potvrdit-storno"] [data-act="modal-cancel"]'); await klid(t);
    eq(bez(t, /refund/).length, 0, 'zápis bez potvrzení'); ok((await klic(t)).startsWith('r:'), 'úkol má zůstat');
  },
  'výpadek jednoho zdroje: ostatní práce jede a je napsáno, co chybí': async ({ open, ok, RpcError }) => {
    const t = await open({ route: 'prace', wait: 2500, rpc: { admin_support_list: () => { throw new RpcError('VYPADEK'); } } });
    const txt = await t.page.textContent('.uk-start'); ok(/Nenačetlo se/.test(txt), 'chybí upozornění: ' + txt.replace(/\s+/g, ' ').slice(0, 200)); ok(await t.page.$('[data-el="zacit"]'), 'má jít začít');
  },
};
