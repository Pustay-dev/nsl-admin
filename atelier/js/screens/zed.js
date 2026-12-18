// Zeď (Jakub 10. 12.: "jak jednoduše a rychle to fungovalo na původním adminu"): endless grid, nothing else on screen.
// Zaplacené = portraits of paid non-test orders, Všechny = every finished portrait (both admin_wall, as the old admin),
// Fotky = customers' uploaded photos (admin_customer_photos, small copies from bucket reference-thumbs when they exist).
// In Fotky an unlabeled switch (looks like a dark mode toggle) shows only photos whose generation was safety rejected.
// The wall is one persistent DOM element: Ateliér re-renders the whole screen on any change, so render() leaves a
// placeholder and after() puts the same element (loaded pictures, scroll position) back. Keys: + − F, Esc.
import { esc, ago } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { detail as customer } from './zakaznici-live.js';

const COLS = [2, 3, 4, 6, 8, 12, 16];
const PAGE = { paid: 60, all: 60, photos: 40 }, LIVE_EVERY = 8000;
const read = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem(k, String(v)); } catch { /* blocked */ } };
const SRC = [['paid', 'Zaplacené'], ['all', 'Všechny'], ['photos', 'Fotky zákazníků']];
const W = {
  el: null, box: null, grid: null, ctl: null, msg: null, newBtn: null, lb: null,
  src: ['paid', 'all', 'photos'].includes(read('atelier.zed.src', 'paid')) ? read('atelier.zed.src', 'paid') : 'paid',
  safety: read('atelier.zed.dark', '0') === '1',
  ci: Math.max(0, COLS.indexOf(Number(read('atelier.zed.cols', 6)))),
  rows: [], ids: new Set(), end: false, busy: false, gen: 0, err: '', scroll: 0, fresh: 0, fs: false, at: 0,
};
if (W.ci < 0) W.ci = 3;
const mode = () => (W.src === 'photos' ? (W.safety ? 'safety' : 'photos') : W.src);
const ERR = { SAFETY_REJECTED: 'Odmítnuto filtrem' };

// One row shape for all sources: { id, at, cur (cursor), thumb:[path,bucket], full:[path,bucket], item, has_file, meta }
function norm(x) {
  if (W.src !== 'photos') return { id: x.id, at: x.at, cur: { at: x.at, id: x.id }, thumb: [x.thumb || x.preview, 'previews'], big: [x.preview || x.thumb, 'previews'], item: x.item, has_file: x.has_file, session: x.session };
  return { id: x.id, at: x.at, cur: { at: x.at, id: x.upload }, thumb: x.thumb ? [x.thumb, 'reference-thumbs'] : [x.path, 'references'], big: [x.path, 'references'], meta: x };
}
async function fetchPage(before, limit) {
  const g = W.gen, m = mode();
  const rows = W.src === 'photos' ? await data.customerPhotos(m === 'safety', before, limit) : await data.wall(W.src, before, limit);
  return { g, rows: (rows || []).map(norm) };
}

// ---------- DOM ----------
function tile(r) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'zed-t'; b.dataset.id = r.id; b.setAttribute('aria-label', W.src === 'photos' ? 'Otevřít fotku' : 'Otevřít portrét');
  if (r.meta?.safety) b.classList.add('is-safety');
  const [path, bucket] = W.ci <= 1 ? r.big : r.thumb;
  // A lazy picture can load long after its 1 h signature expired: re-sign once, only then drop the tile
  // (and forget its id, so the live refresh may bring it back).
  const drop = () => { b.remove(); W.ids.delete(r.id); };
  let retried = false;
  data.signed(path, bucket).then(u => {
    if (!u) { drop(); return; }
    const img = new Image(); img.alt = ''; img.decoding = 'async'; img.loading = 'lazy'; img.draggable = false;
    img.onerror = () => {
      if (retried) { drop(); return; }
      retried = true; data.forget?.(path, bucket);
      data.signed(path, bucket).then(u2 => { if (u2) img.src = u2; else drop(); }, drop);
    };
    img.src = u; b.append(img);
  }, drop);
  b.addEventListener('click', () => open(r));
  return b;
}
function build() {
  const el = document.createElement('div'); el.className = 'zed'; el.dataset.el = 'zed';
  el.innerHTML = `<div class="zed-scroll"><div class="zed-g"></div><div class="zed-msg muted"></div><div class="zed-s"></div></div>
    <div class="zed-ctl">
      <div class="seg" role="group" aria-label="Co ukázat">${SRC.map(([k, l]) => `<button type="button" data-src="${k}">${l}</button>`).join('')}</div>
      <button type="button" class="zed-sw" role="switch" aria-label="Tmavý režim" title="Tmavý režim"><span></span></button>
      <button type="button" class="btn btn-sm zed-new" hidden></button>
      <button type="button" class="btn btn-sm btn-icon" data-z="1" title="Menší dlaždice (−)" aria-label="Menší dlaždice">−</button>
      <button type="button" class="btn btn-sm btn-icon" data-z="-1" title="Větší dlaždice (+)" aria-label="Větší dlaždice">+</button>
      <button type="button" class="btn btn-sm btn-icon" data-fs title="Celá obrazovka (F)" aria-label="Celá obrazovka">⛶</button>
    </div><div class="zed-lb" hidden></div>`;
  W.el = el; W.box = el.querySelector('.zed-scroll'); W.grid = el.querySelector('.zed-g'); W.msg = el.querySelector('.zed-msg');
  W.ctl = el.querySelector('.zed-ctl'); W.newBtn = el.querySelector('.zed-new'); W.lb = el.querySelector('.zed-lb');
  el.querySelectorAll('[data-src]').forEach(b => b.addEventListener('click', () => { if (W.src !== b.dataset.src) { W.src = b.dataset.src; keep('atelier.zed.src', W.src); restart(); } }));
  el.querySelector('.zed-sw').addEventListener('click', () => { W.safety = !W.safety; keep('atelier.zed.dark', W.safety ? 1 : 0); if (W.src === 'photos') restart(); else paint(); });
  el.querySelectorAll('[data-z]').forEach(b => b.addEventListener('click', () => zoomStep(Number(b.dataset.z))));
  el.querySelector('[data-fs]').addEventListener('click', toggleFs);
  W.newBtn.addEventListener('click', () => { W.box.scrollTop = 0; });
  W.box.addEventListener('scroll', () => { W.scroll = W.box.scrollTop; if (W.scroll <= 8 && W.fresh) { W.fresh = 0; paint(); } near(); wake(); }, { passive: true });
  el.addEventListener('pointermove', wake);
  W.lb.addEventListener('click', e => { if (e.target.closest('a')) setTimeout(closeLb); else if (!e.target.closest('.zed-lb-img.is-zoomed')) closeLb(); });
  new IntersectionObserver(es => { if (es[0].isIntersecting) more(); }, { root: W.box, rootMargin: '1500px 0px' }).observe(el.querySelector('.zed-s'));
  paint();
}
let idleT = 0;
function wake() { W.el?.classList.remove('idle'); clearTimeout(idleT); idleT = setTimeout(() => W.el?.classList.add('idle'), 1800); }
function paint() {
  if (!W.el) return;
  W.el.classList.toggle('dark', W.src === 'photos' && W.safety);
  W.el.classList.toggle('fs', W.fs);
  W.grid.style.setProperty('--cols', COLS[W.ci]);
  W.el.querySelectorAll('[data-src]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.src === W.src)));
  const sw = W.el.querySelector('.zed-sw'); sw.hidden = W.src !== 'photos'; sw.setAttribute('aria-checked', String(W.safety));
  W.el.querySelector('[data-z="1"]').disabled = W.ci === COLS.length - 1; W.el.querySelector('[data-z="-1"]').disabled = W.ci === 0;
  W.newBtn.hidden = !W.fresh; W.newBtn.textContent = '↑ ' + W.fresh + ' nových';
  const empty = { paid: 'Zatím žádné zaplacené portréty.', all: 'Zatím žádné portréty.', photos: 'Zatím žádné fotky.', safety: 'Žádná fotka neodmítnutá filtrem.' }[mode()];
  W.msg.innerHTML = W.err ? `${esc(W.err)} <button type="button" class="btn btn-sm">Zkusit znovu</button>` : W.end && !W.rows.length ? esc(empty) : '';
  W.msg.querySelector('button')?.addEventListener('click', () => { W.err = ''; paint(); more(); });
}
function restart() {
  W.gen++; W.rows = []; W.ids = new Set(); W.end = false; W.busy = false; W.err = ''; W.fresh = 0; W.scroll = 0;
  W.grid.textContent = ''; W.box.scrollTop = 0; closeLb(); paint(); more();
}
function add(rows, where) {
  const frag = document.createDocumentFragment(), fresh = rows.filter(r => !W.ids.has(r.id));
  fresh.forEach(r => { W.ids.add(r.id); frag.append(tile(r)); });
  if (where === 'top') { W.rows = fresh.concat(W.rows); W.grid.prepend(frag); } else { W.rows = W.rows.concat(fresh); W.grid.append(frag); }
  return fresh.length;
}
function near() { const s = W.el?.querySelector('.zed-s'); if (s && W.box.clientHeight && s.getBoundingClientRect().top - W.box.getBoundingClientRect().bottom < 1500) more(); }
async function more() {
  if (W.busy || W.end || W.err || !W.el || !data.wall) return;
  W.busy = true;
  try {
    const lim = PAGE[W.src], { g, rows } = await fetchPage(W.rows[W.rows.length - 1]?.cur, lim);
    if (g !== W.gen) return;
    add(rows, 'end'); if (rows.length < lim && (W.src !== 'photos' || !rows.length)) W.end = true; W.at = Date.now();
  } catch (e) {
    W.err = /Could not find the function|PGRST202/.test(String(e?.message)) ? 'Fotky zákazníků ještě nejsou nasazené v databázi.' : 'Nepodařilo se načíst: ' + (e?.message || e);
  } finally { W.busy = false; paint(); }
  setTimeout(near, 50);
}
// Live: newest arrivals go on top; browsing lower keeps its place (scroll grows by the added height) and shows "↑ N nových".
async function live() {
  if (W.busy || !W.el?.isConnected || document.hidden || W.err) return;
  if (!W.rows.length && !W.end) return; // first page still loading through more()
  W.busy = true;
  try {
    if (!W.rows.length) { // the wall started empty (e.g. nothing safety rejected yet): pick up the first arrivals
      const pg = await fetchPage(null, PAGE[W.src]);
      if (pg.g !== W.gen || !pg.rows.length) return;
      add(pg.rows, 'end'); W.end = pg.rows.length < PAGE[W.src] && W.src !== 'photos'; paint(); return;
    }
    // Page back until the new rows reach what is already on the wall (a hidden tab can miss more than one page).
    let rows = [], before = null, overlap = false;
    for (let i = 0; i < 5 && !overlap; i++) {
      const pg = await fetchPage(before, 24);
      if (pg.g !== W.gen) return;
      rows = rows.concat(pg.rows); overlap = pg.rows.some(x => W.ids.has(x.id));
      if (pg.rows.length < 24) { overlap = true; break; }
      before = pg.rows[pg.rows.length - 1].cur;
    }
    if (!overlap) { // gap too big to bridge: start the wall over from the fresh range instead of skipping the gap
      W.rows = []; W.ids = new Set(); W.end = false; W.fresh = 0; W.grid.textContent = ''; W.box.scrollTop = 0;
      add(rows, 'end'); paint(); return;
    }
    const h = W.box.scrollHeight, top = W.box.scrollTop <= 8;
    const n = add(rows, 'top');
    if (n && !top) { W.box.scrollTop += W.box.scrollHeight - h; W.fresh += n; }
    if (n) paint();
  } catch { /* next tick */ } finally { W.busy = false; }
}
if (!window.__zedLive) window.__zedLive = setInterval(() => { if (/^#\/zed/.test(location.hash)) live(); }, LIVE_EVERY);

function zoomStep(d) {
  const ci = Math.max(0, Math.min(COLS.length - 1, W.ci + d)); if (ci === W.ci) return;
  const bigBefore = W.ci <= 1; W.ci = ci; keep('atelier.zed.cols', COLS[ci]); paint();
  if ((ci <= 1) !== bigBefore) { const rows = W.rows; W.rows = []; W.ids = new Set(); W.grid.textContent = ''; add(rows, 'end'); } // sharper or lighter pictures
  near();
}
function toggleFs() {
  W.fs = !W.fs;
  if (W.fs) document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  paint();
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && W.fs) { W.fs = false; paint(); } });

// ---------- viewer ----------
// Every open gets a number; opening another picture or closing the viewer invalidates it, so a slow signature
// for an earlier click never replaces the picture on screen.
let lbReq = 0;
async function open(r) {
  const req = ++lbReq;
  const sm = await data.signed(...r.thumb).catch(() => null);
  if (req !== lbReq) return;
  showLb(sm, r, true);
  let u = null;
  if (r.item && r.has_file && data.printUrl) u = await data.printUrl(r.item).catch(() => null);
  if (!u) u = await data.signed(...r.big).catch(() => null);
  if (req === lbReq) showLb(u || sm, r, false);
}
function showLb(url, r, loading) {
  const m = r.meta, note = [];
  if (m) {
    if (m.safety) note.push(`<b>${esc(ERR.SAFETY_REJECTED)}</b>${m.safety_styles?.length ? ' · ' + esc(m.safety_styles.join(', ')) : ''}`);
    note.push(esc(ago(Date.parse(m.at))));
  } else note.push(r.item ? (r.has_file ? 'Tiskový soubor' : 'Náhled, tiskový soubor zatím není') : 'Náhled');
  if (loading) note.push('načítám plné rozlišení…');
  W.lb.dataset.id = r.id; W.lb.hidden = false;
  const ses = m?.session || r.session;
  W.lb.innerHTML = `<div class="lightbox zed-lb-in">${url ? `<img class="zoomable zed-lb-img" src="${esc(url)}" alt="" title="Kolečkem přiblížit, tažením posunout, dvojklik zpět">` : ''}
    <span class="lb-note tiny">${note.join(' · ')}</span>
    ${ses ? `<a class="btn btn-sm zed-cust" href="#/zed/z/${esc(ses)}">${icon('people', 16)}Otevřít zákazníka${m?.ref ? ' · ' + esc(m.ref) : ''}</a>` : ''}
    ${m && data.removePhoto ? `<button type="button" class="btn btn-sm zed-del" title="Fotka s dokladem nebo citlivými údaji: smaže originál i zmenšeninu">${icon('x', 16)}Smazat: doklad</button>` : ''}
    <button type="button" class="btn btn-icon lb-x" aria-label="Zavřít">${icon('x')}</button></div>`;
  const del = W.lb.querySelector('.zed-del');
  if (del) del.addEventListener('click', e => { e.stopPropagation(); removePhoto(r, del); });
}
// Two clicks (no browser dialog): first arms the button for 4 s, the second deletes. Then the tile leaves the wall.
async function removePhoto(r, btn) {
  if (!btn.dataset.armed) {
    btn.dataset.armed = '1'; btn.classList.add('is-armed'); btn.lastChild.textContent = 'Opravdu smazat? Klikněte znovu';
    setTimeout(() => { if (btn.isConnected && btn.dataset.armed === '1') { delete btn.dataset.armed; btn.classList.remove('is-armed'); btn.lastChild.textContent = 'Smazat: doklad'; } }, 4000);
    return;
  }
  btn.dataset.armed = 'busy'; btn.disabled = true; btn.lastChild.textContent = 'Mažu…';
  try {
    const d = await data.removePhoto(r.id, 'doklad');
    W.grid.querySelectorAll(`.zed-t[data-id="${CSS.escape(r.id)}"]`).forEach(t => t.remove());
    W.rows = W.rows.filter(x => x.id !== r.id);
    btn.lastChild.textContent = d?.has_order ? 'Smazáno · zákazník má objednávku, ozvěte se mu' : 'Smazáno';
    const img = W.lb.querySelector('.zed-lb-img'); if (img) img.remove();
  } catch (e) { btn.disabled = false; delete btn.dataset.armed; btn.lastChild.textContent = 'Nepovedlo se: ' + (e.message || 'chyba'); }
}
function closeLb() { lbReq++; if (!W.lb) return; W.lb.hidden = true; W.lb.textContent = ''; delete W.lb.dataset.id; }

export default {
  title: () => 'Zeď',
  render: () => (data.wall ? '<div class="zed-host"></div>'
    : '<div class="page"><div class="empty"><h3>Zeď ukazuje jen živá data</h3><p>Otevřete admin na admin.pustay.cz/atelier/ a přihlaste se.</p></div></div>'),
  after: () => {
    const host = document.querySelector('.zed-host'); if (!host) return;
    if (!W.el) build();
    host.replaceWith(W.el);
    if (W.box.scrollTop !== W.scroll) W.box.scrollTop = W.scroll;
    if (!W.rows.length && !W.busy && !W.end) more();
    else if (Date.now() - W.at > LIVE_EVERY) live();
    wake();
  },
  // customer panel over the wall (#/zed/z/<session>); closing it comes back to the same place in the wall
  layer: ({ r }) => (r.params[0] === 'z' && r.params[1] && data.sessionDetail ? customer(r.params[1], '#/zed') : ''),
  escape: () => { if (W.lb && !W.lb.hidden) { closeLb(); return true; } if (W.fs) { toggleFs(); return true; } return false; },
  keys: e => {
    if (!W.el?.isConnected) return;
    if (e.key === '+' || e.key === '=') zoomStep(-1); else if (e.key === '-') zoomStep(1); else if ((e.key || '').toLowerCase() === 'f') toggleFs(); else return;
    e.preventDefault();
  },
};
