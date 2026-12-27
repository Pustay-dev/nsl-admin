// Provoz, Styly, Recenze, Videa, Návrhy webu, Zálohy: cesty, kde by chyba stála peníze, důvěru nebo dvojí akci.
const pocet = (t, n) => t.calls.filter(c => c.name === n).length;
const ano = t => t.page.click('#layer [data-act="modal-ok"]');
const text = (t, s) => t.page.locator(s).first().innerText();

export const testy = {
  'Provoz říká dopad na zákazníky a neukazuje interní kódy': async ({ open, ok }) => {
    const t = await open({ device: 'iPhone SE', route: 'provoz' });
    const s = await text(t, '[data-el="co-failuje"]');
    ok(/obraz se nevyrábí/.test(s), 'chybí dopad na zákazníka'); ok(!/needs_review|MISSING_PORTRAIT/.test(s), 'v seznamu je interní kód');
    await t.go('provoz/chyba/' + encodeURIComponent('paid|MISSING_PORTRAIT_REFERENCE'));
    const d = await text(t, '.drawer'); ok(/Co to znamená pro zákazníky/.test(d) && /#3489/.test(d), 'detail nemá dopad nebo objednávku');
  },
  'Provoz: výpadek kontroly má tlačítko a jde z něj ven': async ({ open, ok, RpcError }) => {
    let pada = true;
    const t = await open({ route: 'provoz', fn: { 'atelier-health': () => { if (pada) throw new RpcError('HTTP_500'); return { services: [], failures: [], history: {}, secrets: {} }; } } });
    ok(await t.page.locator('[data-act="ops-reload"]').isVisible(), 'není Zkusit znovu');
    pada = false; await t.page.click('[data-act="ops-reload"]'); await t.page.waitForSelector('[data-el="sluzby"]', { timeout: 4000 });
  },
  'Provoz: mail do tiskárny se vyřeší jednou, i když se kliká dvakrát': async ({ open, eq, ok }) => {
    const t = await open({ route: 'provoz/chyba/' + encodeURIComponent('supplier_mail|needs_review'), delay: { admin_mail_outbox_resolve: 900 } });
    const b = '[data-act="ops-mail"][data-arg^="confirm_sent"]';
    await t.page.click(b); ok(/Tisková data 26/.test(await text(t, '.dialog')), 'dialog neříká, který mail'); await ano(t); await t.page.waitForTimeout(150);
    ok(await t.page.locator(b).isDisabled(), 'tlačítko jde zmáčknout podruhé'); await t.page.waitForTimeout(1500);
    eq(pocet(t, 'admin_mail_outbox_resolve'), 1);
  },
  'Provoz: ze serveru se do stránky nedostane cizí odkaz ani atribut': async ({ open, eq, ok }) => {
    const { fn } = await import('../data/20-ostatni.mjs');
    const t = await open({ route: 'provoz', fn: { 'atelier-health': (a, c) => { const h = structuredClone(fn['atelier-health'](a, c)); h.history.days.forEach(d => { d.level = 'ok" data-vlozeno="1'; }); h.failures.forEach((f, i) => { f.link = i ? 'javascript:window.__js=1' : '#/tisk'; }); h.secrets.where.push({ name: 'X', what: 'x', link: 'javascript:1' }); h.secrets.n8n = [{ name: 'A', type: 't', active: 3, workflows: ['W'] }, { name: 'B', type: 't', active: 0, workflows: [] }]; return h; } } }), p = t.page;
    eq(await p.locator('[data-vlozeno]').count(), 0, 'level se vložil do atributu'); eq(await p.locator('.uptime i.none').count(), await p.locator('.uptime i').count(), 'neznámý stav má být bez dat');
    const s = (await p.locator('[data-el="secrety"]').evaluate(e => e.textContent)).replace(/\u00a0/g, ' '); ok(/3 zapnuté automatizace: W/.test(s) && /žádná zapnutá automatizace ho nepoužívá/.test(s), s.slice(0, 600));
    await t.go('provoz/chyba/' + encodeURIComponent('provider|server_error HTTP 500')); eq(await p.locator('.drawer').count(), 1); eq(await p.locator('a[href^="javascript"]').count(), 0);
    await t.go('provoz/chyba/' + encodeURIComponent('supplier_mail|needs_review')); eq(await p.locator('.drawer .drawer-foot a[href="#/tisk"], .drawer a[href="#/tisk"]').count(), 1, 'odkaz uvnitř adminu má zůstat');
  },
  'Provoz: vyřešený mail zmizí i z druhé chyby pošty do tiskárny': async ({ open, eq, ok }) => {
    const { fn } = await import('../data/20-ostatni.mjs');
    const t = await open({ route: 'provoz/chyba/' + encodeURIComponent('supplier_mail|needs_review'), fn: { 'atelier-health': (a, c) => { const h = structuredClone(fn['atelier-health'](a, c)), m = h.failures.find(f => f.source === 'supplier_mail') || { source: 'supplier_mail', severity: 'bad', title: 'Mail do KvikTisku skončil nejasně', count: 1, last_at: new Date().toISOString() }; h.failures = [{ ...m, code: 'needs_review' }, { ...m, code: 'failed', title: 'Mail do KvikTisku selhal' }]; return h; } } }), p = t.page;
    const druha = 'provoz/chyba/' + encodeURIComponent('supplier_mail|failed'), b = '[data-act="ops-mail"][data-arg^="confirm_sent"]';
    await p.waitForSelector(b, { timeout: 8000 }); await t.go(druha); await p.click(b); await ano(t); await p.waitForTimeout(1200);
    eq(pocet(t, 'admin_mail_outbox_resolve'), 1); eq(await p.locator(b).count(), 0, 'vyřešený mail pořád visí'); await t.go('provoz/chyba/' + encodeURIComponent('supplier_mail|needs_review')); eq(await p.locator(b).count(), 0, 'v první chybě pořád visí');
  },
  'Styly: telefon ukáže 12 stylů, hledání najde i skrytý': async ({ open, eq, ok }) => {
    const t = await open({ device: 'iPhone SE', route: 'styly' });
    eq(await t.page.locator('.style-card').count(), 12); await t.page.click('[data-act="st-more"]'); eq(await t.page.locator('.style-card').count(), 24);
    await t.page.fill('[data-k="styles-q"]', 'Královský portrét 6'); await t.page.waitForTimeout(300);
    ok(/v\sjiném stavu/.test(await text(t, '.page.styles')), 'neporadí, že je styl jinde'); await t.page.click('.empty [data-act="st-status"]'); eq(await t.page.locator('.style-card').count(), 1);
  },
  'Styly: když nedorazí čísla, svítí pomlčka, ne nula': async ({ open, ok, RpcError }) => {
    const t = await open({ route: 'styly', rpc: { admin_style_recent: () => { throw new RpcError('BOOM_FAIL'); } } });
    ok(/—/.test(await text(t, '.style-stats')) && !/\b0\b/.test(await text(t, '.style-stats')), 'ukazuje nulu');
  },
  'Styly: zveřejnění návrhu se pošle jednou a tlačítko zůstane zamčené': async ({ open, eq, ok }) => {
    const t = await open({ route: 'styly', delay: { admin_director_decide: 500, admin_style_bot_list: 700 }, wait: 1800 });
    const b = t.page.locator('.bot-prop', { hasText: 'Zveřejnit novou Olejomalbu' }).locator('[data-v="yes"]');
    await b.click(); ok(/Zákazníci změnu uvidí/.test(await text(t, '.dialog')), 'neříká dopad'); await ano(t);
    for (let i = 0; i < 8; i++) { await t.page.waitForTimeout(100); await t.page.evaluate(() => [...document.querySelectorAll('.bot-prop')].find(x => /novou\sOlejomalbu/.test(x.innerText) && !x.closest('.bot-old'))?.querySelector('[data-v="yes"]')?.click()); }
    eq(await t.page.locator('.dialog').count(), 0, 'otevřel se druhý dotaz'); eq(pocet(t, 'admin_director_decide'), 1);
  },
  'Videa: Ano se pošle jednou, druhé Mini na stejný mail se ptá': async ({ open, eq, ok }) => {
    const t = await open({ device: 'iPhone SE', route: 'videa', delay: { 'qr-video': 600 } });
    const b = t.page.locator('.qrv-card').nth(0).locator('.qrv-yes'); await b.dblclick(); await t.page.waitForTimeout(1500); eq(pocet(t, 'qr-video'), 1);
    await t.page.locator('.qrv-card', { hasText: 'velmi.dlouha' }).locator('.qrv-yes').click(); ok(/už dostal/.test(await text(t, '.dialog')), 'neupozorní na druhé Mini'); eq(pocet(t, 'qr-video'), 1);
  },
  'Videa: druhé ťuknutí na Ano nedá Mini dalšímu zákazníkovi': async ({ open, eq, ok }) => {
    const t = await open({ device: 'iPhone SE', route: 'videa' }), p = t.page, b = p.locator('.qrv-card').first().locator('.qrv-yes');
    await b.evaluate(e => e.scrollIntoView({ block: 'center' })); await p.waitForTimeout(200); const m = await b.boundingBox(), x = m.x + m.width / 2, y = m.y + m.height / 2, tuk = () => p.touchscreen.tap(x, y);
    await tuk(); await p.waitForSelector('.qrv-hotovo'); ok(/zakaznik1@example\.cz/.test(await text(t, '#toasts')), 'hláška neříká komu: ' + await text(t, '#toasts'));
    await p.waitForTimeout(700); ok(/Hotovo/.test(await text(t, '.qrv-card')) && /zakaznik1@/.test(await text(t, '.qrv-card')), 'vyřízená karta zmizela hned'); await tuk(); await p.waitForTimeout(200); eq(pocet(t, 'qr-video'), 1, 'ťuknutí do hotové karty');
    await p.evaluate(async () => { while (document.querySelector('.qrv-hotovo')) await new Promise(r => setTimeout(r, 30)); document.querySelector('.qrv-yes').click(); document.querySelector('.qrv-no').click(); }); await p.waitForTimeout(150); // rovnou ve stránce, ať na vytíženém stroji neuteče ta sekunda
    eq(await p.locator('.dialog').count(), 0, 'těsně po posunu se otevřel dotaz na dalšího'); eq(pocet(t, 'qr-video'), 1); ok(/posunuly/.test(await text(t, '#toasts')), 'odmítnutí mlčí');
    await p.waitForTimeout(1100); await p.locator('.qrv-card', { hasText: 'zakaznik3@' }).locator('.qrv-yes').click(); await p.waitForTimeout(400); eq(pocet(t, 'qr-video'), 2, 'po sekundě už to má jít');
  },
  'Videa: rozehrané video přežije překreslení': async ({ open, ok }) => {
    const t = await open({ route: 'videa' });
    await t.page.evaluate(() => { document.querySelector('.qrv-card video')._znacka = 1; }); await t.page.click('.qrv-no'); await t.page.waitForTimeout(300); await t.page.click('[data-act="modal-cancel"].dlg-x'); await t.page.click('[data-act="qrv-reload"]'); await t.page.waitForTimeout(500);
    ok(await t.page.evaluate(() => document.querySelector('.qrv-card video')?._znacka === 1), 'přehrávač se vyrobil znovu');
  },
  'Recenze: začíná se tím, co čeká, schválená hned zmizí': async ({ open, eq }) => {
    const t = await open({ route: 'zpetna-vazba' }); await t.page.click('[data-act="fb-tab"][data-arg="recenze"]'); await t.page.waitForTimeout(700);
    eq(await t.page.locator('.fb-item').count(), 9); await t.page.locator('.fb-item [data-status="approved"]').first().dblclick(); await t.page.waitForTimeout(700);
    eq(await t.page.locator('.fb-item').count(), 8); eq(pocet(t, 'admin_feedback_moderate'), 1);
  },
  'Zeď: Odstranit v přehrávači maže to, na co se člověk dívá': async ({ open, eq }) => {
    const t = await open({ route: 'zpetna-vazba' }), smaz = [];
    await t.page.locator('.zv-play').first().click(); await t.page.waitForTimeout(300);
    for (let i = 0; i < 2; i++) { smaz.push(await t.page.evaluate(() => (document.querySelector('.zv-lb video, .zv-lb img').src.match(/m\d+/) || [])[0])); await t.page.click('[data-zv="lb-del"]'); await t.page.waitForTimeout(900); }
    eq(t.calls.filter(c => c.name === 'admin_feedback_wall_set').map(c => 'm' + (Number(c.args.p_ref.slice(-3)) - 500)), smaz);
  },
  'Zeď: Odstranit těsně po samovolném přechodu na další video nic nesmaže': async ({ open, eq, ok }) => {
    const t = await open({ route: 'zpetna-vazba' }), p = t.page, kdo = () => p.locator('.zv-lb-bar b').innerText(); await p.locator('.zv-play').first().click(); await p.waitForTimeout(300); const prvni = await p.locator('.zv-lb-n').innerText();
    await p.evaluate(() => { document.querySelector('.zv-lb video').dispatchEvent(new Event('ended')); document.querySelector('[data-zv="lb-del"]').click(); }); await p.waitForTimeout(150);
    ok(await p.locator('.zv-lb-n').innerText() !== prvni, 'nepřešlo na další'); eq(pocet(t, 'admin_feedback_wall_set'), 0, 'smazalo se video, na které se nikdo nestihl podívat');
    await p.waitForTimeout(1000); const jmeno = await kdo(); await p.click('[data-zv="lb-del"]'); await p.waitForTimeout(400); eq(pocet(t, 'admin_feedback_wall_set'), 1); ok((await text(t, '#toasts')).includes(jmeno), 'hláška bez jména: ' + await text(t, '#toasts'));
  },
  'Zeď: když se úprava pochvaly neuloží, text zůstane': async ({ open, eq, RpcError }) => {
    const t = await open({ route: 'zpetna-vazba', rpc: { admin_feedback_wall_set: () => { throw new RpcError('SERVER_SPADL'); } } });
    await t.page.locator('[data-zv="edit"]').first().click(); await t.page.fill('[data-zv-form] textarea', 'Moje úprava'); await t.page.click('[data-zv-form] [type=submit]'); await t.page.waitForTimeout(800);
    eq(await t.page.inputValue('[data-zv-form] textarea'), 'Moje úprava');
  },
  'Zálohy: obnova řekne co a kdy a nejde spustit dvakrát': async ({ open, eq, ok }) => {
    const t = await open({ route: 'zalohy', delay: { admin_theme_restore: 400, admin_theme_backups: 600 }, wait: 1500 });
    await t.page.locator('.zal-head').first().click(); const b = t.page.locator('[data-act="zal-restore"]'); await b.first().click();
    ok(/NSL živý web/.test(await text(t, '.dialog')) && /Živý web se nezmění/.test(await text(t, '.dialog')), 'dialog neříká co'); await ano(t); await t.page.waitForTimeout(150);
    ok(await b.first().isDisabled(), 'jde zmáčknout podruhé'); await t.page.waitForTimeout(1500); ok(await b.first().isDisabled(), 'během obnovy jde spustit další'); eq(pocet(t, 'admin_theme_restore'), 1);
  },
  'Návrhy webu: po výběru je hned vidět další krok, výpadek neradí zkusit znovu naslepo': async ({ open, ok, eq }) => {
    const t = await open({ route: 'navrhy' }); await t.page.locator('.nav-opt').first().dblclick(); await t.page.waitForTimeout(700);
    ok(/Zkopírovat zprávu/.test(await text(t, '.page.navrhy')), 'nevidí další krok'); eq(pocet(t, 'admin_web_proposal_decide'), 1);
    await t.page.click('[data-act="nav-tab"][data-arg="new"]'); await t.ctx.route('**/rpc/admin_web_proposal_decide', r => r.abort()); await t.page.click('[data-status="later"]'); await t.page.waitForTimeout(500);
    ok(/nevíme, jestli se to provedlo/.test(await text(t, '.toast')), 'hláška při výpadku: ' + await text(t, '.toast').catch(() => 'žádná'));
  },
};
