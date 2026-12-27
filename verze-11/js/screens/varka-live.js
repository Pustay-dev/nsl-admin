// Kontrola várky on real data: the queue of portraits waiting for QC (production_status awaiting_qc), one at a time,
// print file large, customer preview small. Approve = admin_order_qc 'approve' (when every portrait of the order is approved,
// the database queues the ZIP for KvikTisk exactly once). Return = 'reject' with a reason: the item is blocked for a fix.
// Every decision is final and goes straight to the database: there is no undo, so there is no batch to "send" either.
import { ui, set, toast, confirm } from '../ui.js';
import { esc, count, NB, pcode } from '../format.js';
import { icon } from '../icons.js';
import { artDone, artSearch, portrait } from '../art.js';
import { data, mode } from '../data/index.js';
import { WRITES, OLD_ADMIN_URL } from '../config.js';
import { tShort, age, MATERIAL } from '../live.js';
import { reload } from '../remote.js';
import * as dnes from '../varka-dnes.js';
import { lightbox } from './objednavky.js';

const REASONS = ['Obličej neodpovídá fotce', 'Chyba v rukou, očích nebo prstech', 'Neodpovídá zvolenému stylu', 'Nízká kvalita pro tisk', 'Nesplňuje přání zákazníka'];
const S = (ui.f.vl ||= { list: null, status: 'idle', error: null, idx: 0, busy: false, returning: false, reason: '', text: '', urls: {}, th: {}, q: '', done: [] });
S.th ||= {}; S.q ??= '';
const PLACE = { kind: 'person', skin: '#F2D3BD', hair: '#5B4636', hairStyle: 'short', cloth: '#B9A6F2' };

async function load(force) {
  S.status = S.list ? 'refresh' : 'loading'; set({});
  try {
    const all = await data.items(force);
    const q = all.filter(i => i.production === 'awaiting_qc' && i.payment === 'paid' && i.test === false)
      .sort((a, b) => new Date(a.at) - new Date(b.at)); // oldest first: they are closest to the Christmas cutoff
    const was = S.list?.[S.idx], at = was ? q.findIndex(i => i.id === was.id) : 0;
    S.list = q; S.idx = at >= 0 ? at : Math.max(0, Math.min(S.idx, q.length - 1)); // otevřený portrét někdo vyřídil: zůstat na stejném místě fronty, neskákat na začátek
    if (at < 0) { S.returning = false; S.reason = ''; S.text = ''; } // důvod vrácení patřil portrétu, který zmizel, ne tomu dalšímu
    if (at < 0) toast(`${was.order_name || 'Portrét'}: mezitím ho někdo vyřídil, tohle je další.`, { tone: 'warn', ico: 'alert', ms: 5000 });
    S.status = 'ok'; S.error = null;
  } catch (e) { S.status = 'error'; S.error = e.message; }
  S.at = Date.now(); set({});
}
// Keep the manual queue fresh: on return to the screen and while it is open (new QC items, teammates' decisions).
const settled = () => S.status === 'ok' || (S.status === 'error' && S.list); // a failed refresh keeps the cached queue and retries
const stale = () => settled() && !S.busy && !S.returning && Date.now() - (S.at || 0) > 60e3;
addEventListener('nk:items-fresh', () => { if (/^#\/varka/.test(location.hash) && settled() && !S.busy && !S.returning) load(false); });
if (!window.__vlPoll) window.__vlPoll = setInterval(() => { if (/^#\/varka/.test(location.hash) && !document.hidden && stale()) load(false); }, 15e3);
// Cache keyed by item AND revision: a print file replaced by someone else must never show the old preview.
const ukey = i => i.id + ':' + i.revision;
function urls(i) {
  if (!i) return {};
  const k = ukey(i);
  // Signed URLs live 1 h: re-sign after 50 min so a long review session never shows (or approves) a dead link.
  // A failed signing (print or thumbnail missing) is retried after 30 s, not kept like a good signature.
  const u0 = S.urls[k], ttl = u0?.failed ? 30e3 : 50 * 60e3;
  if (u0 && !(u0.at && Date.now() - u0.at > ttl)) return u0;
  S.urls[k] = { loading: true };
  Promise.all([i.has_file ? data.printUrl(i.id).catch(() => null) : null, i.thumb ? data.signed(i.thumb).catch(() => null) : null])
    .then(([print, thumb]) => { const failed = (i.has_file && !print) || (i.thumb && !thumb);
      S.urls[k] = { print, thumb, at: Date.now(), failed }; set({});
      if (failed) setTimeout(() => { if (S.urls[k]?.failed) set({}); }, 31e3); }); // re-render so urls() signs again
  return S.urls[k];
}
const checks = i => [[!!i.has_file, 'Tiskový soubor je uložený'], [i.payment === 'paid', 'Zaplaceno'], [!i.hold, 'Bez pozastavení'], [i.test === false, 'Ostrá objednávka']];
const ready = i => checks(i).every(c => c[0]);
// Schválit jde jen portrét, jehož tiskový soubor je opravdu vykreslený, a ne dřív než 0,6 s po výměně obrazu (druhý klik dvojkliku).
S.ok ||= {};
document.addEventListener('load', e => { const k = e.target?.dataset?.vlPrint; if (k && !S.ok[k]) { S.ok[k] = true; scheduleSet(); } }, true);
const vidim = r => Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) >= Math.min(r.height, innerHeight) * 0.6;
addEventListener('scroll', () => { if (S.manual) dnes.sleduj(divam); }, { passive: true, capture: true });
function divam() { const im = document.querySelector('.rv-print img'); if (im?.complete && S.ok[im.dataset.vlPrint] && !ui.modal) dnes.videt('vl' + im.dataset.vlPrint, im, 56, innerHeight); }
// Obraz, který se stahuje přes 25 s, se přepne na chybu se „Zkusit znovu“; jinak by tlačítko navždy psalo „Načítám portrét…“.
function pomale(k) { const u = k ? S.urls[k] : null; if (u === S.slowU) return; S.slowU = u; clearTimeout(S.slowT);
  if (u && !u.failed && !S.ok[k] && (u.loading || u.print)) S.slowT = setTimeout(() => { if (S.urls[k] === u && !S.ok[k]) { S.urls[k] = { print: null, thumb: u.thumb, at: Date.now(), failed: true }; set({}); } }, 25e3); }
const armed = k => S.vis === k && Date.now() - S.visAt > 600;
const siblings = i => S.list.filter(x => x.shopify_order_id === i.shopify_order_id);

// All customer previews of the queue at once (small thumbnail.jpg, signed in batches of 100), like the old admin.
function thumbs() {
  const src = (S.thSrc ||= {}); // which thumbnail path each cached URL belongs to
  for (const i of S.list) {
    if (i.id in S.th && src[i.id] !== i.thumb) { delete S.th[i.id]; delete src[i.id]; } // source changed (repair, new revision)
    if (!i.thumb || i.id in S.th) continue;
    const p = i.thumb; S.th[i.id] = null; src[i.id] = p;
    const fail = (S.thFail ||= {}), id = i.id;
    // A failed signing is evicted after 30 s (at most 3 tries per path), so the tile recovers without "Obnovit".
    const retry = () => { const n = fail[id]?.p === p ? fail[id].n + 1 : 1; fail[id] = { p, n }; if (n < 3) setTimeout(() => { if (src[id] === p && !S.th[id]) { delete S.th[id]; delete src[id]; scheduleSet(); } }, 30e3); };
    data.signed(p).then(u => { if (src[id] !== p) return; S.th[id] = u; if (!u) retry(); scheduleSet(); }).catch(() => { if (src[id] === p) retry(); }); // drop superseded responses
  }
}
let setT = null;
const scheduleSet = () => { clearTimeout(setT); setT = setTimeout(() => set({}), 60); };
// An expired signature (page open for hours) shows as a broken image: drop it and sign again, once per load.
if (!window.__vlImgRetry) {
  window.__vlImgRetry = true;
  document.addEventListener('error', e => {
    const img = e.target; if (!(img instanceof HTMLImageElement) || img.dataset.retried) return;
    if (img.dataset.vlPrint) { // expired print link: sign once more (per item+revision), then show an error with a retry button
      img.dataset.retried = '1'; const k = img.dataset.vlPrint, cur = S.urls[k]; if (!cur?.print) return;
      S.retry ||= {};
      if (S.retry[k]) { S.urls[k] = { print: null, thumb: cur.thumb, at: Date.now(), failed: true }; set({}); return; }
      S.retry[k] = true; S.urls[k] = { loading: true };
      data.printUrl(k.split(':')[0], true).catch(() => null).then(print => { S.urls[k] = { print, thumb: cur.thumb, at: Date.now() }; set({}); });
      set({}); return;
    }
    if (!img.dataset.vlId) return;
    const it = S.list?.find(x => x.id === img.dataset.vlId); if (!it?.thumb) return;
    img.dataset.retried = '1'; S.thRetry ||= {}; const tk = it.id + ':' + it.thumb;
    if (S.thRetry[tk]) { S.th[it.id] = ''; set({}); return; } // second failure: placeholder until Obnovit, no request/render loop
    S.thRetry[tk] = true; data.forget?.(it.thumb); delete S.th[it.id]; thumbs();
  }, true);
}

// Search: comma or space separated tokens. Numbers match the order number (exactly or by its ending: 9, 83, 299),
// anything else matches the e-mail or the customer's name.
const digits = v => String(v ?? '').replace(/[^0-9]/g, '');
function matches(i, tokens) {
  if (!tokens.length) return true;
  const num = digits(i.order_name), mail = String(i.email || '').toLowerCase(), name = String(i.customer_name || '').toLowerCase();
  return tokens.some(t => /^\d{5}$/.test(t) && String(i.code) === t ? true : /^#?\d+$/.test(t) ? num.endsWith(digits(t)) : mail.includes(t) || name.includes(t));
}
const tokensOf = q => String(q || '').toLowerCase().split(/[,;\s]+/).map(t => t.trim()).filter(Boolean);
const sizeLabel = i => `${MATERIAL[i.material] || i.material || ''} ${String(i.size || '').replace('x', NB + '×' + NB)}${i.size ? NB + 'cm' : ''}${i.qty > 1 ? ' · ' + i.qty + NB + 'ks' : ''}`.trim();

function groups() {
  const tokens = tokensOf(S.q), by = new Map();
  S.list.forEach((i, n) => { if (!matches(i, tokens)) return; const k = String(i.shopify_order_id); if (!by.has(k)) by.set(k, []); by.get(k).push([i, n]); });
  const list = [...by.values()];
  const search = `<label class="search rv-search"><span class="sr">Hledat ve frontě</span>${icon('search', 18)}<input class="input" data-search data-input="vl-q" data-k="vl-q" value="${esc(S.q)}" placeholder="Číslo, kód nebo e-mail" autocomplete="off"><kbd>/</kbd></label>`;
  const shown = list.reduce((a, g) => a + g.length, 0);
  return `<section class="card rv-queue" data-el="fronta-objednavek">
    <div class="row">${search}<span class="muted small">${tokens.length ? `Nalezeno ${count(list.length, 'objednávka', 'objednávky', 'objednávek')}, ${count(shown, 'portrét', 'portréty', 'portrétů')}` : `${count(list.length, 'objednávka', 'objednávky', 'objednávek')}, ${count(S.list.length, 'portrét', 'portréty', 'portrétů')}`}</span></div>
    ${list.length ? `<div class="rv-groups">${list.map(g => { const i0 = g[0][0];
      return `<section class="rv-group" aria-label="${esc(i0.order_name || '')}"><h3><span class="rv-num">${esc(i0.order_name || '#' + i0.shopify_order_id)}</span><span class="muted small">${esc(i0.customer_name || '')}</span></h3>
        <ol class="rv-tiles">${g.map(([i, n]) => { const u = S.th[i.id];
          return `<li><button type="button" class="rv-tile ${n === S.idx ? 'is-current' : ''}" data-act="vl-go" data-arg="${n}" aria-label="${esc((i.order_name || '') + ' ' + sizeLabel(i))}" ${n === S.idx ? 'aria-current="true"' : ''} data-k="vlt-${n}">
            <span class="rv-tile-img">${u ? `<img src="${esc(u)}" alt="" loading="lazy" data-vl-id="${esc(i.id)}">` : portrait(PLACE, 'pastel')}${i.hold ? '<span class="badge warn rv-flag">Pozastaveno</span>' : i.edit_note ? '<span class="badge lilac rv-flag">Úprava</span>' : ''}</span>
            <span class="rv-size">${esc(sizeLabel(i))}</span>${i.code ? `<span class="rv-code">${i.code}</span>` : ''}</button></li>`; }).join('')}</ol></section>`; }).join('')}</div>`
      : `<p class="muted">Nic neodpovídá hledání.</p>`}
  </section>`;
}

function itemView(i) {
  const u = urls(i), sib = siblings(i), v = S, ok = ready(i), n = Date.now();
  const next = S.list[S.idx + 1]; if (next) urls(next); // preload the next print file
  const returnPanel = v.returning ? `<form class="rv-return" data-submit="vl-reject" data-el="duvod-vraceni">
      <p class="label" id="vl-reasons">Proč portrét vracíte?</p>
      <div class="chips" role="radiogroup" aria-labelledby="vl-reasons">${REASONS.map((x, k) => `<button type="button" class="chip" role="radio" aria-checked="${v.reason === x}" aria-pressed="${v.reason === x}" data-act="vl-reason" data-arg="${k}" data-k="vlr-${k}">${esc(x)}</button>`).join('')}</div>
      <textarea class="textarea" data-input="vl-text" data-k="vl-text" rows="2" maxlength="1800" placeholder="Co přesně opravit (nepovinné)">${esc(v.text)}</textarea>
      <p class="muted tiny">Portrét počká na opravu. Zákazníkovi nic neodejde.</p>
      <div class="row"><button type="button" class="btn btn-quiet" data-act="vl-cancel">Zrušit</button><span class="grow"></span>
        <button class="btn btn-primary" ${v.reason && !v.busy ? '' : 'disabled'} data-k="vl-reject-ok">${icon('return', 18)}Vrátit k úpravě</button></div>
    </form>` : '';
  return `<div class="rv-grid">
    <section class="card rv-stage" data-el="tiskovy-soubor" aria-label="Tiskový soubor">
      ${S.hint === ukey(i) ? '<p class="small vl-hint" role="status">Prohlédněte si portrét a klepněte na schválení znovu.</p>' : ''}
      <figure class="rv-portrait rv-print">${u.print ? `<button type="button" class="rv-zoom" data-act="vl-zoom" title="Otevřít na celou obrazovku"><img src="${esc(u.print)}" alt="Tiskový soubor ${esc(i.order_name || '')}" data-vl-print="${esc(ukey(i))}" draggable="false"></button>` : u.loading ? '<div class="skeleton sk-block"></div>' : `<div class="rv-noimg">${icon('alert', 22)}<span>${i.has_file ? 'Tiskový soubor se nepodařilo načíst.' : 'Tiskový soubor zatím není.'}</span>${u.failed ? '<button type="button" class="btn btn-sm" data-act="vl-reload">Zkusit znovu</button>' : ''}</div>`}
        <figcaption><span class="badge lilac">${esc(i.style || 'styl neuveden')}</span></figcaption></figure>
      ${(S.th[i.id] || u.thumb) ? `<figure class="rv-photo"><img src="${esc(S.th[i.id] || u.thumb)}" alt="Náhled, který viděl zákazník"><figcaption>Náhled zákazníka</figcaption></figure>` : ''}
    </section>
    <aside class="card rv-side" data-el="detail-portretu">
      <div class="rv-head"><span class="muted small">${S.idx + 1} z${NB}${S.list.length} · čeká ${age(i.at, n)}</span><h2>${esc(i.order_name || '#' + i.shopify_order_id)}</h2>
        <p class="ink2 small">${esc(i.customer_name || '')}${i.customer_name ? ' · ' : ''}${esc(MATERIAL[i.material] || i.material || '')} ${esc(String(i.size || '').replace('x', ' × '))}${i.size ? NB + 'cm' : ''}${i.qty > 1 ? ' · ' + i.qty + ' ks' : ''}${i.code ? ' ' + pcode(i.code) : ''}</p>
        ${sib.length > 1 ? `<p class="muted tiny">Objednávka má ${count(sib.length, 'portrét', 'portréty', 'portrétů')} ke kontrole. ZIP pro KvikTisk odejde, až budou schválené všechny.</p>` : ''}</div>
      ${i.edit_note ? `<div class="note" data-el="uprava-zakaznika">${icon('chat', 18)}<p><b>Úprava od zákazníka:</b> ${esc(i.edit_note)}</p></div>` : ''}
      ${i.review_only ? `<div class="note warn">${icon('alert', 18)}<p><b>Opětovná kontrola.</b> Objednávka už byla předána, potvrzením se jen uzavře kontrola.</p></div>` : ''}
      <ul class="rv-auto">${checks(i).map(([y, l]) => `<li class="${y ? 'ok' : 'bad'}">${icon(y ? 'check' : 'x', 16)}${esc(l)}</li>`).join('')}</ul>
      ${returnPanel}
      ${!v.returning ? (WRITES ? `<div class="rv-actions">
        <button type="button" class="btn btn-lg btn-primary" data-act="vl-approve" data-k="vl-ok" data-el="schvalit" ${ok && u.print && S.ok[ukey(i)] && !v.busy ? '' : 'disabled'} ${v.busy ? 'aria-busy="true"' : ''} data-arg="${esc(ukey(i))}">${icon('check', 18)}${v.busy ? 'Ukládám…' : ok && u.print && !S.ok[ukey(i)] ? 'Načítám portrét…' : i.review_only ? 'Potvrdit' : 'Schválit do tisku'}<kbd>A</kbd></button>
        <button type="button" class="btn btn-lg" data-act="vl-back" data-k="vl-back" data-el="vratit" ${v.busy || i.review_only ? 'disabled' : ''}>${icon('return', 18)}Vrátit k úpravě<kbd>R</kbd></button></div>`
        : `<div class="note">${icon('eye', 18)}<p>${mode === 'artifact' ? 'Tady jen čtení. Schvalovat jde po přihlášení v Ateliéru na admin.pustay.cz/atelier/.' : 'Ukázkový režim: rozhodnutí se nikam nezapíše.'}</p></div>`) : ''}
      <div class="rv-nav"><button type="button" class="btn btn-quiet btn-sm" data-act="vl-go" data-arg="${S.idx - 1}" ${S.idx === 0 ? 'disabled' : ''}>${icon('arrowL', 16)}Předchozí</button>
        <span class="muted tiny">Zaplaceno ${tShort(i.at)}</span>
        <button type="button" class="btn btn-quiet btn-sm" data-act="vl-go" data-arg="${S.idx + 1}" ${S.idx >= S.list.length - 1 ? 'disabled' : ''}>Další${icon('arrowR', 16)}</button></div>
    </aside>
  </div>`;
}


// `i` is the portrait the operator saw (captured before any confirmation); never resolve it from the mutable selection afterwards.
async function decide(action, note, i) {
  if (!i || S.busy) return;
  if (!S.list.some(x => x.id === i.id && x.revision === i.revision)) { toast(`${i.order_name || 'Portrét'}: mezitím ho někdo vyřídil nebo se změnil. Nic se neuložilo.`, { tone: 'warn', ico: 'alert', ms: 6000 }); return; }
  S.busy = true; set({});
  try {
    await data.qcDecide(i.id, i.revision, action, note);
    S.done.push({ id: i.id, name: i.order_name, action, at: Date.now() });
    // Remove the decided item by id: the operator may have moved to another portrait while the request was pending.
    const at = S.list.findIndex(x => x.id === i.id);
    if (at >= 0) { S.list.splice(at, 1); if (at < S.idx) S.idx--; }
    if (S.idx >= S.list.length) S.idx = Math.max(0, S.list.length - 1);
    S.returning = false; S.reason = ''; S.text = '';
    const last = !S.list.some(x => x.shopify_order_id === i.shopify_order_id);
    toast(action === 'approve' ? (last && !i.review_only ? `${i.order_name || 'Objednávka'}: schváleno, ZIP pro KvikTisk se zařadil` : `${i.order_name || 'Portrét'}: schváleno`) : `${i.order_name || 'Portrét'}: vráceno k úpravě`, { ico: action === 'approve' ? 'check' : 'return', ms: 3200 });
    reload('overview'); reload('orders');
  } catch (e) {
    toast(e.message || 'Rozhodnutí se nepodařilo uložit.', { tone: 'warn', ico: 'alert', ms: 7000 });
    if (/STALE|změnil|není ve stavu/.test(e.message || '')) load(true);
  } finally { S.busy = false; set({}); }
}

const keysMine = () => !dnes.available() || S.manual; // klávesy patří té části, která je právě otevřená

export default {
  title: () => 'Kontrola portrétů',
  render() {
    if (S.status === 'idle' || stale()) queueMicrotask(() => load(false));
    const avail = dnes.available(), top = avail && !S.manual ? dnes.render() : '', keysOn = !avail || S.manual, sum = top && dnes.summary();
    const done = S.done.length, okN = S.done.filter(d => d.action === 'approve').length;
    const head = `<header class="page-head"><div class="titles"><a class="eyebrow back" href="#/dnes">${icon('arrowL', 16)}Dnes</a><h1>Kontrola portrétů</h1>
        <p class="lede">${top ? sum || 'Načítám…' : S.list ? (S.list.length ? `<b>${count(S.list.length, 'portrét čeká', 'portréty čekají', 'portrétů čeká')}</b>, nejstarší nahoře. ${WRITES && keysOn ? '<span class="keys-hint">Schvalujte klávesou <kbd>A</kbd>, vracejte <kbd>R</kbd>. </span>Tady se rozhodnutí ukládá hned a nejde vzít zpět.' : ''}` : 'Fronta je prázdná.') : 'Načítám frontu…'}
        ${done ? `<span class="muted"> Tahle relace: ${okN} schváleno, ${done - okN} vráceno.</span>` : ''}</p></div>
      <div class="actions"><button type="button" class="btn" data-act="vl-reload" ${S.status === 'loading' || S.status === 'refresh' ? 'disabled' : ''}>${icon('refresh', 18)}Obnovit</button></div></header>`;
    let body;
    if (top && !S.list?.length) body = ''; // várka má vlastní stav načítání, chyby i prázdna
    else if (S.status === 'error' && !S.list) body = `<section class="card"><div class="empty">${artSearch()}<h3>Frontu se nepodařilo načíst</h3><p>${esc(S.error || '')}</p><button type="button" class="btn" data-act="vl-reload">Zkusit znovu</button></div></section>`;
    else if (!S.list) body = '<section class="card"><div class="skeleton sk-block"></div></section>';
    else if (!S.list.length) body = `<section class="card rv-done" data-el="fronta-prazdna">${artDone()}<h2>Všechno zkontrolováno</h2><p class="ink2">${okN ? `Schválili jste ${count(okN, 'portrét', 'portréty', 'portrétů')}. ZIPy pro KvikTisk odcházejí automaticky do pár minut.` : 'Nové portréty se tu objeví po přípravě tiskového souboru.'}</p>
        <div class="row center"><a class="btn btn-lg btn-primary" href="#/dnes">Zpět na Dnes</a><a class="btn btn-lg" href="#/objednavky/s/submitted">Zobrazit v${NB}tiskárně</a></div></section>`;
    else if (top && !S.manual) body = `<section class="card row vl-manual" data-el="kontrola-jednotlive"><div class="grow"><h2>Všechny portréty po jednom</h2><p class="muted small">Celý seznam (${S.list.length}) s hledáním. Jsou v něm i portréty, které odejdou samy.</p></div><button type="button" class="btn" data-act="vl-manual" data-el="otevrit-kontrolu">${icon('eye', 18)}Otevřít</button></section>`;
    else { thumbs(); body = (avail ? `<div class="row vl-manual-head"><h2 class="grow">Všechny portréty po jednom</h2><button type="button" class="btn" data-act="vl-manual" data-k="vl-manual">${icon('arrowL', 16)}Zpět na schvalování</button></div>` : '') + groups() + itemView(S.list[S.idx]); }
    return `<div class="page varka">${head}${top}${S.error && S.list ? `<div class="note warn">${icon('alert', 18)}<p>${esc(S.error)}</p></div>` : ''}${body}</div>`;
  },
  act: {
    ...dnes.act,
    'vl-zoom': () => { const i = S.list[S.idx], u = i && S.urls[ukey(i)]?.print; if (u) lightbox(u, `${i.order_name || ''} · ${i.code || ''}`, `Tiskový soubor · ${String(i.size || '').replace('x', ' × ')} cm`); },
    'vl-manual': () => { S.manual = !S.manual; set({}); scrollTo(0, 0); },
    'vl-reload': () => { if (dnes.available() && !S.manual) dnes.act['vd-reload'](); S.ok = {}; S.urls = {}; S.th = {}; S.retry = {}; S.thRetry = {}; load(true); },
    'vl-go': el => { const n = Number(el.dataset.arg); if (n < 0 || n >= S.list.length) return; S.idx = n; S.returning = false; S.reason = ''; S.text = ''; set({}); if (el.classList?.contains('rv-tile')) setTimeout(() => document.querySelector('.rv-stage')?.scrollIntoView({ block: 'start' }), 0); },
    'vl-approve': el => { const i = S.list[S.idx], k = i && ukey(i); if (!i || S.busy || !ready(i) || !S.urls[k]?.print || !S.ok[k] || !armed(k) || (el?.dataset?.arg && el.dataset.arg !== k)) return;
      const im = document.querySelector('.rv-print img'), r = im?.getBoundingClientRect(); if (!r) return;
      if (!dnes.videl('vl' + k, vidim(r))) { S.hint = k; S.visAt = Date.now(); set({}); // obraz ještě nebyl vidět: ukázat ho, další klepnutí už platí (na telefonu se tlačítko a obraz naráz nevejdou)
        setTimeout(() => { document.querySelector('.rv-stage')?.scrollIntoView({ block: 'start' }); setTimeout(() => { const y = document.querySelector('.rv-print img'); if (y?.dataset.vlPrint === k) dnes.videl('vl' + k, vidim(y.getBoundingClientRect())); }, 400); }, 30); return; }
      decide('approve', '', i); },
    'vl-back': () => { if (dnes.marked(S.list[S.idx]?.shopify_order_id)) { toast('Objednávka je schválená do tisku. Nejdřív vezměte schválení zpět, jinak by odešla bez tohohle portrétu.', { tone: 'warn', ico: 'alert', ms: 7000 }); return; } S.returning = true; set({}); setTimeout(() => document.querySelector('[data-k="vlr-0"]')?.focus(), 0); },
    'vl-cancel': () => { S.returning = false; S.reason = ''; S.text = ''; set({}); },
    'vl-reason': el => { S.reason = REASONS[Number(el.dataset.arg)]; set({}); },
    'vl-reject': async () => {
      if (!S.reason) return; const i = S.list[S.idx];
      decide('reject', S.reason + (S.text.trim() ? ' – ' + S.text.trim() : ''), i);
    },
  },
  input: {
    ...dnes.input,
    'vl-text': el => { S.text = el.value; },
    'vl-q': el => { S.q = el.value; const t = tokensOf(S.q), cur = S.list?.[S.idx];
      if (t.length && cur && !matches(cur, t)) { const n = S.list.findIndex(i => matches(i, t)); if (n >= 0) S.idx = n; }
      set({}); },
  },
  after() { dnes.after(); const i = keysMine() && S.list?.[S.idx], k = i ? ukey(i) : null; if (S.vis !== k) { S.vis = k; S.visAt = Date.now(); } pomale(k); if (i) dnes.sleduj(divam); },
  keys(e) {
    if (!keysMine()) return dnes.keys(e);
    if (!S.list?.length || !WRITES) return;
    if (e.repeat && /^[ar]$/i.test(e.key)) return;
    const k = e.key.toLowerCase();
    if (k === 'arrowright') { e.preventDefault(); this.act['vl-go']({ dataset: { arg: S.idx + 1 } }); }
    else if (k === 'arrowleft') { e.preventDefault(); this.act['vl-go']({ dataset: { arg: S.idx - 1 } }); }
    else if (!S.returning && !S.busy) { if (k === 'a') { e.preventDefault(); this.act['vl-approve'](); } else if (k === 'r') { e.preventDefault(); this.act['vl-back'](); } }
  },
  escape() { if (!keysMine()) return dnes.escape(); if (S.returning) { this.act['vl-cancel'](); return true; } return false; },
};
void OLD_ADMIN_URL;
