// Zprávy: odpověď odejde jednou, správnému člověku a hned se ukáže další; rozepsaný text se neztratí.
import { zprava, support } from '../data/20-inbox.mjs';
const n = (t, jm) => t.calls.filter(c => c.name === jm).length;
const text = (t, s = '.rt-ed') => t.page.locator(s).first().innerText();
const pis = async (t, co) => { await t.page.locator('.rt-ed').first().click(); await t.page.keyboard.press('Control+A'); await t.page.keyboard.type(co); };
const posli = async t => { await t.page.click('[data-k="in-send"]'); await t.page.waitForSelector('[data-el="potvrdit-odpoved"]'); };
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
};
