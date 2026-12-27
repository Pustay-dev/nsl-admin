// Mini zdarma (Jakub 18. 12.): jednorázový slevový kód na Mini portrét jedním klepnutím, místo skriptu mini-link.cmd na počítači.
// Edge atelier-mini-kod: Shopify kód OMLUVA-… nebo VIDEO-…, pevná sleva 1 290 Kč na 1 Mini, 1 použití, platí 10 dní.
// Platí 10 dní (Jakub 18. 12.). Seznam = RPC admin_mini_codes.
import { ui, set, toast, confirm } from '../ui.js';
import { esc, dateShort, ago } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload, peek } from '../remote.js';

const st = () => (ui.f.mini ||= { kind: 'video', note: '', busy: false, last: null });
// Odkaz otevře na webu oddělenou Mini session (nsl-gff.js MINI_MODE): jen Mini, vlastní košík s kódem; po objednávce kód (1 použití) přestane platit.
const link = code => `https://nechsenakreslit.cz/?nsl_mini=1&kod=${encodeURIComponent(code)}`;
const msg = (x) => (x.kind === 'video'
  ? `Moc děkujeme za video! Jako poděkování vám posíláme portrét Mini zdarma, i s poštovným. Stačí otevřít tento odkaz, nahrát fotku a vybrat styl, Mini už je zdarma v košíku: ${link(x.code)} (kód ${x.code}, platí do ${dateShort(Date.parse(x.ends_at))}).`
  : `Omlouváme se za komplikace. Jako omluvu vám posíláme portrét Mini zdarma, i s poštovným. Stačí otevřít tento odkaz, nahrát fotku a vybrat styl, Mini už je zdarma v košíku: ${link(x.code)} (kód ${x.code}, platí do ${dateShort(Date.parse(x.ends_at))}).`);
const KIND = { video: 'Za video', omluva: 'Omluva' };
const STATUS = { active: ['ok', 'Platný'], pending: ['warn', 'Ověřit v Shopify'], failed: ['bad', 'Nevznikl'] };

const plati = x => x.status === 'active' && !(Date.parse(x.ends_at) < Date.now());
const klic = s => String(s || '').toLowerCase().replace(/[#\s]+/g, '');

async function copy(text, label) {
  try { await navigator.clipboard.writeText(text); toast(label + ' zkopírován', { ms: 2200 }); }
  catch { window.prompt('Zkopírujte:', text); }
}

function result(x) {
  return `<div class="mini-out" data-el="mini-vysledek">
    <div class="mini-code tnum">${esc(x.code)}</div>
    <p class="muted small">${esc(KIND[x.kind])}${x.note ? ' · ' + esc(x.note) : ''} · platí do ${esc(dateShort(Date.parse(x.ends_at)))}, jen jednou</p>
    <div class="mini-btns">
      <button type="button" class="btn btn-primary" data-act="mini-copy" data-arg="msg">${icon('chat', 18)}Kopírovat zprávu</button>
      <button type="button" class="btn" data-act="mini-copy" data-arg="link">${icon('link', 18)}Odkaz</button>
      <button type="button" class="btn" data-act="mini-copy" data-arg="code">Kód</button>
    </div>
    <details class="mini-preview"><summary>Text zprávy</summary><p class="small">${esc(msg(x))}</p></details>
  </div>`;
}

function row(x) {
  const ok = plati(x), [tone, lab] = x.status === 'active' && !ok ? ['neutral', 'Vypršel'] : STATUS[x.status] || ['neutral', x.status], id = esc(x.code);
  return `<li class="mini-row">
    <span class="mini-row-code tnum"><b>${esc(x.code)}</b><span class="muted small">${esc(KIND[x.kind] || x.kind)}${x.note ? ' · ' + esc(x.note) : ''}</span></span>
    <span class="badge ${tone}" title="${esc(x.error || '')}">${esc(lab)}</span>
    <span class="muted small mini-kdy">${esc(ago(Date.parse(x.created_at)))}${ok ? `, platí do ${esc(dateShort(Date.parse(x.ends_at)))}` : ''}</span>
    ${ok ? `<span class="mini-row-btns"><button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="mini-copy-row" data-arg="${id}" data-co="msg" data-k="mini-m-${id}" aria-label="Kopírovat zprávu s kódem ${id}" title="Kopírovat zprávu">${icon('chat', 16)}</button><button type="button" class="btn btn-icon btn-sm btn-quiet" data-act="mini-copy-row" data-arg="${id}" data-k="mini-l-${id}" aria-label="Kopírovat odkaz ${id}" title="Kopírovat odkaz">${icon('link', 16)}</button></span>` : '<span></span>'}
  </li>`;
}

function render() {
  const f = st(), r = use('mini-codes', () => data.miniCodes());
  const list = r.data || [];
  const today = list.filter(x => x.status === 'active' && Date.now() - Date.parse(x.created_at) < 864e5).length;
  return `<div class="page mk">
    <header class="page-head"><div class="titles"><h1>Mini zdarma</h1>
      <p class="lede">Jednorázový kód na portrét Mini zdarma (sleva 1${'\u00a0'}290 Kč, jedno použití). ${today ? `<b>${today}</b> dnes.` : ''}</p></div></header>
    <section class="card" data-el="mini-novy">
      <form class="mini-form" data-submit="mini-create">
        <div class="seg" role="group" aria-label="Důvod">${Object.entries(KIND).map(([k, l]) => `<button type="button" aria-pressed="${f.kind === k}" data-act="mini-kind" data-arg="${k}">${l}</button>`).join('')}</div>
        <input class="input" name="note" data-input="mini-note" data-k="mini-note" value="${esc(f.note)}" placeholder="Poznámka, např. číslo objednávky 1045" aria-label="Poznámka" autocomplete="off" maxlength="120" ${f.busy ? 'disabled' : ''}>
        <button class="btn btn-primary" ${f.busy ? 'disabled' : ''}>${icon('plus', 18)}${f.busy ? 'Vytvářím…' : 'Vytvořit kód'}</button>
      </form>
      ${f.last ? result(f.last) : ''}
      ${f.nejasne ? `<p class="mini-nejasne" role="alert">${icon('alert', 18)}<span><b>Nevíme, jestli kód vznikl.</b> Spojení vypadlo. Než to zkusíte znovu, podívejte se do seznamu níž: když tam nový kód je, použijte ten.</span></p>` : ''}
    </section>
    <section class="card" data-el="mini-seznam">
      <p class="section-title">Poslední kódy</p>
      ${r.status === 'error' ? `<p class="muted">${esc(r.error?.message || 'Nepodařilo se načíst.')}</p><p><button type="button" class="btn" data-act="mini-znovu">${icon('refresh', 18)}Načíst znovu</button></p>` : !r.data ? '<div class="skeleton sk-block"></div>'
        : list.length ? `<ul class="mini-list">${list.map(row).join('')}</ul>` : '<p class="muted">Zatím žádný kód z adminu.</p>'}
      <p class="muted small">Kódy vytvořené dřív skriptem nebo ve Zprávách tu nejsou, najdete je v Shopify ve Slevách.</p>
    </section></div>`;
}

export default {
  title: () => 'Mini zdarma',
  render,
  input: { 'mini-note': el => { st().note = el.value; } },
  act: {
    'mini-kind': el => { st().kind = el.dataset.arg; set({}); },
    'mini-copy': el => { const x = st().last; if (!x) return; const a = el.dataset.arg; copy(a === 'msg' ? msg(x) : a === 'link' ? link(x.code) : x.code, a === 'msg' ? 'Text' : a === 'link' ? 'Odkaz' : 'Kód'); },
    'mini-copy-row': el => { if (st().nejasne) { st().nejasne = false; set({}); } const x = (peek('mini-codes') || []).find(c => c.code === el.dataset.arg); return el.dataset.co === 'msg' && x ? copy(msg(x), 'Text') : copy(link(el.dataset.arg), 'Odkaz'); },
    'mini-znovu': () => reload('mini-codes'),
    'mini-create': async form => {
      const f = st(); if (f.busy) return;
      f.note = form.note.value.trim(); f.busy = true; f.nejasne = false; set({});
      // Kód je sleva 1 290 Kč: na stejnou poznámku (číslo objednávky) se před druhým zeptáme.
      const uz = f.note && (peek('mini-codes') || []).find(x => plati(x) && klic(x.note) === klic(f.note));
      if (uz && !await confirm({ title: 'Kód už existuje', body: `Pro „${esc(f.note)}“ už platí kód ${esc(uz.code)} (${esc(ago(Date.parse(uz.created_at)))}). Vytvořit další?`, ok: 'Vytvořit další' })) { f.busy = false; return set({}); }
      try { f.last = await data.miniCreate(f.kind, f.note); f.note = ''; toast('Kód ' + f.last.code + ' je hotový'); }
      catch (e) { f.last = null; f.nejasne = e?.code === 'UNSURE'; toast(f.nejasne ? 'Spojení vypadlo, kód možná vznikl. Podívejte se do seznamu.' : e?.message || 'Kód se nepodařilo vytvořit.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
      f.busy = false; set({}); reload('mini-codes');
    },
  },
};
