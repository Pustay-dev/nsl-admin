// Zprávy: odpověď odejde jednou, správnému člověku a hned se ukáže další; rozepsaný text se neztratí.
import { zprava, support, rpc as R } from '../data/20-inbox.mjs';
import { uuid } from '../data/10-objednavky.mjs';
const n = (t, jm) => t.calls.filter(c => c.name === jm).length;
const text = async (t, s = '.rt-ed') => (await t.page.locator(s).first().innerText()).replace(/\u00a0/g, ' ');
const pis = async (t, co) => { await t.page.locator('.rt-ed').first().click(); await t.page.keyboard.press('Control+A'); await t.page.keyboard.type(co); };
const posli = async t => { await t.page.click('[data-k="in-send"]'); await t.page.waitForSelector('[data-el="potvrdit-odpoved"]'); };
const ulozeno = (t, druh = 'edit') => t.page.evaluate(d => Object.entries(localStorage).filter(([k]) => k.startsWith('atelier.inbox.' + d + ':')).map(([k, v]) => ({ k, ...JSON.parse(v) })), druh);
const jinde = (t, k, v) => t.page.evaluate(([key, x]) => { localStorage.setItem(key, JSON.stringify({ at: Date.now() + 5, ...x })); dispatchEvent(new Event('hashchange')); }, [k, v]); // zápis z dnešního adminu nebo jiného okna
const obnovit = async (t, ms = 1500) => { await t.page.click('h1'); await t.page.click('[data-act="in-reload"]'); await t.page.waitForTimeout(ms); };
const novaOdZakaznika = (t, id, co = {}) => { const s = support(t.state), m = s.find(x => x.id === id), n = { ...m, id: zprava(999), at: new Date().toISOString(), body: 'Ještě jedna věc', snippet: 'Ještě jedna věc', status: 'needs_review', draft: null, actions: [], files: [], ...co }; s.push(n); return n; };
const PRVNI = zprava(1), PRILOHY = zprava(5), BEZ = zprava(6), KROK = zprava(4), DVE = zprava(11);
export const testy = {
  'schválená odpověď odejde jednou a rovnou se otevře další konverzace': async ({ open, ok, eq }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500 });
    await pis(t, 'Moje vlastní odpověď');
    await posli(t); ok((await t.page.innerText('[data-el="potvrdit-odpoved"]')).includes('zakaznik2@example.cz'), 'v potvrzení chybí adresa');
    await t.page.dblclick('[data-act="modal-ok"]'); await t.page.waitForTimeout(1200);
    eq(n(t, 'admin_support_approve'), 1, 'počet odeslání'); eq(t.state.odeslano[0].text, 'Moje vlastní odpověď'); eq(t.state.odeslano[0].zprava, PRVNI);
    ok(!t.page.url().includes(PRVNI) && /#\/inbox\/.+/.test(t.page.url()), 'neotevřela se další: ' + t.page.url());
    ok(!(await t.page.locator('.th-name', { hasText: 'Lucie Němcová' }).count()) || !(await t.page.locator(`.thread[href="#/inbox/${PRVNI}"]`).count()), 'vyřízená zůstala mezi nevyřízenými');
  },
  'ztracená odpověď serveru: ověří se čtením, podruhé se neposílá': async ({ open, eq, ok }) => {
    let volani = 0;
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500, rpc: { admin_support_approve: (a, { state }) => { volani++; const m = support(state).find(x => x.draft?.id === a.p_draft_id); m.draft.status = 'approved'; throw new Error('TypeError: Failed to fetch'); } } });
    t.errors.length = 0; await posli(t); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(1500);
    eq(volani, 1); ok((await t.page.innerText('#toasts')).includes('odejde do minuty'), 'mělo se poznat, že odešla'); t.errors.length = 0;
  },
  'chyba serveru: nic neodejde, text zůstane, tlačítko jde zmáčknout znovu': async ({ open, RpcError, eq, ok }) => {
    let poprve = true;
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500, rpc: { admin_support_draft_attachments: () => { if (poprve) { poprve = false; throw new RpcError('SUPPORT_ATTACHMENTS_TOO_LARGE'); } return { ok: true }; } } });
    await pis(t, 'Text, který musí zůstat'); await posli(t); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(700);
    eq(n(t, 'admin_support_approve'), 0); eq(await text(t), 'Text, který musí zůstat'); ok(await t.page.isEnabled('[data-k="in-send"]'), 'tlačítko zůstalo zaseknuté');
    await posli(t); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(900); eq(t.state.odeslano.length, 1);
  },
  'rozepsaná úprava i vlastní zpráva přežijí obnovení stránky': async ({ open, eq, ok }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500 });
    await pis(t, 'Rozepsáno A'); await t.go('inbox/' + BEZ, 1200); await t.page.click('[data-k="in-new"]'); await t.page.waitForTimeout(300); await pis(t, 'Rozepsáno B');
    await t.page.reload(); await t.page.waitForTimeout(2500);
    eq(await text(t), 'Rozepsáno B', 'vlastní zpráva'); await t.page.click('[data-act="in-new-x"]'); ok((await t.page.innerText('[data-k="in-new"]')).includes('Pokračovat'), 'odložená zpráva není poznat');
    await t.go('inbox/' + PRVNI, 1200); eq(await text(t), 'Rozepsáno A', 'úprava konceptu');
  },
  'přepsání od Tužky jde vrátit': async ({ open, eq, ok }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500 });
    await pis(t, 'Moje věta'); await t.page.click('[data-act="in-tz"]'); await t.page.waitForTimeout(200); await t.page.click('[data-act="in-tz"]'); await t.page.waitForTimeout(700);
    ok((await text(t)).includes('odesíláme zítra'), 'Tužka nepřepsala'); await t.page.click('[data-act="in-prev"]'); await t.page.waitForTimeout(200); eq(await text(t), 'Moje věta');
  },
  'nový koncept nevezme člověku rozepsaný text': async ({ open, ok, eq }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500 });
    await pis(t, 'Už skoro hotovo'); const m = support(t.state).find(x => x.id === PRVNI); m.draft = { ...m.draft, id: '99999999-0000-4000-8000-000000000001', body_text: 'Jiný koncept' };
    await t.page.click('h1'); await t.page.click('[data-act="in-reload"]'); await t.page.waitForTimeout(1200);
    eq(await text(t), 'Jiný koncept'); ok((await t.page.innerText('[data-el="rozepsany-text"]')).includes('Už skoro hotovo'), 'rozepsaný text zmizel');
    await t.page.click('[data-act="in-zb-dat"]'); await t.page.waitForTimeout(200); eq(await text(t), 'Už skoro hotovo');
  },
  'kolega odpověděl dřív: podruhé nic neodejde': async ({ open, ok, eq }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 2500 }); await t.page.waitForSelector('[data-k="in-send"]'); support(t.state).find(x => x.id === PRVNI).draft.status = 'sent';
    await posli(t); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(900);
    eq((t.state.odeslano || []).length, 0); ok(/(někdo|Koncept už)/.test(await t.page.innerText('#toasts')), 'chybí vysvětlení');
  },
  'hromadná kontrola: podržené A neodešle další zprávu, která ještě nebyla vidět': async ({ open, eq, ok }) => {
    const t = await open({ route: 'inbox', wait: 1500 }); await t.page.click('[data-act="ib-on"]'); await t.page.waitForTimeout(500);
    while (!(await t.page.innerText('.ib-msg')).includes('babička')) { await t.page.click('.rv-actions [data-act="ib-skip"]'); await t.page.waitForTimeout(500); }
    await t.page.waitForTimeout(800); await t.page.keyboard.press('a'); await t.page.click('[data-act="modal-ok"]');
    for (let i = 0; i < 6; i++) { await t.page.waitForTimeout(90); await t.page.keyboard.press('a'); }
    await t.page.waitForTimeout(300); eq(n(t, 'admin_support_approve'), 1, 'odeslaných'); ok((await t.page.innerText('.ib-msg')).includes('dárek'), 'neukázala se další');
  },
  'hromadná kontrola: když kolega vyřídí zprávu pod rukama, stisk A neodešle tu, která naskočila místo ní': async ({ open, eq }) => {
    const t = await open({ route: 'inbox', wait: 1500 }), je = x => t.page.waitForFunction(y => document.querySelector('.ib-msg')?.innerText.includes(y), x); await t.page.click('[data-act="ib-on"]'); await t.page.waitForTimeout(500);
    const kde = async x => { while (!(await t.page.innerText('.ib-msg')).includes(x)) { await t.page.click('.rv-actions [data-act="ib-skip"]'); await t.page.waitForTimeout(400); } };
    await kde('pořád nepřišel'); await t.page.click('[data-act="ib-send"]'); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(900); eq(t.state.odeslano.length, 1);
    await kde('babička'); await t.page.waitForTimeout(800); const m = support(t.state).find(x => x.id === zprava(12)); m.status = 'answered'; m.draft.status = 'sent';
    await t.page.evaluate(() => { const D = Date.now; Date.now = () => D() + 70000; dispatchEvent(new Event('visibilitychange')); }); await je('dárek'); await t.page.keyboard.press('a'); await t.page.waitForTimeout(500);
    eq(t.state.odeslano.length, 1, 'odeslaných');
  },
  'vyřízeno bez odpovědi: zamčená zpráva se nehlásí jako hotová': async ({ open, RpcError, ok }) => {
    const t = await open({ route: 'inbox/' + BEZ, wait: 1500, rpc: { admin_support_set_status: () => { throw new RpcError('SUPPORT_STATUS_LOCKED'); } } });
    await t.page.click('[data-act="in-answered"]'); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(500);
    ok((await t.page.innerText('#toasts')).includes('nejde'), 'tvrdí, že je hotovo');
  },
  'krok, který selže, zastaví odeslání; po opravě odejde mail jednou': async ({ open, RpcError, eq, ok }) => {
    let poprve = true;
    const t = await open({ route: 'inbox/' + KROK, wait: 1500, rpc: { admin_order_send_back: () => { if (poprve) { poprve = false; throw new RpcError('STALE_PRINT_REVISION'); } return { ok: true }; } } });
    await posli(t); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(700); eq(n(t, 'admin_support_approve'), 0); ok(await t.page.locator('.tz-err').count(), 'chyba kroku není vidět');
    await posli(t); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(900); eq(n(t, 'admin_support_approve'), 1); eq(n(t, 'admin_order_send_back'), 2);
  },
  'vyřízené zprávy se samy znovu nečtou, ruční obnovení je přečte': async ({ open, ok, eq }) => {
    const t = await open({ route: 'inbox/' + PRILOHY, wait: 1800 }); await t.page.waitForSelector('[data-k="in-send"]'); await t.page.waitForTimeout(600);
    const cteni = id => t.calls.filter(c => c.name === 'admin_support_get' && c.args.p_id === id).length;
    const stara = [...new Set(t.calls.filter(c => c.name === 'admin_support_get').map(c => c.args.p_id))].find(id => support(t.state).find(m => m.id === id).status === 'answered'), pred = cteni(stara);
    await t.page.evaluate(() => { const D = Date.now; Date.now = () => D() + 70000; document.dispatchEvent(new Event('visibilitychange')); dispatchEvent(new Event('visibilitychange')); }); for (let i = 0; i < 40 && cteni(PRILOHY) < 2; i++) await t.page.waitForTimeout(150);
    ok(cteni(PRILOHY) > 1, 'nevyřízená se má obnovit'); eq(cteni(stara), pred, 'vyřízená se četla znovu');
    await t.page.click('[data-act="in-reload"]'); for (let i = 0; i < 40 && cteni(stara) === pred; i++) await t.page.waitForTimeout(150); ok(cteni(stara) > pred, 'ruční obnovení nic nepřečetlo');
  },
  'nová zpráva po výpadku: dokud se neví, jestli odešla, nejde poslat podruhé, ani po obnovení stránky': async ({ open, eq, ok }) => {
    let mrtvo = false; const t = await open({ route: 'inbox/' + BEZ, wait: 1800, rpc: { admin_support_approve: (a, { state }) => { const m = support(state).find(x => x.draft?.id === a.p_draft_id); m.draft.status = 'sent'; m.status = 'answered'; mrtvo = true; throw new Error('sit'); } } });
    await t.ctx.route('**/rpc/admin_support_get', r => (mrtvo ? r.abort() : r.fallback()));
    const zkus = async () => { await t.page.click('[data-k="nw-send"]'); await t.page.click('[data-act="modal-ok"]'); for (let i = 0; i < 40 && await t.page.locator('[data-k="nw-send"][aria-busy]').count(); i++) await t.page.waitForTimeout(150); };
    await t.page.click('[data-k="in-new"]'); await t.page.waitForTimeout(200); await t.page.keyboard.type('Dobrý den, posíláme fakturu.'); eq(await text(t), 'Dobrý den, posíláme fakturu.', 'psaní hned po otevření'); await zkus();
    ok((await t.page.innerText('#toasts')).includes('nejde zjistit'), 'mělo přiznat, že neví'); mrtvo = false; await t.page.reload(); await t.page.waitForTimeout(2200);
    if (await t.page.locator('[data-k="nw-send"]').count()) await zkus();
    eq(n(t, 'admin_support_compose'), 1, 'vytvořených zpráv'); eq(n(t, 'admin_support_approve'), 1, 'odeslaných'); t.errors.length = 0;
  },
  'označený text přežije překreslení na pozadí': async ({ open, eq }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500 }); await pis(t, 'jedna dva tři');
    await t.page.keyboard.press('Control+A'); await t.page.evaluate(() => window.dispatchEvent(new Event('hashchange'))); await t.page.waitForTimeout(150);
    await t.page.evaluate(() => { document.getElementById('app')._html = ''; window.dispatchEvent(new Event('hashchange')); }); await t.page.waitForTimeout(150);
    await t.page.keyboard.type('nové'); eq(await text(t), 'nové');
  },
  'telefon: konverzace se otevře na nevyřízené zprávě a po odeslání jde na další': async ({ open, ok, eq }) => {
    const t = await open({ device: 'iPhone SE', route: 'inbox/' + DVE, wait: 1800 });
    await t.page.waitForSelector('[data-k="in-send"]'); await t.page.waitForTimeout(400);
    const y = await t.page.evaluate(id => document.querySelector(`[data-m="${id}"]`).getBoundingClientRect().top, zprava(10)); ok(y > 40 && y < 260, 'nevyřízená zpráva není nahoře, ale na ' + Math.round(y));
    await t.page.tap('[data-k="in-send"]'); await t.page.waitForTimeout(300); ok(!(await t.page.locator('[data-act="modal-ok"]').count()), 'nabízí odeslání dřív, než je dopis vidět'); ok(await t.page.evaluate(() => document.querySelector('.rt-ed').getBoundingClientRect().top < innerHeight - 160), 'dopis není vidět');
    await t.page.tap('[data-k="in-send"]'); await t.page.tap('[data-act="modal-ok"]'); await t.page.waitForTimeout(1200);
    eq(t.state.odeslano.length, 1); ok(!t.page.url().includes(DVE), 'zůstal na stejné'); eq(support(t.state).find(m => m.id === zprava(10)).status, 'answered', 'druhá zpráva konverzace');
  },
  'text přepsaný v jiném okně nebo v dnešním adminu platí i v otevřené konverzaci a ten zdejší jde vrátit': async ({ open, eq }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500 }); await pis(t, 'Psáno tady'); await t.page.click('h1');
    const [z] = await ulozeno(t); await jinde(t, z.k, { subject: z.subject, body: 'Psáno v druhém okně' }); await t.page.waitForTimeout(300);
    eq(await text(t), 'Psáno v druhém okně'); await t.page.click('[data-act="in-unkeep"]'); await t.page.waitForTimeout(200); eq((await ulozeno(t)).length, 1);
  },
  'text, který už odešel odjinud, se nenabídne podruhé': async ({ open, eq }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500 }); await pis(t, 'Odesláno z dnešního adminu'); await t.page.waitForTimeout(100);
    const m = support(t.state).find(x => x.id === PRVNI); Object.assign(m.draft, { status: 'sent', body_text: 'Odesláno z dnešního adminu', sent_at: new Date().toISOString() }); m.status = 'answered';
    await obnovit(t); eq(await t.page.locator('[data-el="rozepsany-text"]').count(), 0, 'nabídek'); eq((await t.page.innerText('[data-k="in-new"]')).trim(), 'Napsat novou zprávu');
  },
  '„Použít odpověď“ z Dnes se v konverzaci ukáže, i když už byly Zprávy otevřené': async ({ open, ok, eq }) => {
    const M = uuid(300001), t = await open({ route: 'inbox/' + PRVNI, wait: 1500, rpc: { admin_support_attachments: (a, c) => (a.p_message_id === M ? [] : R.admin_support_attachments(a, c)),
      admin_support_get: (a, c) => (a.p_id !== M ? R.admin_support_get(a, c) : { message: { id: M, from_email: 'a@example.cz', subject: 'Chci zpět peníze', body_text: 'Chci zpět peníze', received_at: new Date().toISOString(), status: 'awaiting_approval' }, draft: { id: 'k1', status: 'pending', body_text: 'Koncept od Tužky', subject: 'Re: x', attachments: [] }, actions: [], thread: [] }) } });
    await t.go('dnes', 1500); await t.page.locator('.hori > li', { hasText: 'Chce peníze zpět' }).first().locator('.hori-main').click(); await t.page.waitForTimeout(400); await t.page.click('[data-act="hori-use"]'); await t.page.waitForTimeout(1500);
    ok((await text(t)).includes('omlouváme se za zmatek'), 'v poli je: ' + (await text(t)).slice(0, 60)); eq((await ulozeno(t)).find(x => x.k.endsWith(':k1')).msg, M, 'zpráva u textu');
  },
  'nejisté odeslání se pamatuje i u nové zprávy od zákazníka: stejný text neodejde podruhé': async ({ open, eq, ok }) => {
    let mrtvo = false; const t = await open({ route: 'inbox/' + BEZ, wait: 1800, rpc: { admin_support_approve: (a, { state }) => { const m = support(state).find(x => x.draft?.id === a.p_draft_id); Object.assign(m.draft, { status: 'sent', sent_at: new Date().toISOString(), body_text: a.p_body + ' (podpis)' }); m.status = 'answered'; mrtvo = true; throw new Error('sit'); } } });
    await t.ctx.route('**/rpc/admin_support_get', r => (mrtvo ? r.abort() : r.fallback()));
    await t.page.click('[data-k="in-new"]'); await t.page.waitForTimeout(200); await pis(t, 'Fakturu posíláme.'); await t.page.click('[data-k="nw-send"]'); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(3000);
    mrtvo = false; novaOdZakaznika(t, BEZ); await obnovit(t, 2200); eq(await text(t), 'Fakturu posíláme.');
    await t.page.click('[data-k="nw-send"]'); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(1200);
    eq(n(t, 'admin_support_compose'), 1, 'vytvořených zpráv'); ok((await t.page.innerText('#toasts')).includes('už zákazníkovi odešla'), 'chybí vysvětlení'); t.errors.length = 0;
  },
  'ztracená odpověď při zakládání vlastní zprávy: odejde jednou a znovu se nenabízí': async ({ open, eq, ok }) => {
    let poprve = true; const t = await open({ route: 'inbox/' + BEZ, wait: 1500 });
    await t.ctx.route('**/rpc/admin_support_compose', async r => { if (r.request().method() === 'OPTIONS' || !poprve) return r.fallback(); poprve = false; const b = JSON.parse(r.request().postData()); R.admin_support_compose(b, { state: t.state }); return r.abort(); });
    await t.page.click('[data-k="in-new"]'); await t.page.waitForTimeout(200); await pis(t, 'Fakturu posíláme.'); await t.page.click('[data-k="nw-send"]'); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(2000);
    ok((await t.page.innerText('#toasts')).includes('zůstal jako koncept'), 'mělo říct, že zůstal koncept'); eq((await ulozeno(t, 'new')).length, 0, 'rozepsaných nových');
    await t.page.click('[data-k="in-send"]'); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(1000); eq(t.state.odeslano.length, 1);
    const m = support(t.state).find(x => x.id === BEZ); Object.assign(m.draft, { status: 'sent', sent_at: new Date().toISOString() }); m.status = 'answered'; await t.go('inbox/' + BEZ, 400); await obnovit(t);
    eq((await t.page.innerText('[data-k="in-new"]')).trim(), 'Napsat novou zprávu'); t.errors.length = 0;
  },
  'krok ze starého konceptu se k novému neprovede': async ({ open, eq, ok }) => {
    const t = await open({ route: 'inbox/' + KROK, wait: 1500 }), m = support(t.state).find(x => x.id === KROK); m.draft = { ...m.draft, id: uuid(740901), body_text: 'Nic měnit nebudeme.', tuzka: null };
    await obnovit(t); ok(!(await t.page.innerText('[data-k="in-send"]')).includes('změna'), 'krok zůstal u nového konceptu'); await posli(t); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(900);
    eq(n(t, 'admin_order_send_back'), 0, 'provedených kroků'); eq(t.state.odeslano.length, 1);
  },
  'krok, který si člověk právě vyžádal od Tužky, nezmizí': async ({ open, ok }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500, fn: { 'atelier-tuzka': () => ({ text: 'SHRNUTÍ: x\n---\nVrátíme do výroby.', looked: [], usage: {}, proposals: [{ typ: 'poslat_zpet', polozka: uuid(1), revize: 1, cislo: '#3488', popis: 'Vrátit', duvod: 'x' }] }) } });
    await t.page.click('[data-act="in-tz"]'); await t.page.waitForTimeout(200); await t.page.click('[data-act="in-tz"]'); await t.page.waitForTimeout(700); await obnovit(t);
    ok((await text(t, '[data-k="in-send"]')).includes('+ 1 změna'), 'krok zmizel');
  },
  'text změněný během potvrzování neodejde': async ({ open, eq, ok }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500 }); await pis(t, 'Text, který jsem četl'); const [z] = await ulozeno(t); await posli(t);
    await jinde(t, z.k, { subject: z.subject, body: 'Text, který nikdo nečetl' }); await t.page.waitForTimeout(200); await t.page.click('[data-act="modal-ok"]'); await t.page.waitForTimeout(700);
    eq(n(t, 'admin_support_approve'), 0, 'odeslaných'); ok((await t.page.innerText('#toasts')).includes('mezitím změnila'), 'chybí vysvětlení');
  },
  'pokyn pro Tužku se nepíše do dopisu a zkratky počkají; než Tužka dopíše, odeslat nejde': async ({ open, eq, ok }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500, fn: { 'atelier-tuzka': async () => { await new Promise(z => setTimeout(z, 1200)); return { text: 'SHRNUTÍ: x\n---\nNový text', looked: [], usage: {}, proposals: [] }; } } });
    await pis(t, 'Můj dopis'); await t.page.click('[data-act="in-tz"]'); await t.page.waitForTimeout(80); await t.page.keyboard.type('jkr kratší');
    eq(await text(t), 'Můj dopis'); eq(await t.page.inputValue('[data-input="tz-note"]'), 'jkr kratší'); const url = t.page.url();
    await t.page.click('h1'); await t.page.keyboard.press('j'); await t.page.waitForTimeout(200); eq(t.page.url(), url, 'J přeskočilo na jiného zákazníka');
    await t.page.click('[data-act="in-tz"]'); await t.page.waitForTimeout(200); ok(!(await t.page.isEnabled('[data-k="in-send"]')), 'odeslat jde, i když Tužka píše'); await t.page.waitForTimeout(1500); ok(await t.page.isEnabled('[data-k="in-send"]'), 'odeslat zůstalo vypnuté');
  },
  'hromadná kontrola: odpověď s čerstvě nahranou přílohou odtud neodejde': async ({ open, eq, ok }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500 }); await t.page.setInputFiles('.composer input[type=file]', { name: 'faktura.pdf', mimeType: 'application/pdf', buffer: Buffer.from('x') }); await t.page.waitForTimeout(700);
    await t.go('inbox', 800); await t.page.click('[data-act="ib-on"]'); await t.page.waitForTimeout(500); while (!(await t.page.innerText('.ib-msg')).includes('dárek')) { await t.page.click('.rv-actions [data-act="ib-skip"]'); await t.page.waitForTimeout(400); }
    eq(await t.page.locator('[data-act="ib-send"]').count(), 0, 'tlačítek k odeslání'); ok((await t.page.innerText('.ib-draft')).includes('přiložené soubory'), 'chybí důvod');
  },
  'rozepsaný text jiného účtu se neukáže ani nesmaže': async ({ open, eq, ok }) => {
    const t = await open({ route: 'inbox/' + PRVNI, wait: 1500 }), puvodni = await text(t); await pis(t, 'Text kolegy'); const [z] = await ulozeno(t); ok(z.kdo, 'text nemá účet');
    await t.page.evaluate(k => localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), kdo: 'jiny-ucet' })), z.k); await t.page.reload(); await t.page.waitForTimeout(2200);
    eq(await text(t), puvodni, 'cizí text v poli'); await pis(t, 'Můj text'); eq((await ulozeno(t)).map(x => x.body).sort(), ['Můj text', 'Text kolegy']); await t.page.reload(); await t.page.waitForTimeout(2000); eq(await text(t), 'Můj text');
  },
  'Esc v dopise jen opustí pole': async ({ open, eq, ok }) => {
    const t = await open({ route: 'inbox/' + KROK, wait: 1500 }); await t.page.locator('.rt-ed').first().click(); await t.page.keyboard.press('Escape'); await t.page.waitForTimeout(300);
    ok(t.page.url().includes(KROK), 'skočil jinam: ' + t.page.url()); eq(await t.page.evaluate(() => !!document.activeElement.closest('.rt-ed')), false, 'pole má pořád kurzor');
    await t.page.keyboard.press('Escape'); await t.page.waitForTimeout(300); ok(t.page.url().includes(KROK), 'druhé Esc otevřelo jiného zákazníka');
    await t.page.setViewportSize({ width: 1366, height: 768 }); await t.page.waitForTimeout(400); await t.page.keyboard.press('Escape'); await t.page.waitForTimeout(500);
    ok(await t.page.locator('.inbox-list').isVisible() && !(await t.page.locator('.conv').count()), '1366 px: Esc má ukázat seznam, ne jiného zákazníka');
    await t.page.locator('.thread').first().focus(); await t.page.keyboard.press('Tab'); ok((await t.page.evaluate(() => getComputedStyle(document.querySelectorAll('.thread')[1]).boxShadow)) !== 'none', 'v seznamu není vidět, kde jsem');
  },
  'telefon: poznámka týmu je vidět u zprávy i v potvrzení': async ({ open, ok }) => {
    const t = await open({ device: 'iPhone SE', route: 'inbox/' + zprava(2), wait: 1800 }), y = await t.page.evaluate(() => document.querySelector('.conv-note').getBoundingClientRect().top); ok(y > 40 && y < 300, 'poznámka je na ' + Math.round(y));
    await t.page.tap('[data-k="in-send"]'); await t.page.waitForTimeout(400); if (!(await t.page.locator('[data-act="modal-ok"]').count())) await t.page.tap('[data-k="in-send"]'); ok((await t.page.innerText('[data-el="potvrdit-odpoved"]')).includes('nový výtisk zdarma'), 'v potvrzení chybí');
  },
};
