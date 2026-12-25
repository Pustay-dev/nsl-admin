// Zákazníci (live): every gallery session, with or without an order, newest activity first. Same data as the old admin's
// Customers view (admin_sessions / admin_session). The first page refreshes every 20 s while the screen is open, new
// sessions get a "Nová" badge. Row = drawer with the gallery, orders, cart, uploaded photos and contact.
import { ui, set, drawer, toast } from '../ui.js';
import { esc, num, count, ago, NB } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload, peek, typing } from '../remote.js';
import { openOrder, go } from '../router.js';
import { discuss } from '../tuzka.js';
import { lightbox } from './objednavky.js';
import { stavBadge, tShort } from '../live.js';

const FILTERS = [['all', 'Všichni'], ['generated', 'S portréty'], ['carts', 'S košíkem'], ['orders', 'Objednali'], ['contacts', 'S e-mailem'], ['failed', 'S chybou'], ['safety', 'Odmítnuto filtrem']];
const SORTS = [['recent', 'Naposledy aktivní'], ['hot', 'Nejžhavější'], ['value', 'Hodnota'], ['newest', 'Nejnovější']];
const PAGE = 50, POLL = 20_000;
const T = iso => (iso ? Date.parse(iso) : 0);
const S = (ui.f.zl ||= { q: '', filter: 'all', sort: 'recent', rows: null, total: 0, more: false, status: 'idle', error: '', at: 0, seen: null, fresh: new Set(), th: {}, gen: 0 });
let qT = 0, flushT = 0;
// Signed URLs arrive one by one; repaint at most every 120 ms instead of once per picture (no stutter while scrolling).
const soon = () => { if (!flushT) flushT = setTimeout(() => { flushT = 0; set({}); }, 120); };
// A signed picture is dropped straight into its placeholder (no repaint of the list or the open panel, so scrolling
// stays smooth); only when the placeholder is not on screen yet does the next render pick it up.
// A failed signing is not cached for good: it may be tried again after 30 s, at most 3 times (Obnovit starts over).
const fails = {};
const failed = key => { delete S.th[key]; const f = fails[key] ||= { n: 0, at: 0 }; f.n++; f.at = Date.now(); };
const signedAt = {}, signedPath = {}; // signedPath: which file the cached URL is for (a refreshed row may point to a new one); signatures are valid 1 h: older than 50 min = sign again before the picture breaks
const sign = (key, path, bucket) => { if (S.th[key] !== undefined && path && signedPath[key] && signedPath[key] !== path) { delete S.th[key]; delete fails[key]; }
  if (S.th[key] && Date.now() - (signedAt[key] || 0) > 50 * 60e3) { delete S.th[key]; if (path) data.forget?.(path, bucket || undefined); } // drop the signer's cached URL too, or it would hand back the same one
  if (!path || S.th[key] !== undefined || !data.signed) return;
  const f = fails[key]; if (f && (f.n >= 3 || Date.now() - f.at < 30e3)) return;
  S.th[key] = null;
  signedPath[key] = path;
  data.signed(path, bucket).then(u => { if (signedPath[key] !== path) return; if (!u) { failed(key); return; } S.th[key] = u; signedAt[key] = Date.now(); delete fails[key];
    const ph = document.querySelectorAll(`[data-sig="${CSS.escape(key)}"]`);
    if (!ph.length) { soon(); return; }
    ph.forEach(el => { const img = document.createElement('img'); img.src = u; img.alt = ''; img.decoding = 'async'; el.replaceWith(img); });
  }, () => failed(key)); };

async function load(append = false) {
  if (append && S.busy) return; // a filter/sort/search replacement is pending: its first page must win
  const gen = ++S.gen;
  if (!S.rows) S.status = 'loading';
  try {
    const offset = append ? S.rows.length : 0;
    const r = await data.sessions({ q: S.q.trim(), filter: S.filter, sort: S.sort, offset, limit: append ? PAGE : Math.max(PAGE, S.rows && S.keepAll ? S.rows.length : PAGE) });
    if (gen !== S.gen) return;
    const rows = r?.rows || [];
    const sig = a => JSON.stringify(a); // every field the list shows (contact, restriction, cart value…), not just a few
    if (!append && !S.busy && S.rows && sig(rows) === sig(S.rows.slice(0, rows.length)) && rows.length === S.rows.length) { S.at = Date.now(); thumbs(); return; } // nothing new: no repaint (only failed pictures get another try)
    if (append) S.rows = S.rows.concat(rows.filter(x => !S.rows.some(y => y.id === x.id)));
    else {
      if (S.seen && !S.busy) for (const x of rows) if (!S.seen.has(x.id)) S.fresh.add(x.id);
      S.rows = rows;
    }
    S.seen = new Set([...(S.seen || []), ...S.rows.map(x => x.id)]);
    S.more = rows.length >= (append ? PAGE : PAGE); S.total = r?.total || 0; S.status = 'ok'; S.error = ''; S.at = Date.now(); S.busy = false;
    thumbs();
  } catch (e) { if (gen === S.gen) { S.busy = false; S.status = S.rows ? 'ok' : 'error'; S.error = e.message || 'Nepodařilo se načíst.'; S.at = Date.now(); } }
  set({});
}
function thumbs() {
  for (const x of S.rows || []) sign(x.id, x.thumb);
}
// Live refresh: only while Zákazníci is on screen and the tab is visible; a search in progress is left alone.
if (!window.__zlPoll) {
  window.__zlPoll = setInterval(() => {
    if (!/^#\/zakaznici/.test(location.hash) || document.hidden || S.status === 'loading' || S.polling) return; // a slow poll is not superseded by the next tick
    if (Date.now() - S.at >= POLL - 500) { S.keepAll = true; S.polling = true; load(false).finally(() => { S.polling = false; }); }
  }, 5000);
}
if (!window.__zlPre) {
  window.__zlPre = true;
  // Prefetch only on a real pause over a row (not while the list scrolls under the cursor: that would repaint mid-scroll).
  let t = 0, wheelAt = 0;
  addEventListener('wheel', () => { wheelAt = Date.now(); clearTimeout(t); }, { passive: true });
  addEventListener('scroll', () => { wheelAt = Date.now(); clearTimeout(t); }, { passive: true, capture: true });
  const pre = e => { const tr = e.target.closest?.('tr[data-arg^="#/zakaznici/"]'); clearTimeout(t); if (!tr || !data.sessionDetail) return;
    t = setTimeout(() => { if (Date.now() - wheelAt < 400) return; const id = tr.dataset.arg.split('/')[2]; use('sess:' + id, () => data.sessionDetail(id)); }, 250); };
  document.addEventListener('pointerover', pre, { passive: true });
}
// Přechod na dalšího zákazníka bez zavírání karty (25. 12.): pořadí = seznam, adresa se přepisuje, takže Zpět vede rovnou na seznam.
const near = (id, dir) => { const i = (S.rows || []).findIndex(x => x.id === id); return i < 0 ? null : S.rows[i + dir]?.id || ''; }; // null = není v seznamu, '' = kraj
const stepBtn = (to, dir) => `<button type="button" class="btn btn-icon btn-quiet" data-act="zl-step" data-arg="${esc(to)}" data-k="zl-step${dir}" aria-label="${dir < 0 ? 'Předchozí zákazník' : 'Další zákazník'}" ${to ? '' : 'disabled'}>${icon(dir < 0 ? 'arrowL' : 'arrowR')}</button>`;
const steps = (id, close) => (close !== '#/zakaznici' || near(id, 0) === null ? '' : `<div class="zl-steps">${stepBtn(near(id, -1), -1)}${stepBtn(near(id, 1), 1)}</div>`);
const step = (to, k = '') => { if (!to) return; S.stepped = { k }; location.replace('#/zakaznici/' + encodeURIComponent(to)); };
if (!window.__zlKeys) {
  window.__zlKeys = true;
  document.addEventListener('keydown', e => {
    const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!dir || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || ui.modal || typing()) return;
    const b = document.querySelector(`#layer [data-k="zl-step${dir}"]`); if (!b) return; // šipky jsou jen na kartě otevřené ze seznamu
    e.preventDefault(); step(b.dataset.arg);
  });
}
// Fotky jedné skupiny v okně za sebou. Adresa se podepisuje až při přechodu; platí poslední klik a zavřené okno se samo neotevře.
let photoReq = 0;
const loads = u => new Promise(res => { const i = new Image(); i.onload = () => res(true); i.onerror = () => res(false); i.src = u; });
async function photo(list, i) {
  const me = ++photoReq, was = ui.modal, at = location.hash, p = list[i], mine = () => me === photoReq && ui.modal === was && location.hash === at;
  const nav = list.length > 1 ? { i, n: list.length, busy: false, go: dir => { if (list[nav.i + dir]) { nav.i += dir; photo(list, nav.i); } } } : null;
  const old = was && photo.nav; // přechod v otevřeném okně; bez něj první otevření
  if (old) setTimeout(() => { if (mine()) { old.busy = true; set({}); } }, 150); // pomalé načítání je vidět, rychlé neproblikne
  let u = await Promise.resolve(data.signed?.(p.path, p.bucket)).catch(() => null);
  if (!mine()) return;
  if (!u && !old) return toast('Obrázek se nepodařilo otevřít.', { tone: 'warn', ico: 'alert' });
  if (u && old && !await loads(u)) { data.forget?.(p.path, p.bucket); u = ''; }
  if (!mine()) return;
  photo.nav = nav; lightbox(u || '', p.alt, p.note, nav);
}
const openId = () => location.hash.split('?')[0].split('/').pop();
// Czech labels for generation errors; the photo a failed job used = its upload (exact once admin_session returns it,
// otherwise the newest upload before the job, marked as a guess).
const ERR = { SAFETY_REJECTED: 'Odmítnuto filtrem', PROVIDER_TRANSIENT_ERROR: 'Přechodná chyba OpenAI', WORKER_STEP_FAILED: 'Chyba workeru', PROVIDER_OUTCOME_REQUIRES_REVIEW: 'Nejasný výsledek', INVALID_IMAGE_DIMENSIONS: 'Nevhodný rozměr fotky', PROVIDER_CREDITS_EXHAUSTED: 'Došel kredit' };
function photosOf(j, d, refs) {
  if (!refs) return [];
  let up = j.upload, guess = false;
  if (!up) { const u = (d.uploads || []).filter(x => T(x.at) <= T(j.at)).sort((a, b) => T(b.at) - T(a.at))[0]; up = u?.id; guess = !!up; }
  const ph = refs.filter(p => p.upload === up); ph.guess = guess; return ph;
}
const who = x => x.email || x.label || x.ref || String(x.id).slice(0, 8);
const kc = v => (v ? num(Math.round(Number(v))) + NB + 'Kč' : '');
// Košík ukládá cenu v měně zákazníka bez označení měny: SK košík má 79,90 / 119,90 (€), CZ 1 990 / 2 990 (Kč).
// Nic v CZ nestojí 1–399 Kč (Mini zdarma = 0), takže cena pod 400 = eura → přepočet na Kč (Jakub 18. 12.: všude Kč).
// Kurz = kurz Shopify u SK objednávek (49,90 € → 1 222 Kč); jen orientační, zaplacené objednávky mají kurz dne platby.
const EUR_CZK = 24.5;
const isEur = unit => unit > 0 && unit < 400;
const cartMoney = (v, n) => { const x = Number(v) || 0; if (!x) return ''; return n && isEur(x / n) ? `<span title="${esc(String(x.toFixed(2)).replace('.', ','))}${NB}€ (kurz ${String(EUR_CZK).replace('.', ',')})">≈${NB}${kc(x * EUR_CZK)}</span>` : kc(x); };

function row(x) {
  const u = S.th[x.id], isNew = S.fresh.has(x.id);
  return `<tr class="click${isNew ? ' is-new' : ''}" data-act="nav" data-arg="#/zakaznici/${esc(x.id)}" data-el="relace-${esc(String(x.id).slice(0, 8))}">
    <td class="zl-th">${u ? `<img src="${esc(u)}" alt="" decoding="async">` : `<span class="zl-ph" data-sig="${esc(x.id)}">${icon('people', 16)}</span>`}</td>
    <td><div class="zl-who"><b class="trunc">${esc(who(x))}</b>${x.safety ? `<button type="button" class="badge warn zl-badge" data-act="zl-err-open" data-arg="${esc(x.id)}" title="Otevřít chyby a fotky, které filtr odmítl">Odmítnuto ${x.safety}×</button>` : ''}${x.failed > (x.safety || 0) ? `<button type="button" class="badge bad zl-badge" data-act="zl-err-open" data-arg="${esc(x.id)}" title="Otevřít chyby generování">${x.failed - (x.safety || 0)}${NB}chyb</button>` : ''}${isNew ? '<span class="badge lilac">Nová</span>' : ''}${x.restricted ? '<span class="badge bad">Omezená</span>' : ''}</div>
      <span class="muted tiny">${x.email ? esc(x.ref || '') : 'bez e-mailu'}</span></td>
    <td class="r hide-sm">${x.generations || '<span class="muted">–</span>'}</td>
    <td class="r">${x.orders ? `<b>${x.orders}</b>` : '<span class="muted">–</span>'}</td>
    <td class="r hide-sm">${x.cart ? `${x.cart}${NB}ks · ${cartMoney(x.cart_value, x.cart)}` : '<span class="muted">–</span>'}</td>
    <td class="hide-sm muted small">${x.last_at ? ago(T(x.last_at)) : '—'}</td></tr>`;
}

// close = where the panel's backdrop / × leads (Zeď opens the same panel over itself).
export function detail(id, close = '#/zakaznici') {
  const r = use('sess:' + id, () => data.sessionDetail(id));
  if (r.status === 'loading') { const x = (S.rows || []).find(y => y.id === id);
    return drawer({ el: 'detail-relace', label: 'Zákazník', title: `<h2 class="trunc">${esc(x ? who(x) : 'Načítám…')}</h2>`, body: `<div class="mini-stats"><div><span class="mini-v">${x?.generations ?? '…'}</span><span class="muted small">portrétů</span></div><div><span class="mini-v">${x?.orders ?? '…'}</span><span class="muted small">objednávek</span></div></div><p class="section-title">Galerie</p><div class="zl-gal">${'<span class="zl-img"><span class="skeleton"></span></span>'.repeat(Math.min(12, x?.generations || 6))}</div>`, close, tools: steps(id, close) }); }
  if (r.status === 'error') return drawer({ el: 'detail-relace', label: 'Zákazník', title: '<h2>Nepodařilo se načíst</h2>', body: `<p class="muted">${esc(r.error?.message || '')}</p>`, close, tools: steps(id, close) });
  const d = r.data, s = d.session || {}, c = d.contact, imgs = d.images || [], ords = d.orders || [], jobs = d.jobs || [], cart = d.cart?.items || [];
  const ordered = new Set(ords.map(o => o.image_id));
  const name = c?.email || s.admin_label || s.internal_reference || String(id).slice(0, 8);
  for (const i of imgs.slice(0, S.galAll === id ? imgs.length : 24)) sign('i:' + i.id, i.thumb || i.preview);
  const byOrder = new Map(); for (const o of ords) { const k = o.shopify_order_id || 'bez'; if (!byOrder.has(k)) byOrder.set(k, []); byOrder.get(k).push(o); }
  const failed = jobs.filter(j => j.status === 'failed' || j.status === 'needs_review');
  const refs = data.sessionRefs ? use('refs:' + id, () => data.sessionRefs(id)) : null, refAll = S.refsOpen === id;
  if (refs?.data) for (const p of refs.data.slice(0, refAll ? 999 : 12)) sign('r:' + p.path, p.path, 'references');
  const body = `
    <div class="row"><span class="av lg cust">${icon('people', 22)}</span><div class="grow"><p class="ink2">${c?.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>${c.verified ? ' <span class="badge ok">ověřený</span>' : ''}${c.marketing ? ' <span class="badge neutral">souhlas s marketingem</span>' : ''}` : 'Bez e-mailu'}</p>
      <p class="muted small">${esc(s.internal_reference || '')} · první návštěva ${tShort(s.created_at)} · naposledy ${ago(T(s.last_seen_at || s.updated_at))}</p></div></div>
    <div class="mini-stats"><div><span class="mini-v">${imgs.length}</span><span class="muted small">portrétů</span></div><div><span class="mini-v">${byOrder.size}</span><span class="muted small">${byOrder.size === 1 ? 'objednávka' : byOrder.size > 1 && byOrder.size < 5 ? 'objednávky' : 'objednávek'}</span></div><div><span class="mini-v">${(d.uploads || []).length}</span><span class="muted small">nahrání fotek</span></div>${failed.length ? `<div><span class="mini-v bad-t">${failed.length}</span><span class="muted small">chyb generování</span></div>` : ''}</div>
    ${byOrder.size ? `<div><p class="section-title">Objednávky</p><div class="list">${[...byOrder.entries()].map(([k, os]) => `<button type="button" class="list-row" data-act="zl-order" data-arg="${esc(k)}"><span class="grow"><b>${esc(os[0].order_name || (k === 'bez' ? 'Bez objednávky' : '#' + String(k).slice(-6)))}</b><span class="muted tiny block">${count(os.length, 'portrét', 'portréty', 'portrétů')} · ${tShort(os[0].at)}${os.some(o => o.test) ? ' · test' : ''}</span></span>${stavBadge(os[0].production)}</button>`).join('')}</div></div>` : ''}
    <div><p class="section-title">Galerie (${imgs.length})</p>${imgs.length ? `<div class="zl-gal">${imgs.slice(0, S.galAll === id ? imgs.length : 24).map(i => { const u = S.th['i:' + i.id];
      return `<button type="button" class="zl-img" data-act="zl-img" data-arg="${esc(i.id)}" title="${esc((i.style || '') + ' · ' + tShort(i.at))}">${u ? `<img src="${esc(u)}" alt="" decoding="async">` : `<span class="skeleton" data-sig="i:${esc(i.id)}"></span>`}${ordered.has(i.id) ? '<span class="badge ok zl-flag">Objednáno</span>' : i.selected ? '<span class="badge lilac zl-flag">Vybráno</span>' : ''}</button>`; }).join('')}</div>${imgs.length > 24 && S.galAll !== id ? `<button type="button" class="btn btn-sm" data-act="zl-gal-all" data-arg="${esc(id)}">Zobrazit všech ${imgs.length}</button>` : ''}` : '<p class="muted small">Zatím žádný portrét.</p>'}</div>
    <div><p class="section-title">Nahrané fotky</p>${!refs ? '' : refs.status === 'loading' ? '<p class="muted small">Načítám…</p>' : refs.data?.length ? `<div class="zl-gal">${refs.data.slice(0, refAll ? 999 : 12).map(p => { const u = S.th['r:' + p.path]; return `<button type="button" class="zl-img" data-act="zl-ref" data-arg="${esc(p.path)}">${u ? `<img src="${esc(u)}" alt="" decoding="async">` : `<span class="skeleton" data-sig="r:${esc(p.path)}"></span>`}</button>`; }).join('')}</div>${refs.data.length > 12 && !refAll ? `<button type="button" class="btn btn-sm" data-act="zl-refs" data-arg="${esc(id)}">Zobrazit všech ${refs.data.length}</button>` : ''}` : '<p class="muted small">Žádné fotky.</p>'}</div>
    ${failed.length ? `<div id="zl-errors"><p class="section-title">Chyby generování (${failed.length})</p><ul class="checklog sec-list zl-errs">${failed.slice(0, S.errAll === id ? 999 : 10).map(j => { const ph = photosOf(j, d, refs?.data);
      for (const p of ph.slice(0, 3)) sign('r:' + p.path, p.path, 'references');
      return `<li><span class="grow"><span class="badge ${j.error === 'SAFETY_REJECTED' ? 'warn' : 'bad'}">${esc(ERR[j.error] || j.error || j.status)}</span><span class="muted tiny block">${j.style ? esc(j.style) + ' · ' : ''}${tShort(j.at)}${ph.guess ? ' · fotka podle času nahrání' : ''}</span></span>
        ${ph.length ? `<span class="zl-err-ph">${ph.slice(0, 3).map(p => { const u = S.th['r:' + p.path]; return `<button type="button" class="zl-img sm" data-act="zl-ref" data-arg="${esc(p.path)}" title="Otevřít fotku, kterou generování použilo">${u ? `<img src="${esc(u)}" alt="" decoding="async">` : `<span class="skeleton" data-sig="r:${esc(p.path)}"></span>`}</button>`; }).join('')}</span>` : refs?.data ? '<span class="muted tiny">fotka nenalezena</span>' : ''}</li>`; }).join('')}</ul>
      ${failed.length > 10 && S.errAll !== id ? `<button type="button" class="btn btn-sm" data-act="zl-err-all" data-arg="${esc(id)}">Zobrazit všech ${failed.length}</button>` : ''}</div>` : ''}
    ${cart.length ? `<div><p class="section-title">Košík · ${ago(T(d.cart.at))}</p><ul class="checklog sec-list">${cart.map(i => `<li><span class="grow small">${esc(i.title || i.product_title || 'Položka')}${i.variant_title ? ' · ' + esc(i.variant_title) : ''}</span><span class="small tnum">${i.quantity || 1}× ${cartMoney((i.price || 0) / 100, 1)}</span></li>`).join('')}</ul></div>` : ''}`;
  const foot = `<button type="button" class="btn btn-primary" data-act="zl-ask" data-arg="${esc(id)}">${icon('spark', 18)}Zeptat se Tužky</button>${c?.email ? `<button type="button" class="btn" data-act="zl-inbox" data-arg="${esc(c.email)}">${icon('chat', 18)}Zprávy v Inboxu</button>` : ''}`;
  return drawer({ el: 'detail-relace', label: name, title: `<h2 class="trunc">${esc(name)}</h2>`, body, foot, close, tools: steps(id, close) });
}

export default {
  title: () => 'Zákazníci',
  render() {
    if (S.status === 'idle') queueMicrotask(() => load(false));
    const head = `<header class="page-head"><div class="titles"><h1>Zákazníci</h1><p class="lede">${S.total ? `<b>${count(S.total, 'relace', 'relace', 'relací')}</b> celkem<span class="m-hide"> (každý, kdo si otevřel galerii)</span>. ` : ''}<span class="m-hide">Nové přibývají samy každých 20${NB}s.</span></p></div>
      <div class="actions"><button type="button" class="btn" data-act="zl-reload">${icon('refresh', 18)}Obnovit</button></div></header>`;
    const tools = `<div class="toolbar"><label class="search"><span class="sr">Hledat zákazníky</span>${icon('search', 18)}<input class="input" data-search data-input="zl-q" data-k="zl-q" value="${esc(S.q)}" placeholder="E-mail, reference nebo id" autocomplete="off"></label>
      <div class="seg" role="group" aria-label="Řadit podle">${SORTS.map(([k, l]) => `<button type="button" aria-pressed="${S.sort === k}" data-act="zl-sort" data-arg="${k}">${l}</button>`).join('')}</div></div>
      <div class="chips status-chips" role="group" aria-label="Zobrazit">${FILTERS.map(([k, l]) => `<button type="button" class="chip" aria-pressed="${S.filter === k}" data-act="zl-filter" data-arg="${k}">${l}</button>`).join('')}</div>`;
    let list;
    if (S.status === 'loading' && !S.rows) list = '<div class="skeleton sk-block"></div>';
    else if (S.status === 'error' && !S.rows) list = `<p class="muted">${esc(S.error)}</p><button type="button" class="btn" data-act="zl-reload">Zkusit znovu</button>`;
    else if (!S.rows?.length) list = '<p class="muted">Nikdo takový.</p>';
    else list = `<div class="table-wrap"><table class="table zl-table"><thead><tr><th></th><th>Zákazník</th><th class="r hide-sm">Portréty</th><th class="r">Objednávky</th><th class="r hide-sm">Košík</th><th class="hide-sm">Naposledy</th></tr></thead><tbody>${S.rows.map(row).join('')}</tbody></table></div>
      ${S.more ? `<div class="more-row"><button type="button" class="btn" data-act="zl-more" ${S.busy ? 'disabled' : ''}>Načíst dalších ${PAGE}</button></div>` : ''}`;
    return `<div class="page customers">${head}<section class="card${S.busy ? ' zl-busy' : ''}" data-el="seznam-relaci" aria-busy="${S.busy ? 'true' : 'false'}">${tools}${S.error && S.rows ? `<p class="muted small">${esc(S.error)}</p>` : ''}${list}</section></div>`;
  },
  layer: ({ r }) => (r.params[0] ? detail(r.params[0]) : ''),
  // the customer panel also opens over Zeď (#/zed/z/<session>): its buttons work there too
  shared: ['zl-order', 'zl-err-all', 'zl-gal-all', 'zl-refs', 'zl-img', 'zl-ref', 'zl-ask', 'zl-inbox'],
  after() {
    if (S.stepped) { const { k } = S.stepped; S.stepped = null; document.getElementById('layer')?.classList.add('calm'); if (k) document.querySelector(`#layer [data-k="${k}"]`)?.focus({ preventScroll: true }); } // karta se jen vymění, nevyjíždí znovu
    if (!S.jumpErr) return; const el = document.getElementById('zl-errors'); if (el) { S.jumpErr = false; el.scrollIntoView({ block: 'start' }); }
  },
  act: {
    'zl-reload': () => { S.keepAll = false; for (const k of Object.keys(fails)) delete fails[k]; load(false); },
    'zl-more': () => load(true),
    'zl-sort': el => { S.sort = el.dataset.arg; S.busy = true; S.fresh.clear(); S.keepAll = false; set({}); load(false); },
    'zl-filter': el => { S.filter = el.dataset.arg; S.busy = true; S.fresh.clear(); S.keepAll = false; set({}); load(false); },
    'zl-order': el => { if (el.dataset.arg !== 'bez') openOrder(el.dataset.arg); },
    'zl-err-all': el => { S.errAll = el.dataset.arg; set({}); },
    'zl-err-open': el => { S.jumpErr = true; location.hash = '#/zakaznici/' + el.dataset.arg; },
    'zl-gal-all': el => { S.galAll = el.dataset.arg; set({}); },
    'zl-refs': el => { S.refsOpen = el.dataset.arg; set({}); },
    'zl-step': el => step(el.dataset.arg, el.dataset.k),
    'zl-img': el => {
      const list = (peek('sess:' + openId())?.images || []).map(i => ({ id: i.id, path: i.preview || i.thumb, alt: 'Portrét', note: `${i.style || ''} · ${tShort(i.at)}` })), i = list.findIndex(x => x.id === el.dataset.arg);
      if (i >= 0) photo(list, i);
    },
    'zl-ref': el => {
      const one = path => ({ path, bucket: 'references', alt: 'Fotka zákazníka', note: 'Nahraná fotka' }), list = (peek('refs:' + openId()) || []).map(p => one(p.path)), i = list.findIndex(x => x.path === el.dataset.arg);
      if (i >= 0) photo(list, i); else photo([one(el.dataset.arg)], 0);
    },
    'zl-ask': el => discuss(`Podívej se na zákazníka (relace ${el.dataset.arg}). Co dělal, co objednal, jestli má problém a co navrhuješ.`),
    'zl-inbox': el => { ui.q.inbox = el.dataset.arg; go('inbox'); },
  },
  input: { 'zl-q': el => { S.q = el.value; S.busy = true; clearTimeout(qT); qT = setTimeout(() => { S.busy = true; S.fresh.clear(); S.keepAll = false; set({}); load(false); }, 300); } },
};
