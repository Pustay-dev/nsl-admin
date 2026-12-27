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
import { STAV, DUVOD, stavBadge, tShort, mainState } from '../live.js';

const FILTERS = [['all', 'Všichni'], ['generated', 'S portréty'], ['carts', 'S košíkem'], ['orders', 'Objednali'], ['contacts', 'S e-mailem'], ['failed', 'S chybou'], ['safety', 'Odmítnuto filtrem']];
const SORTS = [['recent', 'Naposledy aktivní'], ['hot', 'Nejžhavější'], ['value', 'Hodnota'], ['newest', 'Nejnovější']];
const PAGE = 50, POLL = 20_000, MAX = 200; // MAX: víc řádků najednou databáze nevrátí
const T = iso => (iso ? Date.parse(iso) : 0);
const S = (ui.f.zl ||= { q: '', filter: 'all', sort: 'recent', rows: null, total: 0, more: false, status: 'idle', error: '', at: 0, seen: null, fresh: new Set(), th: {}, gen: 0, wait: 0, shownWait: 0, adding: false, addErr: '' });
let qT = 0, flushT = 0;
// Signed URLs arrive one by one; repaint at most every 120 ms instead of once per picture (no stutter while scrolling).
const soon = () => { if (!flushT) flushT = setTimeout(() => { flushT = 0; set({}); }, 120); };
// A signed picture is dropped straight into its placeholder (no repaint of the list or the open panel, so scrolling
// stays smooth); only when the placeholder is not on screen yet does the next render pick it up.
// A failed signing is not cached for good: it may be tried again after 30 s, at most 3 times (Obnovit starts over).
const fails = {};
const failed = key => { delete S.th[key]; const f = fails[key] ||= { n: 0, at: 0 }; f.n++; f.at = Date.now(); document.querySelectorAll(`[data-sig="${CSS.escape(key)}"]`).forEach(el => el.classList.add('is-miss')); };
const miss = key => (fails[key] ? ' is-miss' : ''); // obrázek, který se nepodařilo načíst, netváří se jako „načítám“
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

// Seznam se člověku nesmí pohnout pod rukou: když je sjetý dolů nebo na něj zrovna sahá, pořadí zůstane a nové se jen ohlásí.
let touchAt = 0;
for (const ev of ['pointermove', 'pointerdown', 'wheel', 'touchmove', 'keydown']) addEventListener(ev, () => { touchAt = Date.now(); }, { passive: true, capture: true });
const inHand = () => scrollY > 240 || Date.now() - touchAt < 2500;
async function load(append = false, force = false) {
  if (append && (S.busy || S.adding || !S.rows)) return; // a filter/sort/search replacement is pending: its first page must win
  if (!append && S.adding && S.keepAll && !S.busy) return; // obnovení na pozadí nesmí zahodit právě načítanou další stránku
  const gen = ++S.gen;
  if (!S.rows) S.status = 'loading';
  if (append) { S.adding = true; S.addErr = ''; } else S.adding = false;
  try {
    const have = S.rows?.length || 0, limit = append ? PAGE : Math.min(MAX, Math.max(PAGE, S.rows && S.keepAll ? have : PAGE));
    const r = await data.sessions({ q: S.q.trim(), filter: S.filter, sort: S.sort, offset: append ? have : 0, limit });
    if (gen !== S.gen) return;
    let rows = r?.rows || [];
    const known = new Map((S.rows || []).map(x => [x.id, x]));
    if (append) { S.rows = S.rows.concat(rows.filter(x => !known.has(x.id))); S.more = rows.length >= limit; S.adding = false; }
    else {
      const poll = !S.busy && !!S.rows && S.keepAll, got = new Map(rows.map(x => [x.id, x])), nove = rows.filter(x => !known.has(x.id));
      if (!poll) S.more = rows.length >= limit;
      else {
        if (have > rows.length && rows.length >= limit) rows = rows.concat(S.rows.filter(x => !got.has(x.id))); // delší seznam, než kolik jde načíst najednou: zbytek zůstává
        else if (have < limit) S.more = rows.length >= limit;
        const drzet = !force && inHand(); if (drzet) rows = S.rows.map(x => got.get(x.id) || x);
        S.wait = drzet ? nove.length : 0;
      }
      if (JSON.stringify(rows) === JSON.stringify(S.rows) && poll && !S.error && S.shownWait === S.wait) { S.at = Date.now(); thumbs(); return; } // nothing new: no repaint
      if (S.seen && poll && !S.wait) for (const x of nove) if (!S.seen.has(x.id)) S.fresh.add(x.id);
      S.rows = rows; S.shownWait = S.wait;
    }
    S.seen = new Set([...(S.seen || []), ...S.rows.map(x => x.id)]);
    S.total = r?.total || 0; S.status = 'ok'; S.error = ''; S.at = Date.now(); S.busy = false;
    thumbs();
  } catch (e) { if (gen !== S.gen) return; S.adding = false;
    if (append) S.addErr = 'Další zákazníky se nepodařilo načíst.';
    else { S.stale = S.busy; S.busy = false; S.status = S.rows ? 'ok' : 'error'; S.error = S.stale ? 'Hledání se nepovedlo, seznam níž je z minulého výběru.' : 'Seznam se nepodařilo obnovit, ukazuji poslední známý.'; S.why = e.message || ''; S.at = Date.now(); } }
  set({});
}
// Konec seznamu se blíží = další stránka se načte sama (tlačítko zůstává pro klávesnici a po chybě).
const nearEnd = () => { if (!S.more || S.adding || S.addErr || S.busy || !/^#\/zakaznici/.test(location.hash)) return;
  const b = document.querySelector('.customers .more-row'); if (b && b.getBoundingClientRect().top < innerHeight + 1200) load(true); };
if (!window.__zlEnd) { window.__zlEnd = true; let w = 0; addEventListener('scroll', () => { if (!w) w = requestAnimationFrame(() => { w = 0; nearEnd(); }); }, { passive: true }); }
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
// Přechod na dalšího zákazníka bez zavírání karty (25. 12.): adresa se přepisuje, takže Zpět vede rovnou na seznam.
// Pořadí se po otevření karty zmrazí: seznam se na pozadí přerovnává a „další“ by jinak skákal na někoho, koho už člověk viděl.
let walk = null;
const walkTo = id => { const ids = (S.rows || []).map(x => x.id);
  if (!walk || !walk.includes(id)) walk = ids.includes(id) ? ids : null;
  else { const has = new Set(walk); for (const x of ids.slice(ids.indexOf(walk[walk.length - 1]) + 1)) if (!has.has(x)) walk.push(x); } }; // přibyla další stránka
const near = (id, dir) => { const i = walk ? walk.indexOf(id) : -1; return i < 0 ? null : walk[i + dir] || ''; }; // null = není v seznamu, '' = kraj
const stepBtn = (to, dir, at) => `<button type="button" class="btn btn-icon ${at ? '' : 'btn-quiet'}" data-act="zl-step" data-arg="${esc(to)}" data-k="zl-step${at}${dir}" aria-label="${dir < 0 ? 'Předchozí zákazník' : 'Další zákazník'}" title="${dir < 0 ? 'Předchozí zákazník (←)' : 'Další zákazník (→)'}" ${to ? '' : 'disabled'}>${icon(dir < 0 ? 'arrowL' : 'arrowR')}</button>`;
const steps = id => { walkTo(id); return near(id, 0) === null ? '' : `<div class="zl-steps">${stepBtn(near(id, -1), -1, '')}${stepBtn(near(id, 1), 1, '')}</div>`; };
const step = (to, k = '') => { if (!to) return; S.stepped = { k }; location.replace('#/zakaznici/' + encodeURIComponent(to)); };
const card = () => document.querySelector('#layer [data-el="detail-relace"]');
const stepDir = dir => { const b = card()?.querySelector(`[data-k="zl-step${dir}"]`); if (b && !b.disabled) step(b.dataset.arg, document.activeElement?.dataset?.k?.startsWith('zl-step') ? document.activeElement.dataset.k : ''); return !!b; };
if (!window.__zlKeys) {
  window.__zlKeys = true;
  document.addEventListener('click', e => { if ((e.ctrlKey || e.metaKey || e.shiftKey) && e.target.closest?.('.zl-link')) e.stopImmediatePropagation(); }, true); // Ctrl + klik na jméno otevře zákazníka v nové kartě prohlížeče
  document.addEventListener('keydown', e => {
    const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!dir || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || ui.modal || typing()) return;
    if (stepDir(dir)) e.preventDefault(); // šipky jsou jen na kartě otevřené ze seznamu
  });
  // Přejetí prstem doleva / doprava: na kartě další zákazník, v otevřené fotce další fotka. Kraje displeje patří gestu Zpět v iPhonu.
  let g = null;
  addEventListener('touchstart', e => {
    const t = e.touches[0], box = e.target.closest?.('#layer .lightbox.has-nav, #layer [data-el="detail-relace"]');
    g = null; if (!box || e.touches.length !== 1 || t.clientX < 24 || t.clientX > innerWidth - 24) return;
    const pic = box.classList.contains('lightbox'); if (pic ? ui.modal?.html !== photo.html || box.querySelector('.is-zoomed') : ui.modal) return;
    g = { x: t.clientX, y: t.clientY, pic, el: pic ? box.querySelector('img') : box.querySelector('.drawer-body'), on: false };
    // Posluchače visí přímo na dotčeném prvku: když se karta uprostřed gesta překreslí (dočetla se data), k oknu by pohyb už nedošel.
    const on = e.target, off = () => { on.removeEventListener('touchmove', move); on.removeEventListener('touchend', done); on.removeEventListener('touchcancel', done); }, done = x => { off(); end(x); };
    on.addEventListener('touchmove', move, { passive: true }); on.addEventListener('touchend', done, { passive: true }); on.addEventListener('touchcancel', done, { passive: true });
  }, { passive: true });
  const move = e => {
    if (!g) return; if (e.touches.length !== 1 || (!g.on && document.querySelector('#layer .drawer.is-drag'))) { g.el?.style.removeProperty('translate'); g = null; return; }
    const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
    if (!g.on) { if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * .7) { g = null; return; } if (Math.abs(dx) < 14) return; g.on = true; }
    e.stopPropagation(); // vodorovné přejetí nesmí zároveň stahovat kartu dolů (tray.js)
    g.dx = dx; if (g.el) g.el.style.translate = Math.round(dx * .35) + 'px 0';
  };
  const end = e => { const was = g; g = null; if (!was?.on) return; was.el?.style.removeProperty('translate');
    if (e.type === 'touchcancel' || Math.abs(was.dx) < 56) return;
    const dir = was.dx < 0 ? 1 : -1; if (was.pic) photo.nav?.go(dir); else stepDir(dir); };
}
// Další a předchozí zákazník se připraví, jakmile je vidět ten současný: data, a u dalšího i obrázky.
const warmed = new Set();
const warmImg = u => { if (!u || warmed.has(u)) return; if (warmed.size > 400) warmed.clear(); warmed.add(u); new Image().src = u; };
function prepare(id) {
  if (!data.sessionDetail || peek('sess:' + id) === null) return; // nejdřív ten, na kterého se člověk dívá
  if (!S.styly && data.styles && !peek('styles')) { S.styly = true; setTimeout(() => use('styles', data.styles), 1500); }
  const next = near(id, 1), prev = near(id, -1);
  if (S.pre !== id) { S.pre = id; for (const x of [next, prev]) if (x) { use('sess:' + x, () => data.sessionDetail(x)); if (data.sessionRefs) use('refs:' + x, () => data.sessionRefs(x)); } }
  if (next === '' || (next && walk.length - walk.indexOf(id) < 6)) if (S.more && !S.addErr) load(true);
  if (!next) return;
  for (const i of (peek('sess:' + next)?.images || []).slice(0, 12)) { sign('i:' + i.id, i.thumb || i.preview); warmImg(S.th['i:' + i.id]); }
  for (const p of (peek('refs:' + next) || []).slice(0, 6)) { sign('r:' + p.path, p.path, 'references'); warmImg(S.th['r:' + p.path]); }
}
// Fotky jedné skupiny v okně za sebou. Adresa se podepisuje až při přechodu; platí poslední klik a zavřené okno se samo neotevře.
let photoReq = 0;
const loads = u => new Promise(res => { const i = new Image(); i.onload = () => res(true); i.onerror = () => res(false); i.src = u; });
async function photo(list, i) {
  const me = ++photoReq, at = location.hash, p = list[i], old = !!ui.modal && ui.modal.html === photo.html; // old = přechod v otevřeném okně
  let was = ui.modal; const mine = () => me === photoReq && ui.modal === was && location.hash === at;
  const nav = list.length > 1 ? { i, n: list.length, busy: false, go: dir => { if (list[nav.i + dir]) { nav.i += dir; photo(list, nav.i); } } } : null;
  const show = (u, note = p.note) => { const before = photo.nav; photo.nav = nav; photo.html = lightbox(u, p.alt, note, nav); was = ui.modal; if (before && before !== nav) before.busy = false; };
  const small = S.th[p.th], cur = photo.nav; // zmenšenina je už stažená: okno se otevře hned a ostrá verze ji vystřídá
  if (small) show(small, p.sharp ? p.note : p.note + ' · načítám ostřejší');
  else if (old && cur) setTimeout(() => { if (mine()) { cur.busy = true; set({}); } }, 150); // pomalé načítání je vidět, rychlé neproblikne
  if (!small || !p.sharp) {
    let u = await Promise.resolve(data.signed?.(p.path, p.bucket)).catch(() => null);
    if (!mine()) return;
    if (!u && !old && !small) return toast('Obrázek se nepodařilo otevřít.', { tone: 'warn', ico: 'alert' });
    if (u && (old || small) && !await loads(u)) { data.forget?.(p.path, p.bucket); u = ''; }
    if (!mine()) return;
    if (u) { if (!document.querySelector('.lightbox img.is-zoomed')) show(u); } else show(small || '', small ? p.note + ' · ostřejší verze se nenačetla' : p.note);
  }
  for (const q of [list[i + 1], list[i - 1]]) if (q) Promise.resolve(data.signed?.(q.path, q.bucket)).then(warmImg, () => {});
}
const rekni = t => { let el = document.getElementById('zl-rekni'); if (!el) { el = document.createElement('p'); el.id = 'zl-rekni'; el.className = 'sr'; el.setAttribute('aria-live', 'polite'); document.body.append(el); } el.textContent = 'Zákazník ' + t; }; // čtečka: po šipce řekne, kdo je na kartě
const openId = () => location.hash.split('?')[0].split('/').pop();
// Czech labels for generation errors; the photo a failed job used = its upload (exact once admin_session returns it,
// otherwise the newest upload before the job, marked as a guess).
const ERR = { SAFETY_REJECTED: 'Odmítnuto filtrem', PROVIDER_TRANSIENT_ERROR: 'Výpadek OpenAI', WORKER_STEP_FAILED: 'Chyba na naší straně', PROVIDER_OUTCOME_REQUIRES_REVIEW: 'Nejasný výsledek', INVALID_IMAGE_DIMENSIONS: 'Nevhodný rozměr fotky', PROVIDER_CREDITS_EXHAUSTED: 'Došel kredit' };
function photosOf(j, d, refs) {
  if (!refs) return [];
  let up = j.upload, guess = false;
  if (!up) { const u = (d.uploads || []).filter(x => T(x.at) <= T(j.at)).sort((a, b) => T(b.at) - T(a.at))[0]; up = u?.id; guess = !!up; }
  const ph = refs.filter(p => p.upload === up); ph.guess = guess; return ph;
}
// Název stylu místo vnitřního označení varianty. Katalog se dočte jednou a zůstává uložený v zařízení.
const styl = id => { if (!id) return ''; const x = (peek('styles')?.styles || []).find(y => y.id === id || y.variants?.some(v => v.id === id)); return x?.name || id; };
const who = x => x.email || x.label || x.ref || String(x.id).slice(0, 8);
const kc = v => (v ? num(Math.round(Number(v))) + NB + 'Kč' : '');
// Košík ukládá cenu v měně zákazníka bez označení měny: SK košík má 79,90 / 119,90 (€), CZ 1 990 / 2 990 (Kč).
// Nic v CZ nestojí 1–399 Kč (Mini zdarma = 0), takže cena pod 400 = eura → přepočet na Kč (Jakub 18. 12.: všude Kč).
// Kurz = kurz Shopify u SK objednávek (49,90 € → 1 222 Kč); jen orientační, zaplacené objednávky mají kurz dne platby.
const EUR_CZK = 24.5;
const isEur = unit => unit > 0 && unit < 400;
const cartMoney = (v, n) => { const x = Number(v) || 0; if (!x) return ''; return n && isEur(x / n) ? `<span title="${esc(String(x.toFixed(2)).replace('.', ','))}${NB}€ (kurz ${String(EUR_CZK).replace('.', ',')})">≈${NB}${kc(x * EUR_CZK)}</span>` : kc(x); };

// Kam zákazník došel a kde se zasekl, jednou větou. Čte jen čísla, která máme; bez „nakoupil / nakoupila“, rod neznáme.
const ks = n => count(n, 'portrét', 'portréty', 'portrétů');
function kde(x) { // x = řádek z admin_sessions
  if (x.orders) return ['ok', 'Objednáno: ' + ks(x.orders)];
  if (x.test_orders) return ['neutral', 'Jen testovací objednávka'];
  if (x.cart) return ['warn', `V košíku ${count(x.cart, 'položka', 'položky', 'položek')}, nezaplaceno`];
  if (x.generations) return ['neutral', ks(x.generations) + ', nic v košíku'];
  if (x.safety) return ['bad', 'Fotku odmítl filtr, portrét nevznikl'];
  if (x.failed) return ['bad', 'Generování selhalo, portrét nevznikl'];
  if (x.uploads) return ['neutral', 'Fotky nahrané, portrét nevznikl'];
  return ['neutral', 'Jen otevřená galerie'];
}
function row(x) {
  const u = S.th[x.id], isNew = S.fresh.has(x.id), [tone, text] = kde(x), extra = x.generations || x.orders; // chyby jsou už ve větě, když portrét nevznikl
  return `<tr class="click${isNew ? ' is-new' : ''}${S.last === x.id ? ' is-last' : ''}" data-act="nav" data-arg="#/zakaznici/${esc(x.id)}" data-el="relace-${esc(String(x.id).slice(0, 8))}">
    <td class="zl-th">${u ? `<img src="${esc(u)}" alt="" decoding="async">` : `<span class="zl-ph${miss(x.id)}" ${x.thumb ? `data-sig="${esc(x.id)}"` : ''}>${icon('people', 16)}</span>`}</td>
    <td><div class="zl-who"><a class="zl-link" href="#/zakaznici/${esc(x.id)}" data-k="zlr-${esc(x.id)}"><b class="trunc">${esc(who(x))}</b></a>${isNew ? '<span class="badge lilac">Nová</span>' : ''}${x.restricted ? '<span class="badge bad">Omezená</span>' : ''}</div>
      <div class="zl-line"><span class="zl-kde ${tone}${x.orders ? ' sm-only' : ''}">${esc(text)}</span>${x.safety ? `<button type="button" class="badge warn zl-badge" data-act="zl-err-open" data-arg="${esc(x.id)}" title="Otevřít chyby a fotky, které filtr odmítl">${extra ? 'Filtr odmítl ' : ''}${x.safety}×</button>` : ''}${x.failed > (x.safety || 0) ? `<button type="button" class="badge bad zl-badge" data-act="zl-err-open" data-arg="${esc(x.id)}" title="Otevřít chyby generování">${count(x.failed - (x.safety || 0), 'chyba', 'chyby', 'chyb')}</button>` : ''}</div>
      <span class="muted tiny zl-sub">${esc(x.email ? x.ref || '' : 'bez e-mailu')}<span class="sm-only">${x.last_at ? ' · ' + ago(T(x.last_at)) : ''}</span></span></td>
    <td class="r hide-sm">${x.generations || '<span class="muted">–</span>'}</td>
    <td class="r hide-sm">${x.orders ? `<b>${x.orders}</b>` : '<span class="muted">–</span>'}</td>
    <td class="r hide-sm">${x.cart ? `${count(x.cart, 'položka', 'položky', 'položek')} · ${cartMoney(x.cart_value, x.cart) || 'zdarma'}` : '<span class="muted">–</span>'}</td>
    <td class="hide-sm muted small">${x.last_at ? ago(T(x.last_at)) : '—'}</td></tr>`;
}
// Čísla objednávek nejsou v odpovědi o zákazníkovi. Když je nemáme odjinud, dočtou se jednou na pozadí; do té doby se číslo nehádá.
const names = new Map(); let namesAt = 0;
function orderName(o) {
  const sid = String(o.shopify_order_id || ''); if (!sid) return 'Bez objednávky';
  const n = o.order_name || names.get(sid) || (peek('orders') || []).find(x => String(x.id) === sid)?.cislo; if (n) return n;
  if (o.test) return 'Testovací objednávka';
  if (data.items && Date.now() - namesAt > 120e3) { namesAt = Date.now(); data.items().then(l => { for (const i of l || []) if (i.order_name) names.set(String(i.shopify_order_id), i.order_name); set({}); }, () => {}); }
  return 'Objednávka';
}
const STOJI = { blocked: 'bad', awaiting_qc: 'warn', ready_to_print: 'warn' };
// Totéž co kde(), ale z celého detailu: u objednávky stav výroby, bez objednávky poslední neúspěch nebo právě běžící kreslení.
function souhrn(d, x) {
  const real = (d.orders || []).filter(o => !o.test), jobs = d.jobs || [], cart = d.cart?.items || [], imgs = d.images || [], last = jobs[0];
  const err = last && ['failed', 'needs_review'].includes(last.status) ? ERR[last.error] || 'Generování selhalo' : '';
  if (real.length) {
    const sid = real[0].shopify_order_id, its = real.filter(o => o.shopify_order_id === sid), st = mainState(its.map(o => o.production)), hold = its.find(o => o.hold)?.hold;
    return { tone: hold ? 'bad' : STOJI[st] || 'ok', text: `Objednáno: ${ks(real.length)}`, sub: `${orderName(its[0])} · ${hold ? 'pozastaveno: ' + (DUVOD[hold] || 'čeká na rozhodnutí') : (STAV[st]?.[0] || st).toLowerCase()}` };
  }
  if (last && !last.error && /queued|pending|running|processing/.test(last.status || '') && Date.now() - T(last.at) < 30 * 60e3) return { tone: 'warn', text: 'Portrét se právě kreslí', sub: 'Začátek ' + ago(T(last.at)) };
  const [tone, text] = kde({ orders: 0, test_orders: (d.orders || []).length, cart: cart.length, generations: imgs.length, safety: jobs.filter(j => j.error === 'SAFETY_REJECTED').length, failed: jobs.filter(j => j.status === 'failed' || j.status === 'needs_review').length, uploads: (d.uploads || []).length });
  const at = d.session?.last_seen_at || d.session?.updated_at;
  return { tone, text, sub: cart.length ? 'Košík naposledy změněn ' + ago(T(d.cart.at)) : err && imgs.length ? 'Poslední pokus: ' + err[0].toLowerCase() + err.slice(1) : at ? 'Naposledy tu ' + ago(T(at)) : '' };
}
const cesta = c => { // fotky → portréty → košík → objednáno; první prázdný krok po splněném = tady skončil
  const k = [['fotky', c.fotky], ['portréty', c.portrety], ['košík', c.kosik], ['objednáno', c.objednano]], done = k.reduce((m, x, i) => (x[1] ? i : m), -1);
  return `<ol class="zl-cesta" aria-label="Kam zákazník došel">${k.map(([l, n], i) => `<li class="${n ? 'is-on' : i === done + 1 ? 'is-stop' : i < done ? 'is-skip' : ''}"><b>${n === null ? '…' : n || '–'}</b><span>${l}</span></li>`).join('')}</ol>`;
};
const kdeBox = z => `<div class="zl-stav ${z.tone}"><b>${esc(z.text)}</b>${z.sub ? `<span>${esc(z.sub)}</span>` : ''}</div>`;
const skel = n => '<span class="zl-img"><span class="skeleton"></span></span>'.repeat(n);
const mailOf = (d, x) => d?.contact?.email || x?.email || (peek('orders') || []).find(o => (d?.orders || []).some(y => String(y.shopify_order_id) === String(o.id)))?.email || ''; // kdo jen koupil, má e-mail u objednávky
const zpravy = mail => (mail ? `<button type="button" class="btn" data-act="zl-inbox" data-arg="${esc(mail)}">${icon('chat', 18)}<span class="m-hide">Zprávy</span><span class="zl-only-sm">Zprávy</span></button>` : '');
const foot = (id, mail) => `${near(id, 0) === null ? '' : stepBtn(near(id, -1), -1, 'f')}${zpravy(mail)}<button type="button" class="btn btn-primary" data-act="zl-ask" data-arg="${esc(id)}">${icon('spark', 18)}<span class="m-hide">Zeptat se Tužky</span><span class="zl-only-sm">Tužka</span></button>${near(id, 0) === null ? '' : stepBtn(near(id, 1), 1, 'f')}`;
const titul = name => `<h2 class="zl-title">${esc(name)}</h2>`;

// close = where the panel's backdrop / × leads (Zeď opens the same panel over itself).
export function detail(id, close = '#/zakaznici') {
  const r = use('sess:' + id, () => data.sessionDetail(id)), x = (S.rows || []).find(y => y.id === id), zeSeznamu = close === '#/zakaznici';
  if (!zeSeznamu) walk = null;
  const tools = zeSeznamu ? steps(id) : '', shell = p => drawer({ el: 'detail-relace', close, tools, ...p });
  if (r.status === 'loading') { const [tone, text] = x ? kde(x) : ['neutral', 'Načítám zákazníka…'], name = x ? who(x) : 'Zákazník';
    return shell({ label: name, title: titul(name), body: `${kdeBox({ tone, text, sub: x?.last_at ? 'Naposledy tu ' + ago(T(x.last_at)) : ' ' })}${cesta({ fotky: null, portrety: x ? x.generations : null, kosik: x ? x.cart : null, objednano: x ? x.orders : null })}<div><p class="section-title">Galerie</p><div class="zl-gal">${skel(Math.min(12, x ? x.generations || 3 : 6))}</div></div>`, foot: foot(id, x?.email) }); }
  if (r.status === 'error') return shell({ label: 'Zákazník', title: titul(x ? who(x) : 'Zákazník'), body: `<div class="note warn">${icon('alert', 18)}<p><b>Zákazníka se nepodařilo načíst.</b> ${esc(/no rows/.test(r.error?.message || '') ? 'Tahle galerie už v databázi není.' : r.error?.message || '')}</p></div><button type="button" class="btn" data-act="zl-retry" data-arg="${esc(id)}">${icon('refresh', 18)}Zkusit znovu</button>`, foot: foot(id, x?.email) });
  const d = r.data, s = d.session || {}, c = d.contact, imgs = d.images || [], ords = d.orders || [], jobs = d.jobs || [], cart = d.cart?.items || [], ups = d.uploads || [];
  const ordered = new Set(ords.map(o => o.image_id)), mail = mailOf(d, x);
  const name = mail || s.admin_label || s.internal_reference || String(id).slice(0, 8), all = S.galAll === id;
  for (const i of imgs.slice(0, all ? imgs.length : 24)) sign('i:' + i.id, i.thumb || i.preview);
  const byOrder = new Map(); for (const o of ords) { const k = o.shopify_order_id || 'bez'; if (!byOrder.has(k)) byOrder.set(k, []); byOrder.get(k).push(o); }
  const bad = jobs.filter(j => j.status === 'failed' || j.status === 'needs_review'), fotek = ups.reduce((n, u) => n + (u.photos || 0), 0);
  const refs = data.sessionRefs ? use('refs:' + id, () => data.sessionRefs(id)) : null, refAll = S.refsOpen === id;
  if (refs?.data) for (const p of refs.data.slice(0, refAll ? 999 : 12)) sign('r:' + p.path, p.path, 'references');
  const thumb = (key, act, arg, title, flag = '', cls = '') => { const u = S.th[key]; return `<button type="button" class="zl-img${cls}" data-act="${act}" data-arg="${esc(arg)}" title="${esc(title)}" aria-label="${esc(title)}">${u ? `<img src="${esc(u)}" alt="" decoding="async">` : `<span class="skeleton${miss(key)}" data-sig="${esc(key)}"></span>`}${flag}</button>`; };
  const objednavky = byOrder.size ? `<div><p class="section-title">Objednávky</p><div class="list">${[...byOrder.entries()].map(([k, os]) => { const hold = os.find(o => o.hold)?.hold;
    return `<button type="button" class="list-row" data-act="zl-order" data-arg="${esc(k)}" ${k === 'bez' ? 'disabled' : ''}><span class="grow"><b>${esc(orderName(os[0]))}</b><span class="muted tiny block">${ks(os.length)} · ${tShort(os[0].at)}${os.some(o => o.express) ? ' · expres' : ''}${os.some(o => o.test) ? ' · test' : ''}${hold ? ' · ' + esc(DUVOD[hold] || 'pozastaveno') : ''}</span></span>${stavBadge(mainState(os.map(o => o.production)))}</button>`; }).join('')}</div></div>` : '';
  const kosik = cart.length ? `<div><p class="section-title">Košík · ${ago(T(d.cart.at))}</p><ul class="checklog sec-list">${cart.map(i => `<li><span class="grow small">${esc(i.title || i.product_title || 'Položka')}${i.variant_title ? ' · ' + esc(i.variant_title) : ''}</span><span class="small tnum nowrap">${i.quantity || 1}× ${cartMoney((i.price || 0) / 100, 1) || 'zdarma'}</span></li>`).join('')}</ul></div>` : '';
  const chyby = bad.length ? `<div id="zl-errors"><p class="section-title">Nepovedené pokusy (${bad.length})</p><ul class="checklog sec-list zl-errs">${bad.slice(0, S.errAll === id ? 999 : 10).map(j => { const ph = photosOf(j, d, refs?.data);
      for (const p of ph.slice(0, 3)) sign('r:' + p.path, p.path, 'references');
      return `<li><span class="grow"><span class="badge ${j.error === 'SAFETY_REJECTED' ? 'warn' : 'bad'}" title="${esc(j.error || '')}">${esc(ERR[j.error] || (j.error ? 'Jiná chyba' : 'Nejasný výsledek'))}</span><span class="muted tiny block">${j.style ? esc(styl(j.style)) + ' · ' : ''}${tShort(j.at)}${ph.guess ? ' · fotka podle času nahrání' : ''}</span></span>
        ${ph.length ? `<span class="zl-err-ph">${ph.slice(0, 3).map(p => thumb('r:' + p.path, 'zl-ref', p.path, 'Otevřít fotku, ze které se kreslilo', '', ' sm')).join('')}</span>` : refs?.data ? '<span class="muted tiny">fotka nenalezena</span>' : ''}</li>`; }).join('')}</ul>
      ${bad.length > 10 && S.errAll !== id ? `<button type="button" class="btn btn-sm" data-act="zl-err-all" data-arg="${esc(id)}">Zobrazit všech ${bad.length}</button>` : ''}</div>` : '';
  const galerie = `<div><p class="section-title">Galerie (${imgs.length})</p>${imgs.length ? `<div class="zl-gal">${imgs.slice(0, all ? imgs.length : 24).map(i => thumb('i:' + i.id, 'zl-img', i.id, (styl(i.style) || 'Portrét') + ' · ' + tShort(i.at) + (ordered.has(i.id) ? ' · objednáno' : ''), ordered.has(i.id) ? '<span class="badge ok zl-flag">Objednáno</span>' : i.selected ? '<span class="badge lilac zl-flag">Vybráno</span>' : '')).join('')}</div>${imgs.length > 24 && !all ? `<button type="button" class="btn btn-sm" data-act="zl-gal-all" data-arg="${esc(id)}">Zobrazit všech ${imgs.length}</button>` : ''}` : '<p class="muted small">Zatím žádný portrét.</p>'}</div>`;
  const fotky = !refs ? '' : `<div><p class="section-title">Nahrané fotky${refs.data?.length ? ` (${refs.data.length})` : ''}</p>${refs.status === 'loading' ? (fotek ? `<div class="zl-gal">${skel(Math.min(12, fotek))}</div>` : '<p class="muted small">Žádné fotky.</p>')
    : refs.status === 'error' ? `<p class="muted small">Fotky se nepodařilo načíst.</p><button type="button" class="btn btn-sm" data-act="zl-retry" data-arg="${esc(id)}">Zkusit znovu</button>`
      : refs.data?.length ? `<div class="zl-gal">${refs.data.slice(0, refAll ? 999 : 12).map(p => thumb('r:' + p.path, 'zl-ref', p.path, 'Nahraná fotka · ' + tShort(p.at))).join('')}</div>${refs.data.length > 12 && !refAll ? `<button type="button" class="btn btn-sm" data-act="zl-refs" data-arg="${esc(id)}">Zobrazit všech ${refs.data.length}</button>` : ''}` : '<p class="muted small">Žádné fotky.</p>'}</div>`;
  const body = `${s.admin_restricted_at ? `<div class="note warn">${icon('alert', 18)}<p><b>Omezený zákazník.</b> ${esc(s.admin_restrict_reason || '')}</p></div>` : ''}
    ${kdeBox(souhrn(d, x))}${cesta({ fotky: fotek, portrety: imgs.length, kosik: cart.length, objednano: ords.filter(o => !o.test).length })}
    ${objednavky}${kosik}${imgs.length ? galerie + fotky + chyby : chyby + fotky + galerie}
    <p class="muted small">${c?.verified ? '<span class="badge ok">ověřený e-mail</span> ' : ''}${c?.marketing ? '<span class="badge neutral">souhlas s marketingem</span> ' : ''}${mail ? `<a class="link" href="mailto:${esc(mail)}">Napsat e-mail mimo admin</a>${c?.email ? '' : ' (adresa je z objednávky)'} · ` : ''}${esc(s.internal_reference || '')} · první návštěva ${tShort(s.created_at)}</p>`;
  return shell({ label: name, title: titul(name), sub: mail ? '' : 'Bez e-mailu', body, foot: foot(id, mail) });
}

export default {
  title: () => 'Zákazníci',
  render() {
    if (S.status === 'idle') queueMicrotask(() => load(false));
    const head = `<header class="page-head"><div class="titles"><h1>Zákazníci</h1><p class="lede">${S.total ? `<b>${count(S.total, 'galerie', 'galerie', 'galerií')}</b> celkem<span class="m-hide">, tedy každý, kdo si web otevřel. Nové přibývají samy</span>.` : ''}</p></div>
      <div class="actions"><button type="button" class="btn" data-act="zl-reload">${icon('refresh', 18)}Obnovit</button></div></header>`;
    const tools = `<div class="toolbar"><label class="search"><span class="sr">Hledat zákazníky</span>${icon('search', 18)}<input class="input" data-search data-input="zl-q" data-k="zl-q" value="${esc(S.q)}" placeholder="E-mail, jméno, číslo objednávky" autocomplete="off"></label>
      <div class="seg" role="group" aria-label="Řadit podle">${SORTS.map(([k, l]) => `<button type="button" aria-pressed="${S.sort === k}" data-act="zl-sort" data-arg="${k}">${l}</button>`).join('')}</div></div>
      <div class="chips status-chips" role="group" aria-label="Zobrazit">${FILTERS.map(([k, l]) => `<button type="button" class="chip" aria-pressed="${S.filter === k}" data-act="zl-filter" data-arg="${k}">${l}</button>`).join('')}</div>`;
    let list;
    if (S.status === 'loading' && !S.rows) list = '<div class="skeleton sk-block"></div>';
    else if (S.status === 'error' && !S.rows) list = `<div class="empty"><h3>Zákazníky se nepodařilo načíst</h3><p>${esc(S.why || '')}</p><button type="button" class="btn" data-act="zl-reload">${icon('refresh', 18)}Zkusit znovu</button></div>`;
    else if (!S.rows?.length) list = `<div class="empty"><h3>Nikdo takový tu není</h3><p>${S.q.trim() ? `Pro „${esc(S.q.trim())}“ nic nemám. Zkuste jen část e-mailu, jméno nebo číslo objednávky.` : 'V tomhle výběru zatím nikdo není.'}</p>${S.q.trim() || S.filter !== 'all' ? '<button type="button" class="btn" data-act="zl-all">Ukázat všechny</button>' : ''}</div>`;
    else list = `<div class="table-wrap"><table class="table zl-table"><thead><tr><th></th><th>Zákazník</th><th class="r hide-sm">Portréty</th><th class="r hide-sm">Objednáno</th><th class="r hide-sm">Košík</th><th class="hide-sm">Naposledy</th></tr></thead><tbody>${S.rows.map(row).join('')}</tbody></table></div>
      ${S.more ? `<div class="more-row">${S.addErr ? `<p class="muted small">${esc(S.addErr)}</p>` : ''}<button type="button" class="btn" data-act="zl-more" ${S.busy || S.adding ? 'disabled' : ''}>${S.adding ? 'Načítám další…' : S.addErr ? 'Zkusit znovu' : `Načíst dalších ${PAGE}`}</button></div>` : S.rows.length > PAGE ? '<p class="muted small zl-konec">To jsou všichni.</p>' : ''}`;
    return `<div class="page customers">${head}<section class="card${S.busy ? ' zl-busy' : ''}" data-el="seznam-relaci" aria-busy="${S.busy ? 'true' : 'false'}">${tools}${S.error && S.rows ? `<div class="note warn zl-chyba">${icon('alert', 18)}<p>${esc(S.error)}</p><button type="button" class="btn btn-sm" data-act="zl-reload">Zkusit znovu</button></div>` : ''}${list}</section>${S.wait ? `<button type="button" class="btn btn-primary zl-nove" data-act="zl-nove">${count(S.wait, 'zákazník přibyl', 'zákazníci přibyli', 'zákazníků přibylo')} nahoře</button>` : ''}</div>`;
  },
  layer: ({ r }) => (r.params[0] ? detail(r.params[0]) : ''),
  // the customer panel also opens over Zeď (#/zed/z/<session>): its buttons work there too
  shared: ['zl-retry', 'zl-order', 'zl-err-all', 'zl-gal-all', 'zl-refs', 'zl-img', 'zl-ref', 'zl-ask', 'zl-inbox'],
  after(ctx) {
    const id = ctx?.r?.params?.[0];
    if (S.stepped) { const { k } = S.stepped; S.stepped = null; document.getElementById('layer')?.classList.add('calm'); if (k) { const b = document.querySelector(`#layer [data-k="${k}"]`); (b && !b.disabled ? b : document.querySelector('#layer .drawer-head a[aria-label="Zavřít detail"]'))?.focus({ preventScroll: true }); } } // karta se jen vymění, nevyjíždí znovu
    if (id) { if (S.last !== id) { S.moved = !!S.last && !!S.open; S.last = id; if (S.moved) rekni(card()?.getAttribute('aria-label') || ''); } S.open = true; queueMicrotask(() => prepare(id));
      if (!ui.modal && !document.activeElement?.closest?.('#layer')) document.querySelector('#layer .drawer-head a[aria-label^="Zavřít"]')?.focus({ preventScroll: true }); } // dočtená data kartu překreslí a fokus by zůstal pod ní
    else if (S.open) { // zpátky v seznamu: označený je ten, kde člověk skončil, ne ten, kterým začal
      S.open = false; S.pre = null; walk = null;
      const tr = document.querySelector('.zl-table tr.is-last'); if (tr) { tr.querySelector('a')?.focus({ preventScroll: true }); const b = tr.getBoundingClientRect(); if (b.top < 80 || b.bottom > innerHeight - 90) tr.scrollIntoView({ block: 'center' }); }
    } else if (!S.adding) requestAnimationFrame(nearEnd);
    if (!S.jumpErr) return; const el = document.getElementById('zl-errors'); if (el) { S.jumpErr = false; el.scrollIntoView({ block: 'start' }); }
  },
  act: {
    'zl-reload': () => { S.keepAll = false; S.wait = 0; S.addErr = ''; for (const k of Object.keys(fails)) delete fails[k]; load(false); },
    'zl-more': () => { S.addErr = ''; load(true); set({}); },
    'zl-nove': () => { S.keepAll = true; scrollTo(0, 0); load(false, true); },
    'zl-all': () => { S.q = ''; S.filter = 'all'; S.busy = true; S.fresh.clear(); S.keepAll = false; S.wait = 0; S.addErr = ''; set({}); load(false); },
    'zl-retry': el => { reload('sess:' + el.dataset.arg); reload('refs:' + el.dataset.arg); },
    'zl-sort': el => { S.sort = el.dataset.arg; S.busy = true; S.fresh.clear(); S.keepAll = false; S.wait = 0; S.addErr = ''; set({}); load(false); },
    'zl-filter': el => { S.filter = el.dataset.arg; S.busy = true; S.fresh.clear(); S.keepAll = false; S.wait = 0; S.addErr = ''; set({}); load(false); },
    'zl-order': el => { if (el.dataset.arg !== 'bez') openOrder(el.dataset.arg); },
    'zl-err-all': el => { S.errAll = el.dataset.arg; set({}); },
    'zl-err-open': el => { S.jumpErr = true; location.hash = '#/zakaznici/' + el.dataset.arg; },
    'zl-gal-all': el => { S.galAll = el.dataset.arg; set({}); },
    'zl-refs': el => { S.refsOpen = el.dataset.arg; set({}); },
    'zl-step': el => step(el.dataset.arg, el.dataset.k),
    'zl-img': el => {
      const list = (peek('sess:' + openId())?.images || []).map(i => ({ id: i.id, path: i.preview || i.thumb, th: 'i:' + i.id, sharp: !i.preview, alt: 'Portrét', note: [styl(i.style), tShort(i.at)].filter(Boolean).join(' · ') })), i = list.findIndex(x => x.id === el.dataset.arg);
      if (i >= 0) photo(list, i);
    },
    'zl-ref': el => {
      const one = path => ({ path, bucket: 'references', th: 'r:' + path, sharp: true, alt: 'Fotka zákazníka', note: 'Nahraná fotka' }), list = (peek('refs:' + openId()) || []).map(p => one(p.path)), i = list.findIndex(x => x.path === el.dataset.arg);
      if (i >= 0) photo(list, i); else photo([one(el.dataset.arg)], 0);
    },
    'zl-ask': el => discuss(`Podívej se na zákazníka (relace ${el.dataset.arg}). Co dělal, co objednal, jestli má problém a co navrhuješ.`),
    'zl-inbox': el => { ui.q.inbox = el.dataset.arg; go('inbox'); },
  },
  input: { 'zl-q': el => { S.q = el.value; S.busy = true; clearTimeout(qT); qT = setTimeout(() => { S.busy = true; S.fresh.clear(); S.keepAll = false; S.wait = 0; S.addErr = ''; set({}); load(false); }, 300); } },
};
