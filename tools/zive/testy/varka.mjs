// Kontrola portrétů: schvaluje se jen to, co je vidět, a nic se neuloží dvakrát ani potichu.
import { dnes } from '../data/20-varka.mjs';
import { items, uuid } from '../data/10-objednavky.mjs';
const marks = t => t.calls.filter(c => c.name === 'admin_batch_mark').map(c => [c.args.p_order, c.args.p_mark]);
const okBtn = '[data-act="vd-ok"]', cislo = t => t.page.textContent('.vd-focus h2');
const ready = (t, ms = 6000) => t.page.waitForSelector(`${okBtn}:not([disabled])`, { timeout: ms }).then(() => t.page.waitForTimeout(750)); // 0,6 s ochrana proti dvojkliku
const klid = async t => { let n = -1; await t.page.waitForTimeout(500); for (let i = 0; i < 12 && n !== t.calls.length; i++) { n = t.calls.length; await t.page.waitForTimeout(400); } }; // až se přestane volat server
const objednavka = (t, name) => dnes(t.state).orders.find(o => o.name === name);

export const testy = {
  'A schválí otevřenou objednávku a ukáže další': async ({ open, ok, eq }) => {
    const t = await open({ route: 'varka' }); await ready(t);
    const prvni = await cislo(t), id = objednavka(t, prvni).order;
    await t.page.keyboard.press('a'); await klid(t);
    eq(marks(t), [[id, 'in']], 'zápis'); ok(await cislo(t) !== prvni, 'neukázala se další objednávka');
    ok((await t.page.textContent('.vd-strip')).includes(prvni), 'chybí proužek s možností vzít zpět');
  },
  'dvojklik na schválení nepustí i další objednávku': async ({ open, eq }) => {
    const t = await open({ route: 'varka' }); await ready(t);
    await t.page.evaluate(async b => { for (let i = 0; i < 4; i++) { document.querySelector(b)?.click(); await new Promise(r => setTimeout(r, 90)); } }, okBtn); await klid(t);
    eq(marks(t).length, 1, 'počet zápisů');
  },
  'držená klávesa A schválí jen jednou': async ({ open, eq }) => {
    const t = await open({ route: 'varka' }); await ready(t);
    for (let i = 0; i < 25; i++) { await t.page.keyboard.down('a'); await t.page.waitForTimeout(50); } await t.page.keyboard.up('a'); await klid(t);
    eq(marks(t).length, 1, 'počet zápisů');
  },
  'víc portrétů: objednávka odejde až po zhlédnutí všech': async ({ open, eq, ok }) => {
    const t = await open({ route: 'varka' }); await ready(t);
    await t.page.click('.vd-row-main:has-text("#3487")'); await ready(t);
    for (let i = 1; i < 4; i++) { await t.page.click(okBtn); await ready(t); eq(marks(t).length, 0, `zápis po ${i}. portrétu`); }
    eq(await cislo(t), '#3487'); ok((await t.page.textContent(okBtn)).includes('Pustit'), 'poslední portrét má pustit objednávku');
    await t.page.click(okBtn); await klid(t); eq(marks(t).length, 1, 'zápis po posledním');
  },
  'kolega vymění portrét pod rukama: schválení se neuloží': async ({ open, eq, ok }) => {
    const t = await open({ route: 'varka' }); await ready(t);
    const name = await cislo(t), o = objednavka(t, name), i = items(t.state).find(x => x.id === o.items[0].id); i.revision++; // tiše na serveru, stránka o tom neví
    await t.page.keyboard.press('a'); await klid(t);
    eq(marks(t), [], 'nesmí se nic zapsat'); ok((await t.page.textContent('[data-el="varka-varovani"]')).includes('změnila'), 'chybí hláška');
    ok((await t.page.textContent(`.vd-row-main:has-text("${name}")`)).includes('Neuloženo'), 'objednávka má zůstat označená v seznamu');
  },
  'server zápis odmítne: objednávka se vrátí mezi čekající': async ({ open, RpcError, ok }) => {
    const t = await open({ route: 'varka', rpc: { admin_batch_mark: () => { throw new RpcError('INVALID_MARK'); } } }); await ready(t);
    const name = await cislo(t); await t.page.keyboard.press('a'); await klid(t);
    ok((await t.page.textContent('[data-el="varka-varovani"]')).includes(name), 'chybí hláška s číslem'); ok((await t.page.textContent(`.vd-row-main:has-text("${name}")`)).includes('Neuloženo'), 'chybí značka v seznamu');
  },
  'odpověď se ztratí, ale zápis prošel: nehlásí se chyba': async ({ open, RpcError, eq }) => {
    let n = 0; const base = (await import('../data/20-varka.mjs')).rpc.admin_batch_mark;
    const t = await open({ route: 'varka', rpc: { admin_batch_mark: (a, c) => { base(a, c); if (!n++) throw new RpcError('Failed to fetch'); } } }); await ready(t);
    await t.page.keyboard.press('a'); await klid(t); eq(await t.page.locator('[data-el="varka-varovani"]').count(), 0, 'varování');
  },
  'vzít zpět: vrátí značku, a když už odešla, řekne to': async ({ open, eq, ok }) => {
    const t = await open({ route: 'varka' }); await ready(t); const name = await cislo(t), id = objednavka(t, name).order;
    await t.page.keyboard.press('a'); await klid(t); await t.page.keyboard.press('z'); await klid(t);
    eq(marks(t), [[id, 'in'], [id, null]], 'zápisy'); eq(await cislo(t), name, 'má se ukázat vrácená'); const p = await t.page.textContent('.vd-focus .vd-strip'); ok(p.includes(name) && p.includes('vzato zpět'), 'proužek: ' + p);
    await ready(t); await t.page.keyboard.press('a'); await klid(t); t.state.varka.sent.add(id); await t.page.keyboard.press('z'); await klid(t);
    ok((await t.page.textContent('[data-el="varka-varovani"]')).includes('Už mezitím odešla'), 'chybí varování, že je pozdě');
  },
  'vrátit k úpravě: důvod číslem, chyba nechá rozepsaný text': async ({ open, RpcError, eq, ok }) => {
    let zle = true; const base = (await import('../data/20-varka.mjs')).rpc.admin_order_qc;
    const t = await open({ route: 'varka', rpc: { admin_order_qc: (a, c) => { if (zle) throw new RpcError('STATEMENT_TIMEOUT'); return base(a, c); } } }); await ready(t);
    const it = objednavka(t, await cislo(t)).items[0];
    await t.page.keyboard.press('r'); await t.page.keyboard.press('2'); await t.page.fill('[data-k="vd-ret-text"]', 'levá ruka má šest prstů');
    await t.page.click('[data-k="vd-ret-ok"]'); await klid(t);
    eq(await t.page.inputValue('[data-k="vd-ret-text"]'), 'levá ruka má šest prstů', 'text'); ok(await t.page.isVisible('.vd-ret .txt-bad'), 'chybí hláška');
    zle = false; await t.page.click('[data-k="vd-ret-ok"]'); await klid(t);
    const c = t.calls.filter(x => x.name === 'admin_order_qc').at(-1).args;
    eq([c.p_item, c.p_revision, c.p_action, c.p_note], [it.id, it.revision, 'reject', 'Chyba v rukou, očích nebo prstech – levá ruka má šest prstů'], 'zápis'); eq(await t.page.locator('.vd-ret').count(), 0, 'formulář má zmizet');
  },
  'upravený portrét jde schválit až s načteným tiskovým souborem': async ({ open, eq, ok }) => {
    const t = await open({ route: 'varka', delay: { admin_order_print_path: 2500 } });
    ok(await t.page.isDisabled(okBtn), 'tlačítko má čekat na soubor'); await t.page.keyboard.press('a'); await t.page.waitForTimeout(300); eq(marks(t), [], 'zápis před načtením');
    await ready(t); await t.page.keyboard.press('a'); await klid(t); eq(marks(t).length, 1);
  },
  'telefon: neviděný obraz se nejdřív ukáže, další klepnutí schválí': async ({ open, eq, ok }) => {
    const t = await open({ device: 'iPhone SE', route: 'varka', delay: { admin_order_print_path: 1500 } });
    ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'vyčuhuje do strany');
    const dole = () => t.page.evaluate(() => scrollTo(0, document.querySelector('.vd-more').getBoundingClientRect().top + scrollY - 60)); await dole(); await ready(t); await dole();
    await t.page.evaluate(async b => { for (let i = 0; i < 4; i++) { document.querySelector(b).click(); await new Promise(r => setTimeout(r, 100)); } }, okBtn); // ani dvojklik
    await t.page.waitForTimeout(700); const pred = marks(t).length; ok((await t.page.textContent('.vd-f-msg')).includes('klepněte znovu'), 'chybí vysvětlení');
    await t.page.tap(okBtn); await klid(t); eq([pred, marks(t).length], [0, 1], 'zápisy po 1. a 2. klepnutí');
  },
  'telefon na šířku: celý portrét je nad tlačítky a jde schválit': async ({ open, eq, ok }) => {
    const t = await open({ device: 'iPhone 15 Pro', route: 'varka', context: { viewport: { width: 852, height: 393 } } }); await ready(t);
    const [a, b, c] = await t.page.evaluate(() => { const o = document.querySelector('[data-vd-big]').getBoundingClientRect(); return [o.top, o.bottom, document.querySelector('.vd-acts2').getBoundingClientRect().top].map(Math.round); }); ok(a >= 0 && b <= c + 1, `obraz ${a}–${b}, tlačítka ${c}`);
    await t.page.tap(okBtn); await klid(t); eq(marks(t).length, 1, 'zápis');
  },
  'telefon: celý portrét je nad tlačítky po otevření i po rozhodnutí': async ({ open, ok }) => {
    for (const device of ['iPhone SE', 'iPhone 15 Pro']) {
      const t = await open({ device, route: 'varka' }); await ready(t);
      const vejde = async kdy => { const [n, a, b, c, d] = await t.page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(); return [document.querySelector('.vd-focus h2').textContent, r('.vd-focus h2').top, r('[data-vd-big]').top, r('[data-vd-big]').bottom, r('.vd-acts2').top].map(x => typeof x === 'number' ? Math.round(x) : x); }); ok(a >= 56 && b >= 56 && c <= d + 1, `${device} ${kdy} ${n}: nadpis ${a}, obraz ${b}–${c}, tlačítka ${d}`); };
      await vejde('po otevření'); await t.page.tap(okBtn); await klid(t); await ready(t); await vejde('po schválení');
      await t.page.tap('[data-act="vd-back"]'); await t.page.waitForTimeout(200); await t.page.tap('[data-k="vd-why-1"]'); await t.page.tap('[data-k="vd-ret-ok"]'); await klid(t); await vejde('po vrácení'); await t.close();
    }
  },
  'telefon, po jednom: portrét jde schválit druhým klepnutím': async ({ open, eq }) => {
    const t = await open({ device: 'iPhone SE', route: 'varka' }); const b = '[data-act="vl-approve"]'; await t.page.tap('[data-act="vl-manual"]');
    await t.page.waitForSelector(b + ':not([disabled])'); await t.page.waitForTimeout(750); await t.page.tap(b); await t.page.waitForTimeout(700); await t.page.tap(b); await klid(t);
    eq(t.calls.filter(c => c.name === 'admin_order_qc').length, 1, 'zápisy');
  },
  'výpadek: Vzít zpět ani Zastavit nelžou, že jsou hotové': async ({ open, RpcError, eq, ok }) => {
    let zle = false; const V = await import('../data/20-varka.mjs'), f = n => (a, c) => { if (zle) throw new RpcError('Failed to fetch'); return V.rpc[n](a, c); };
    const t = await open({ route: 'varka', rpc: { admin_batch_today: f('admin_batch_today'), admin_batch_mark: f('admin_batch_mark') } }); await ready(t); const name = await cislo(t);
    await t.page.keyboard.press('a'); await klid(t); zle = true; await t.page.keyboard.press('z'); await klid(t);
    eq(await cislo(t), name); eq(await t.page.locator('[data-act="vd-undo"]').count() > 0, true, 'má dál být schválená'); ok(await t.page.isVisible('[data-el="varka-varovani"]'), 'chybí varování');
    const cista = t.page.locator('.vd-grid .vd-o').first(); await cista.click({ position: { x: 5, y: 5 } }); await klid(t); eq(await cista.getAttribute('aria-pressed'), 'true', 'nezastavená se nesmí tvářit zastaveně');
  },
  'dopis se nenačetl celý: řekne to a pustí jen přes potvrzení': async ({ open, RpcError, eq, ok }) => {
    const t = await open({ route: 'varka', rpc: { admin_support_get: () => { throw new RpcError('Failed to fetch'); } } }); await ready(t); await t.page.click('.vd-row-main:has-text("#3489")'); await ready(t);
    const box = '[data-el="zprava-zakaznika"]'; ok((await t.page.textContent(box)).includes('jen začátek dopisu'), 'začátek se tváří jako celek'); ok(await t.page.isVisible(box + ' [data-act="vd-mail"]'), 'chybí Zkusit znovu');
    for (let i = 0; i < 5 && !(await t.page.locator('[data-act="modal-ok"]').count()); i++) { await t.page.click(okBtn + ':not([disabled])', { timeout: 4000 }); await t.page.waitForTimeout(900); } eq(marks(t), [], 'zápis bez potvrzení'); await t.page.click('[data-act="modal-ok"]'); await klid(t); eq(marks(t).length, 1, 'zápis po potvrzení');
  },
  'neupravený portrét bez tiskového souboru projde jen přes potvrzení': async ({ open, RpcError, eq, ok }) => {
    const t = await open({ route: 'varka', rpc: { admin_order_print_path: () => { throw new RpcError('NOT_FOUND'); } } }); await t.page.click('.vd-row-main:has-text("#3489")'); await ready(t);
    ok(!/schválit nejde/.test(await t.page.textContent('.vd-f-msg')), 'hláška tvrdí, že schválit nejde'); await t.page.click(okBtn); await t.page.waitForSelector('[data-act="modal-ok"]', { timeout: 4000 }); eq(marks(t), [], 'zápis bez potvrzení');
    ok((await t.page.textContent('[role="dialog"]')).includes('podle náhledu'), 'chybí vysvětlení');
  },
  'text zákazníka se neformátuje, odkaz v něm nejde schovat': async ({ open, eq, ok }) => {
    const V = await import('../data/20-varka.mjs'), zly = '[Sledování zásilky](https://zly.example/x) **tučně**\n<img src=x onerror=1>';
    const t = await open({ route: 'varka', rpc: { admin_support_get: (a, c) => { const r = V.rpc.admin_support_get(a, c); r.message.body_text = zly; return r; } } }); await ready(t); await t.page.click('.vd-row-main:has-text("#3489")'); await t.page.waitForTimeout(900);
    const box = '[data-el="zprava-zakaznika"] .vd-text'; eq(await t.page.locator(`${box} a, ${box} img, ${box} b:not(.txt-warn)`).count(), 0, 'prvky z textu'); ok((await t.page.textContent(box)).includes('https://zly.example/x'), 'text má být vidět celý');
  },
  'po schválení kolega portrét přemaluje: Odeslat hned ho nepošle': async ({ open, eq, ok }) => {
    const t = await open({ route: 'varka' }); await ready(t); const name = await cislo(t), o = objednavka(t, name); await t.page.keyboard.press('a'); await klid(t);
    items(t.state).find(i => i.id === o.items[0].id).revision++; await t.page.reload(); await t.page.waitForSelector('[data-act="vd-send"]'); await t.page.waitForTimeout(1200); // i po obnovení stránky
    ok((await t.page.textContent(`.vd-row-main:has-text("${name}")`)).includes('Změnila se po schválení'), 'seznam mlčí');
    await t.page.click('[data-act="vd-send"]'); await t.page.click('[data-act="modal-ok"]'); await klid(t);
    const c = t.calls.filter(x => x.name === 'admin_batch_send'); eq(c.length, 1); ok(!c[0].args.p_orders.includes(o.order), 'přemalovaná odešla'); ok((await t.page.textContent('[data-el="varka-neodeslano"]')).includes('po schválení'), 'chybí důvod');
  },
  'vracený portrét se mezitím změnil: důvod zůstane a jde vrátit znovu': async ({ open, eq, ok }) => {
    const t = await open({ route: 'varka' }); await ready(t); const i = items(t.state).find(x => x.id === objednavka(t, '#3477').items[0].id); eq(await cislo(t), '#3477');
    await t.page.keyboard.press('r'); await t.page.keyboard.press('2'); await t.page.fill('[data-k="vd-ret-text"]', 'levá ruka'); i.revision++; await t.page.click('[data-k="vd-ret-ok"]'); await klid(t);
    eq(await t.page.inputValue('[data-k="vd-ret-text"]'), 'levá ruka'); ok((await t.page.textContent('.vd-ret .txt-bad')).includes('nový obraz'), 'chybí vysvětlení'); await t.page.click('[data-k="vd-ret-ok"]'); await klid(t);
    eq(t.calls.filter(x => x.name === 'admin_order_qc').at(-1).args.p_revision, i.revision, 'revize'); eq(await t.page.locator('.vd-ret').count(), 0, 'formulář');
  },
  'nové přání u nové revize: dokud se nenačte, schválit nejde a staré se neukazuje': async ({ open, eq, ok }) => {
    const t = await open({ route: 'varka', delay: { admin_orders_fast: 1500 } }); await ready(t); eq(await cislo(t), '#3477'); const box = '[data-el="uprava-zakaznika"]', stare = await t.page.textContent(box);
    const i = items(t.state).find(x => x.id === objednavka(t, '#3477').items[0].id); i.revision++; i.edit_note = 'Přidejte brýle'; await t.page.click('[data-act="vl-reload"]'); await t.page.waitForTimeout(900);
    ok(await t.page.isDisabled(okBtn), 'schválit jde se starým přáním'); eq(await t.page.locator(box).count(), 0, 'staré přání'); await t.page.keyboard.press('a'); await t.page.waitForTimeout(200); eq(marks(t), [], 'zápis');
    await ready(t, 15000); const nove = await t.page.textContent(box); ok(nove.includes('Přidejte brýle') && nove !== stare, nove);
  },
  'vrácení, zvětšení a šipka: vrátí se portrét, u kterého byl formulář': async ({ open, eq }) => {
    const t = await open({ route: 'varka' }); await ready(t); const it = objednavka(t, await cislo(t)).items[0];
    await t.page.keyboard.press('r'); await t.page.click('[data-act="vd-zoom"]'); await t.page.waitForSelector('.lightbox img'); await t.page.keyboard.press('ArrowRight'); await t.page.waitForTimeout(500); await t.page.keyboard.press('Escape'); await t.page.waitForTimeout(300);
    eq(await t.page.locator('.lightbox').count(), 0, 'okno'); await t.page.click('[data-k="vd-why-1"]'); await t.page.click('[data-k="vd-ret-ok"]'); await klid(t);
    eq(t.calls.filter(x => x.name === 'admin_order_qc').map(c => c.args.p_item), [it.id], 'zápisy');
  },
  'po jednom: portrét zmizí s otevřeným vrácením, důvod nejde na cizí portrét': async ({ open, eq }) => {
    const t = await open({ route: 'varka' }); await t.page.click('[data-act="vl-manual"]'); const b = '[data-act="vl-approve"]'; await t.page.waitForSelector(b + ':not([disabled])');
    const id = (await t.page.getAttribute(b, 'data-arg')).split(':')[0], i = items(t.state).find(x => x.id === id); await t.page.click('[data-act="vl-back"]'); await t.page.click('[data-k="vlr-1"]');
    Object.assign(i, { production: 'submitted', revision: i.revision + 1 }); await t.page.click('[data-k="vl-reject-ok"]'); await klid(t);
    eq(t.calls.filter(x => x.name === 'admin_order_qc').map(c => c.args.p_item), [id], 'zápisy'); eq(await t.page.locator('.rv-return').count(), 0, 'formulář'); eq((await t.page.getAttribute(b, 'data-arg')).split(':')[0] !== id, true, 'má být další portrét');
  },
  'odeslat hned: co se mezitím změnilo, neodejde a zůstane vypsané': async ({ open, eq, ok }) => {
    const t = await open({ route: 'varka' }); const o = dnes(t.state).orders.filter(x => x.clean);
    await t.page.click('[data-act="vd-send"]'); items(t.state).find(i => i.id === o[0].items[0].id).revision++;
    await t.page.dblclick('[data-act="modal-ok"]').catch(() => {}); await klid(t);
    const c = t.calls.filter(x => x.name === 'admin_batch_send'); eq(c.length, 1, 'počet odeslání'); ok(!c[0].args.p_orders.includes(o[0].order), 'změněná objednávka nesmí odejít');
    ok((await t.page.textContent('[data-el="varka-neodeslano"]')).includes(o[0].name), 'chybí výpis neodeslané');
  },
  'velký formát se netváří, že odejde sám (tiskárna ho nemá)': async ({ open, ok, eq }) => {
    const base = (await import('../data/20-varka.mjs')).dnes;
    const t = await open({ route: 'varka', rpc: { admin_batch_today: (_, { state }) => { const d = base(state), o = d.orders.find(x => x.clean); o.name = '#9001'; o.items[0].size = '90x135'; return d; } } });
    const txt = await t.page.textContent('.vd-row-main:has-text("#9001")'); ok(/Velký formát/.test(txt) && !/samo/.test(txt), txt);
    await t.page.click('.vd-row-main:has-text("#9001")'); await t.page.waitForTimeout(800); eq(await t.page.locator(okBtn).count(), 0, 'nesmí jít pustit');
  },
  'úpravy, které odejdou samy, jde projít bez zápisu': async ({ open, eq, ok }) => {
    const t = await open({ route: 'varka' }); await t.page.click('[data-k="vd-wish"]'); await ready(t); const prvni = await cislo(t);
    ok(await t.page.isVisible('[data-el="uprava-zakaznika"]'), 'má být vidět přání zákazníka'); await t.page.keyboard.press('a'); await klid(t);
    ok(await cislo(t) !== prvni, 'má přijít další'); eq(marks(t), [], 'zápis');
  },
  'výpadek při otevření: hláška a tlačítko Zkusit znovu': async ({ open, RpcError, ok }) => {
    let zle = true; const base = (await import('../data/20-varka.mjs')).dnes;
    const t = await open({ route: 'varka', rpc: { admin_batch_today: (_, { state }) => { if (zle) throw new RpcError('Failed to fetch'); return base(state); } } });
    await t.page.waitForSelector('.vd-hero [data-act="vd-reload"]'); const txt = await t.page.textContent('.vd-hero'); ok(txt.length > 25 && !/fetch/i.test(txt), 'chybí česká hláška: ' + txt); zle = false; await t.page.click('[data-act="vd-reload"]'); await t.page.waitForSelector('.vd-focus h2');
  },
  'pomalý seznam portrétů: náhledy i přání zákazníka doskočí, naslepo schválit nejde': async ({ open, eq, ok }) => {
    const t = await open({ route: 'varka', delay: { admin_orders_fast: 2500, admin_orders_with_fulfilment: 2500 } });
    ok(await t.page.isVisible('.vd-focus h2'), 'várka má být vidět hned'); ok(await t.page.isDisabled(okBtn), 'přání zákazníka ještě není vidět');
    await ready(t); ok(await t.page.isVisible('[data-el="uprava-zakaznika"]'), 'chybí přání'); eq(await t.page.locator('.vd-rows img').count() > 4, true, 'náhledy v seznamu');
  },
  'po jednom: dvojklik schválí jen portrét, který byl vidět': async ({ open, eq, ok }) => {
    const t = await open({ route: 'varka' }); await t.page.click('[data-act="vl-manual"]'); const b = '[data-act="vl-approve"]';
    eq(await t.page.locator('.vd-focus').count(), 0, 'dvě schvalování na jedné stránce');
    await t.page.waitForSelector(b + ':not([disabled])'); await t.page.waitForTimeout(750); const id = (await t.page.getAttribute(b, 'data-arg')).split(':')[0];
    const pocet = () => t.calls.filter(c => c.name === 'admin_order_qc').map(c => c.args.p_item);
    await t.page.keyboard.press('a'); await t.page.waitForTimeout(300); eq(pocet(), [], 'obraz je pod seznamem, naslepo se neschvaluje');
    await t.page.evaluate(async b => { for (let i = 0; i < 5; i++) { document.querySelector(b)?.click(); await new Promise(r => setTimeout(r, 90)); } }, b); await klid(t);
    eq(pocet(), [id], 'zápisy');
  },
};
void uuid;
