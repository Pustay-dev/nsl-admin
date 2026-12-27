// Zeď (Jakub 10. 12.: "jak jednoduše a rychle to fungovalo na původním adminu"): endless grid, nothing else on screen.
// Zaplacené = portraits of paid non-test orders, Všechny = every finished portrait (both admin_wall, as the old admin),
// Fotky = customers' uploaded photos (admin_customer_photos, small copies from bucket reference-thumbs when they exist).
// In Fotky an unlabeled switch (looks like a dark mode toggle) shows only photos whose generation was safety rejected.
// The wall is one persistent DOM element: Ateliér re-renders the whole screen on any change, so render() leaves a
// placeholder and after() puts the same element (loaded pictures, scroll position) back. Keys: + − F, Esc.
import { esc, ago, count } from '../format.js';
import { ui, confirm, toast } from '../ui.js';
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
  rows: [], ids: new Set(), end: false, busy: false, gen: 0, err: '', scroll: 0, fs: false, at: 0,
  wait: [], touch: 0, lbId: null,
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
  b.type = 'button'; b.className = 'zed-t'; b.dataset.id = r.id;
  const label = (W.src === 'photos' ? 'Fotka' + (r.meta?.ref ? ' ' + r.meta.ref : '') : 'Portrét') + ', ' + ago(Date.parse(r.at)); b.setAttribute('aria-label', label);
  if (r.meta?.safety) b.classList.add('is-safety');
  const [path, bucket] = W.ci <= 1 ? r.big : r.thumb;
  // Dlaždice nikdy nezmizí (zmizelá by posunula všechny za sebou): nejdřív nový podpis (platí jen hodinu), pak druhá velikost
  // souboru, a když nejde nic, zůstane značka „nenačteno“, kterou klepnutí nebo obnovené připojení zkusí znovu.
  const other = (W.ci <= 1 ? r.thumb : r.big), tries = [[path, bucket], [path, bucket], other];
  const img = new Image(); img.alt = ''; img.decoding = 'async'; img.loading = 'lazy'; img.draggable = false;
  let n = 0;
  const next = () => {
    const t = tries[n]; if (!t) { b.classList.add('is-miss'); b.setAttribute('aria-label', 'Obrázek se nenačetl, zkusit znovu'); return; }
    if (n) data.forget?.(...t); n++;
    data.signed(...t).then(u => { if (!u) return n < tries.length ? setTimeout(next, 1200 * n) : next(); img.src = u; if (!img.isConnected) b.append(img); }, next);
  };
  img.onerror = () => { img.remove(); next(); };
  img.onload = () => { b.classList.remove('is-miss'); b.setAttribute('aria-label', label); };
  b.again = () => { if (!b.classList.contains('is-miss')) return false; b.classList.remove('is-miss'); n = 0; next(); return true; };
  next();
  b.addEventListener('click', () => { if (!b.again()) open(r); });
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
  W.newBtn.addEventListener('click', () => { W.box.scrollTop = 0; flush(); });
  for (const ev of ['pointerdown', 'pointermove', 'wheel', 'touchmove']) el.addEventListener(ev, () => { W.touch = Date.now(); }, { passive: true });
  swipe(W.lb);
  W.box.addEventListener('scroll', () => { W.scroll = W.box.scrollTop; W.touch = Date.now(); near(); wake(); }, { passive: true });
  el.addEventListener('pointermove', wake);
  W.lb.addEventListener('click', e => { const go = e.target.closest('[data-go]'); if (go) return lbStep(Number(go.dataset.go)); if (!e.target.closest('a, .zed-lb-img.is-zoomed, .zed-bar')) closeLb(); }); // odkaz na zákazníka otevře kartu nad fotkou, po zavření je člověk zpátky u ní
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
  W.newBtn.hidden = !W.wait.length; W.newBtn.textContent = '↑ ' + count(W.wait.length, 'nový', 'nové', 'nových');
  const empty = { paid: 'Zatím žádné zaplacené portréty.', all: 'Zatím žádné portréty.', photos: 'Zatím žádné fotky.', safety: 'Žádná fotka neodmítnutá filtrem.' }[mode()];
  W.msg.classList.toggle('is-wait', !W.err && !W.end); // místo na konci drží výšku, ať se při dočítání nic nepohne
  if (!W.err && !W.end) { W.msg.textContent = W.rows.length ? 'Načítám další…' : 'Načítám…'; return; }
  W.msg.innerHTML = W.err ? `${esc(W.err)} <button type="button" class="btn btn-sm">Zkusit znovu</button>` : !W.rows.length ? esc(empty) : 'To je všechno.';
  W.msg.querySelector('button')?.addEventListener('click', () => { W.err = ''; paint(); more(); });
}
function restart() {
  W.gen++; W.rows = []; W.ids = new Set(); W.end = false; W.busy = false; W.err = ''; W.wait = []; W.gap = false; W.scroll = 0;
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
  W.busy = true; const gen = W.gen;
  try {
    const lim = PAGE[W.src], { g, rows } = await fetchPage(W.rows[W.rows.length - 1]?.cur, lim);
    if (g !== W.gen) return;
    add(rows, 'end'); if (rows.length < lim && (W.src !== 'photos' || !rows.length)) W.end = true; W.at = Date.now();
  } catch (e) {
    if (gen === W.gen) W.err = // chyba z minulého výběru nepatří na nový
      /Could not find the function|PGRST202/.test(String(e?.message)) ? 'Fotky zákazníků ještě nejsou nasazené v databázi.' : 'Nepodařilo se načíst: ' + (e?.message || e);
  } finally { if (gen === W.gen) { W.busy = false; paint(); } }
  setTimeout(near, 50);
}
// Nové kousky se nahoru vkládají, jen když se stěna zrovna nepoužívá: vložení posune všechny dlaždice a klik by trefil cizí portrét.
const idle = () => W.box.scrollTop <= 8 && W.lb.hidden && !location.hash.includes('/z/') && Date.now() - W.touch > 4000;
function flush() { const w = W.wait; W.wait = []; if (W.gap) { W.gap = false; restart(); return; } if (w.length) add(w, 'top'); paint(); } // gap = přibylo víc, než jde navázat: stěna začne znovu odshora
// Live: newest arrivals go on top; browsing lower keeps its place (scroll grows by the added height) and shows "↑ N nových".
async function live() {
  if (W.busy || !W.el?.isConnected || document.hidden || W.err) return;
  const gen = W.gen;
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
    if (!overlap && !idle()) { W.wait = rows; W.gap = true; paint(); return; }
    if (!overlap) { // gap too big to bridge: start the wall over from the fresh range instead of skipping the gap
      W.rows = []; W.ids = new Set(); W.end = false; W.wait = []; W.grid.textContent = ''; W.box.scrollTop = 0;
      add(rows, 'end'); paint(); return;
    }
    const wait = rows.filter(r => !W.ids.has(r.id)), was = W.wait.length; W.wait = wait;
    if (wait.length && idle()) flush(); else if (wait.length !== was) paint();
  } catch { /* next tick */ } finally { if (gen === W.gen) W.busy = false; }
}
if (!window.__zedLive) window.__zedLive = setInterval(() => { if (/^#\/zed/.test(location.hash)) live(); }, LIVE_EVERY);

function zoomStep(d) {
  const ci = Math.max(0, Math.min(COLS.length - 1, W.ci + d)); if (ci === W.ci) return;
  const tiles = [...W.grid.children], top = W.box.getBoundingClientRect().top, at = tiles.findIndex(t => t.getBoundingClientRect().bottom > top + 8); // první viditelná dlaždice zůstane nahoře i po změně velikosti
  const bigBefore = W.ci <= 1; W.ci = ci; keep('atelier.zed.cols', COLS[ci]); paint();
  if ((ci <= 1) !== bigBefore) { const rows = W.rows; W.rows = []; W.ids = new Set(); W.grid.textContent = ''; add(rows, 'end'); } // sharper or lighter pictures
  if (at > 0 && W.box.scrollTop > 8) { const t = W.grid.children[at]; if (t) W.box.scrollTop += t.getBoundingClientRect().top - top - 4; }
  near();
}
addEventListener('online', () => { if (!W.el) return; W.grid.querySelectorAll('.is-miss').forEach(b => b.again?.()); if (W.err) { W.err = ''; paint(); more(); } });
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
const lbAt = () => W.rows.findIndex(x => x.id === W.lbId);
async function lbStep(dir) {
  const i = lbAt(), r = W.rows[i + dir]; if (i < 0 || ui.modal) return;
  if (r) { open(r); W.grid.querySelector(`.zed-t[data-id="${CSS.escape(r.id)}"]`)?.scrollIntoView({ block: 'nearest' }); if (W.rows.length - i < 12) more(); return; }
  if (dir > 0 && !W.end) { const req = lbReq, n = W.rows.length; await more(); if (req === lbReq && W.rows.length > n) lbStep(1); }
}
async function open(r) {
  const req = ++lbReq; W.lbId = r.id;
  const sm = await data.signed(...r.thumb).catch(() => null);
  if (req !== lbReq) return;
  showLb(sm, r, 'wait');
  const pv = r.big[0] === r.thumb[0] ? sm : await data.signed(...r.big).catch(() => null);
  if (req !== lbReq) return;
  const i = lbAt(); for (const q of [W.rows[i + 1], W.rows[i - 1]]) if (q) data.signed(...q.thumb).then(u => { if (u) new Image().src = u; }, () => {}); // sousedé čekají připravení
  let u = pv;
  if (r.item && r.has_file && data.printUrl) { // tiskový soubor je velký: stahuje se, až když se u portrétu člověk zastaví
    if (pv && pv !== sm) showLb(pv, r, 'wait');
    await new Promise(z => setTimeout(z, 450)); if (req !== lbReq) return;
    const full = await data.printUrl(r.item).catch(() => null); if (full && await loads(full)) u = full; else { if (req === lbReq) showLb(pv || sm, r, 'nofile'); return; }
  } else if (pv && pv !== sm && !await loads(pv)) u = sm;
  if (req === lbReq) showLb(u || sm, r, u || sm ? '' : 'fail');
}
const loads = u => new Promise(res => { const i = new Image(); i.onload = () => res(true); i.onerror = () => res(false); i.src = u; });
function showLb(url, r, st) {
  const m = r.meta, note = [], i = lbAt(), ses = m?.session || r.session;
  if (m) {
    if (m.safety) note.push(`<b>${esc(ERR.SAFETY_REJECTED)}</b>${m.safety_styles?.length ? ' · ' + esc(m.safety_styles.join(', ')) : ''}`);
    note.push(esc(ago(Date.parse(m.at))));
  } else { note.push(esc(ago(Date.parse(r.at)))); if (r.item && r.has_file && !st) note.push('tiskový soubor'); else if (r.item && !r.has_file) note.push('náhled, tiskový soubor zatím není'); }
  if (st === 'wait') note.push('načítám ostřejší…'); if (st === 'nofile') note.push('tiskový soubor se nenačetl, je to náhled');
  const same = W.lb.dataset.id === r.id && !W.lb.hidden && W.lb.firstChild, img = same && W.lb.querySelector('.zed-lb-img');
  if (same && img && url) { W.lb.querySelector('.lb-note').innerHTML = note.join(' · '); if (img.getAttribute('src') !== url) img.src = url; return; } // jen ostřejší obrázek: tlačítka, přiblížení i fokus zůstávají
  const fk = W.lb.contains(document.activeElement) ? document.activeElement.dataset.f : W.lb.hidden ? 'x' : '';
  W.lb.dataset.id = r.id; W.lb.hidden = false;
  const arrow = (d, off) => `<button type="button" class="btn btn-icon zed-go" data-go="${d}" data-f="go${d}" aria-label="${d < 0 ? 'Předchozí' : 'Další'}" title="${d < 0 ? 'Předchozí (←)' : 'Další (→)'}" ${off ? 'disabled' : ''}>${icon(d < 0 ? 'arrowL' : 'arrowR')}</button>`;
  W.lb.innerHTML = `<div class="lightbox zed-lb-in" role="dialog" aria-modal="true" aria-label="${m ? 'Fotka zákazníka' : 'Portrét'}">${url ? `<img class="zoomable zed-lb-img" src="${esc(url)}" alt="" title="Kolečkem přiblížit, tažením posunout, dvojklik zpět">` : `<p class="lb-fail">${st === 'wait' ? 'Načítám…' : 'Obrázek se nepodařilo načíst.'}</p>`}
    <span class="lb-note">${note.join(' · ')}</span>
    <div class="zed-bar">${arrow(-1, i <= 0)}
      ${ses ? `<a class="btn zed-cust" data-f="cust" href="#/zed/z/${esc(ses)}">${icon('people', 18)}<span>${m?.ref ? '<i>Zákazník </i>' + esc(m.ref) : 'Zákazník'}</span></a>` : ''}
      ${m && data.removePhoto ? `<button type="button" class="btn zed-del" data-f="del" title="Fotka s dokladem nebo citlivými údaji: smaže originál i zmenšeninu">${icon('trash', 18)}<span>Smazat</span></button>` : ''}
      ${arrow(1, i >= W.rows.length - 1 && W.end)}</div>
    <button type="button" class="btn btn-icon lb-x" data-f="x" aria-label="Zavřít">${icon('x')}</button></div>`;
  if (fk != null) { const f = W.lb.querySelector(`[data-f="${fk || 'x'}"]`); (f && !f.disabled ? f : W.lb.querySelector('.lb-x')).focus({ preventScroll: true }); }
  W.lb.querySelector('.zed-del')?.addEventListener('click', () => removePhoto(r));
}
// Mazání nejde vrátit: samostatná otázka s jasným textem (dřív stačil dvojklik na totéž tlačítko). Výsledek řekne hláška,
// ať je vidět i po zavření fotky; na chybu se nic samo neopakuje.
const deleting = new Set();
async function removePhoto(r) {
  if (deleting.has(r.id) || ui.modal) return;
  const ask = confirm({ el: 'smazat-fotku', tone: 'danger', title: 'Smazat fotku natrvalo?', ok: 'Smazat natrvalo',
    body: `<p>Smaže se originál i zmenšenina fotky${r.meta?.ref ? ' zákazníka <b>' + esc(r.meta.ref) + '</b>' : ''} (${esc(ago(Date.parse(r.at)))}). <b>Nejde to vrátit.</b></p><p>Je to pro fotky dokladů a citlivých údajů.</p>` });
  requestAnimationFrame(() => document.querySelector('[data-el="smazat-fotku"] .dlg-x')?.focus()); // podržený Enter nesmí rovnou potvrdit
  if (!await ask) return;
  deleting.add(r.id); const btn = () => (W.lb.dataset.id === r.id ? W.lb.querySelector('.zed-del') : null);
  if (btn()) { btn().disabled = true; btn().lastElementChild.textContent = 'Mažu…'; }
  try {
    const d = await data.removePhoto(r.id, 'doklad').catch(e => { if (/už je smazaná/.test(e.message)) return { uz: true }; throw e; }); // smazal ji mezitím někdo jiný: pro nás hotovo
    const i = W.rows.findIndex(x => x.id === r.id), then = W.rows[i + 1] || W.rows[i - 1], here = W.lb.dataset.id === r.id && !W.lb.hidden;
    W.grid.querySelector(`.zed-t[data-id="${CSS.escape(r.id)}"]`)?.remove();
    W.rows = W.rows.filter(x => x.id !== r.id);
    if (here) { if (then) open(then); else closeLb(); }
    if (!W.rows.length) paint();
    toast(d?.uz ? 'Tuhle fotku už smazal někdo před vámi.' : d?.has_order ? `Fotka smazána. Zákazník ${r.meta?.ref || ''} má objednávku, ozvěte se mu.` : 'Fotka smazána.', { ms: d?.has_order ? 12000 : 5200 });
  } catch (e) {
    toast(e instanceof TypeError || /^Spojení vypadlo/.test(e.message) ? 'Spojení vypadlo a nevíme, jestli se fotka smazala. Obnovte stránku a podívejte se, než to zkusíte znovu.' : 'Fotka se nesmazala: ' + (e.message || 'neznámá chyba'), { tone: 'warn', ico: 'alert', ms: 12000 });
    if (btn()) { btn().disabled = false; btn().lastElementChild.textContent = 'Smazat'; }
  } finally { deleting.delete(r.id); }
}
function closeLb() {
  lbReq++; if (!W.lb || W.lb.hidden) return;
  const t = W.grid.querySelector(`.zed-t[data-id="${CSS.escape(W.lbId || '')}"]`), had = W.lb.contains(document.activeElement);
  W.lb.hidden = true; W.lb.textContent = ''; delete W.lb.dataset.id; W.lbId = null;
  if (had && t) t.focus({ preventScroll: true });
}
// Přejetí prstem v otevřené fotce = další / předchozí. Přiblíženou fotku prst jen posouvá.
function swipe(el) {
  let g = null;
  el.addEventListener('touchstart', e => { const t = e.touches[0]; g = e.touches.length === 1 && !el.querySelector('.is-zoomed') && !e.target.closest('button, a') && t.clientX > 24 && t.clientX < innerWidth - 24 ? { x: t.clientX, y: t.clientY, dx: 0, dy: 0 } : null; }, { passive: true });
  el.addEventListener('touchmove', e => { if (!g) return; if (e.touches.length !== 1) { g = null; const i = el.querySelector('img'); if (i) i.style.translate = ''; return; } g.dx = e.touches[0].clientX - g.x; g.dy = e.touches[0].clientY - g.y; const i = el.querySelector('img'); if (i && Math.abs(g.dx) > 10) i.style.translate = Math.round(g.dx * .5) + 'px 0'; }, { passive: true });
  const end = e => { const w = g, i = el.querySelector('img'); g = null; if (i) i.style.translate = ''; if (w && e.type === 'touchend' && Math.abs(w.dx) > 56 && Math.abs(w.dx) > Math.abs(w.dy) * 1.4) lbStep(w.dx < 0 ? 1 : -1); };
  el.addEventListener('touchend', end, { passive: true }); el.addEventListener('touchcancel', end, { passive: true });
}

export default {
  title: () => 'Zeď',
  render: () => (data.wall ? '<h1 class="sr">Zeď</h1><div class="zed-host"></div>'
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
  escape: r => { if (r?.params?.[0] === 'z') return false; if (W.lb && !W.lb.hidden) { closeLb(); return true; } if (W.fs) { toggleFs(); return true; } return false; },
  keys: e => {
    if (!W.el?.isConnected) return;
    if (W.lb && !W.lb.hidden) { const dir = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (dir) { e.preventDefault(); if (!e.repeat) lbStep(dir); }
      if (e.key === 'Tab') { const f = [...W.lb.querySelectorAll('a[href], button:not([disabled])')], i = f.indexOf(document.activeElement), to = e.shiftKey ? i <= 0 ? f.length - 1 : -1 : i < 0 || i === f.length - 1 ? 0 : -1; if (to >= 0) { e.preventDefault(); f[to]?.focus(); } } // Tab zůstává v otevřené fotce
      return; }
    if (e.key === '+' || e.key === '=') zoomStep(-1); else if (e.key === '-') zoomStep(1); else if ((e.key || '').toLowerCase() === 'f') toggleFs(); else return;
    e.preventDefault();
  },
};
