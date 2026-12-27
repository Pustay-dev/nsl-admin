// Admin na telefonu jako aplikace (Jakub 18. 12.): dole kolečko na velkém plochém oblouku s Chatem, až 5 položkami
// a Menu. Pořadí si každý upraví sám (podržet kolečko, nebo Menu → Upravit kolečko), uloží se do prohlížeče i do účtu (prefs.zkratky).
import { set } from './ui.js';
import { esc } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';
import { use } from './remote.js';
import { auth } from './auth.js';
import { LIVE } from './config.js';

const KEY = 'atelier.zkratky', MAX = 5; // widgetů navíc k Chatu a Menu
// Pořadí v kolečku včetně Chatu a Menu (Jakub 18. 12.: obojí jde přesunout kamkoli, kolečko se otevírá na Chatu).
const DEFAULT = ['tisk', 'varka', 'chat', 'inbox', 'gls', 'menu'];
const FIXED = new Set(['chat', 'menu']);
const SKIP = new Set(['chat', 'dnes']); // Chat je v kolečku vždycky, Dnes = klik na logo (jde přidat jako akce)
// Akce, které nejsou stránka: dají se dát do kolečka stejně jako stránky.
const ACTIONS = [
  { id: 'a:hlasovka', label: 'Hlasovka', icon: 'mic', run: () => import('./screens/chat.js').then(m => m.quickVoice()) },
  { id: 'a:hledat', label: 'Hledat', icon: 'search', run: () => set({ modal: { type: 'palette', q: '', sel: 0 } }) },
  { id: 'dnes', label: 'Dnes', icon: 'sun' },
];
const TONES = ['t-peach']; // Jakub 18. 12.: kolečko celé v oranžové značky, žádné další barvy
const CHAT = { id: 'chat', label: 'Chat', icon: 'chat' }, MENU = { id: 'menu', label: 'Menu', icon: 'menu' };
let all = [];
const pool = () => [...all.filter(n => !SKIP.has(n.id) && !n.hidden), ...ACTIONS];
const find = id => pool().find(n => n.id === id);
const item = id => (id === 'chat' ? CHAT : id === 'menu' ? MENU : find(id));
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(v)) return v; } catch { /* nic */ } return null; };
// Starý formát (jen widgety) se převede: Chat doprostřed, Menu na konec.
function order() {
  let v = (load() || DEFAULT).filter((id, i, a) => a.indexOf(id) === i && (FIXED.has(id) || find(id)));
  let w = 0; v = v.filter(id => FIXED.has(id) || ++w <= MAX);
  if (!v.includes('chat')) v.splice(Math.floor(v.filter(id => id !== 'menu').length / 2), 0, 'chat');
  if (!v.includes('menu')) v.push('menu');
  return v;
}
export const shortcuts = () => order().filter(id => !FIXED.has(id));
let saveT = 0;
function save(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode */ }
  clearTimeout(saveT); // do účtu až po chvíli klidu, ne při každém přetažení
  if (LIVE && data.profileSave) saveT = setTimeout(() => data.profileSave(null, null, { zkratky: list }).catch(() => { /* zůstane aspoň v tomhle prohlížeči */ }), 900);
}
// Widgety nastavené na jiném zařízení (účet) se převezmou při prvním načtení.
let synced = false;
function syncFromProfile() {
  if (synced || !LIVE || !data.profileGet || auth.step !== 'ok') return; synced = true;
  data.profileGet().then(p => {
    const mine = (p?.team || []).find(t => t.email === p.me)?.prefs?.zkratky;
    if (Array.isArray(mine) && JSON.stringify(mine) !== JSON.stringify(load())) { try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch { /* */ } set({}); }
  }).catch(() => { synced = false; });
}

const unread = () => (data.chatUnread && auth.step === 'ok' ? use('chat-unread', data.chatUnread).data || 0 : 0);
const short = l => l.replace('Návrhy webu', 'Návrhy');
const badge = c => (c ? `<b class="dk-n">${c > 99 ? '99+' : c}</b>` : '');
const tone = id => TONES[[...id].reduce((s, ch) => s + ch.charCodeAt(0), 0) % TONES.length];

// ---------- kolečko (Jakub 18. 12., 4. verze) ----------
// Velký oblouk se středem hluboko pod displejem: tah je skoro vodorovný, jen s lehkým náklonem do kruhu.
// Uprostřed stojí pevná oranžová „čočka“ (jako výběr v iOS pickeru). Položky pod ní projíždějí a jejich část pod čočkou
// je bílá, takže barva ani jas nikdy neskočí. Pohyb vede pružina: drží rychlost prstu, švih promítne dopředu
// (apple-design: velocity handoff + momentum projection), na konci gumový odpor. Chat je obyčejná položka, nesvítí.
const R = 560, GAP = 74, STEP = GAP / R; // poloměr oblouku, rozestup položek po oblouku (px), úhel mezi nimi (rad)
const D = { el: null, items: [], cur: 0, pos: 0, v: 0, target: 0, open: false, drag: null, raf: 0, last: 0, k: 0, c: 0, arrive: null, nodes: new Map() };
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const wheelItems = () => order().map(item).filter(Boolean);
const countOf = n => (n.id === 'chat' ? unread() : n.count?.() || 0);
function build() {
  const el = document.createElement('div'); el.id = 'dock'; el.className = 'wheel-root';
  el.innerHTML = `<div class="wheel-back" data-wb></div><div class="wheel"><div class="wheel-grab" data-grab aria-hidden="true"></div>
    <div class="wheel-o"><span class="wheel-disc" data-wd aria-hidden="true"></span></div>
    <div class="wheel-track"><div class="wheel-o" data-base role="tablist" aria-label="Rychlá navigace"></div></div>
    <div class="wheel-o"><span class="wheel-lens-bg" data-lens></span><div class="wheel-lens" data-lens aria-hidden="true"><div class="wheel-lens-o" data-copies></div></div></div>
    <div class="wheel-o wheel-nums" data-nums aria-hidden="true"></div>
  </div><button type="button" class="wheel-edit" data-wedit>${icon('grid', 14)}Upravit kolečko</button>`;
  document.body.append(el); D.el = el;
  el.addEventListener('pointerdown', down); el.addEventListener('contextmenu', e => e.preventDefault());
}
// Položky se nikdy nepřekreslují celé: podle id se jen doplní, odeberou nebo změní obsah (žádné probliknutí při navigaci).
function sync() {
  if (!D.el) build();
  const base = D.el.querySelector('[data-base]'), copies = D.el.querySelector('[data-copies]'), nums = D.el.querySelector('[data-nums]'), seen = new Set();
  D.items.forEach((n, i) => {
    const c = countOf(n), dot = !c && n.dot?.(), key = `${n.icon}|${n.label}|${c}|${dot ? 1 : 0}`;
    let e = D.nodes.get(n.id);
    if (!e) {
      e = { b: document.createElement('button'), c: document.createElement('span'), n: document.createElement('span') };
      e.b.type = 'button'; e.b.className = n.id === 'chat' ? 'wi is-main' : 'wi'; e.b.setAttribute('role', 'tab'); e.c.className = 'wc'; e.n.className = 'wn';
      base.append(e.b); copies.append(e.c); nums.append(e.n); D.nodes.set(n.id, e);
    }
    if (e.key !== key) {
      e.key = key;
      const extra = `${badge(c)}${dot ? '<i class="dk-dot"></i>' : ''}`;
      // Odznak je ve vlastní vrstvě NAD čočkou: neořízne ho výřez čočky a nic ho nepřekryje (Jakub 18. 12.).
      e.b.innerHTML = `<span class="wi-ic">${icon(n.icon, 22)}</span><span class="wi-l">${esc(short(n.label))}</span>`;
      e.c.innerHTML = icon(n.icon, 22);
      e.n.innerHTML = extra;
      e.b.setAttribute('aria-label', `${n.label}${c ? ', ' + c : ''}`);
    }
    e.i = i; e.b.dataset.wi = i; seen.add(n.id);
    const cur = i === D.cur, vedle = Math.abs(i - D.cur) === 1; for (const x of [e.b, e.n]) { x.classList.toggle('is-cur', cur); x.classList.toggle('is-side', vedle); } e.b.setAttribute('aria-selected', String(cur));
  });
  for (const [id, e] of D.nodes) if (!seen.has(id)) { e.b.remove(); e.c.remove(); e.n.remove(); D.nodes.delete(id); }
  place();
}
// Jen transformace (kompozitor), žádné překreslení. Spodní vrstva i bílá kopie v čočce mají stejnou pozici.
function place() {
  for (const e of D.nodes.values()) {
    const d = e.i - D.pos, a = d * STEP, x = R * Math.sin(a), y = R * (1 - Math.cos(a)), s = 1 - 0.1 * Math.min(1, Math.abs(d));
    e.b.style.transform = e.c.style.transform = e.n.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${s.toFixed(3)})`;
  }
}
// Pružina podle Apple (response = jak rychle, damping 1 = bez zákmitu; po švihu 0,85 = lehký dojezd).
function springTo(target, { velocity = D.v, damping = 1, response = 0.36, arrive = null } = {}) {
  D.target = target; D.v = velocity; D.arrive = arrive;
  const w = (2 * Math.PI) / response; D.k = w * w; D.c = 2 * damping * w;
  if (still()) { D.pos = target; D.v = 0; place(); const f = D.arrive; D.arrive = null; return f?.(); }
  if (!D.raf) { D.last = performance.now(); D.raf = requestAnimationFrame(tick); }
}
function tick(now) {
  const dt = Math.min(0.034, (now - D.last) / 1000); D.last = now;
  for (let s = 0, h = dt / 4; s < 4; s++) { D.v += (-D.k * (D.pos - D.target) - D.c * D.v) * h; D.pos += D.v * h; }
  const gap = Math.abs(D.pos - D.target);
  if (D.arrive && gap < 0.12) { const f = D.arrive; D.arrive = null; f(); } // vybrat už při dojezdu, ne až po úplném zastavení
  if (gap < 0.002 && Math.abs(D.v) < 0.02) { D.pos = D.target; D.v = 0; D.raf = 0; place(); return; }
  place(); D.raf = requestAnimationFrame(tick);
}
const stop = () => { if (D.raf) cancelAnimationFrame(D.raf); D.raf = 0; };
function setOpen(v) {
  D.open = v;
  if (!D.el) return;
  D.el.classList.toggle('is-open', v);
  if (!v && !D.drag && Math.round(D.target) !== D.cur && !D.arrive) springTo(D.cur);
}
// Výběr položky: kolečko dojede, zavře se a pak se otevře stránka (akce jako Hlasovka stránku nemění).
function commit(i, opts = {}) {
  i = Math.max(0, Math.min(D.items.length - 1, i));
  const n = D.items[i];
  springTo(i, { ...opts, arrive: () => {
    navigator.vibrate?.(8);
    if (n.run) { setOpen(false); springTo(D.cur); setTimeout(() => n.run(), 120); return; }
    D.cur = i; sync(); setOpen(false);
    setTimeout(() => { if (location.hash !== '#/' + n.id) location.hash = '#/' + n.id; }, 60);
  } });
}
const rubber = (o, dim = 2.2) => (o * dim * 0.55) / (dim + 0.55 * Math.abs(o)); // gumový konec (v položkách)
let lpT = 0;
function down(e) {
  const t = e.target;
  if (t.closest('[data-wedit]')) return openEditor(true);
  if (t.closest('[data-wb]')) { e.preventDefault(); return setOpen(false); }
  const onLens = !!t.closest('[data-lens]'), item = t.closest('[data-wi]');
  // Točit jde odkudkoli z celé spodní lišty, ne jen ze středu (Jakub 18. 12.).
  if (!onLens && !item && !t.closest('[data-grab]') && !(D.open && t.closest('[data-wd]'))) return;
  e.preventDefault(); stop();
  D.drag = { x: e.clientX, y: e.clientY, pos: D.pos, moved: false, onLens, item, hist: [[performance.now(), D.pos]] };
  try { D.el.setPointerCapture(e.pointerId); } catch { /* */ }
  clearTimeout(lpT); lpT = setTimeout(() => { if (D.drag && !D.drag.moved) { D.drag = null; navigator.vibrate?.(15); openEditor(true); } }, 550);
  D.el.addEventListener('pointermove', move); D.el.addEventListener('pointerup', up); D.el.addEventListener('pointercancel', up);
}
function move(e) {
  const g = D.drag; if (!g) return;
  const dx = e.clientX - g.x, dy = e.clientY - g.y;
  if (!g.moved) {
    if (!D.open && dy < -14 && Math.abs(dy) > Math.abs(dx)) { clearTimeout(lpT); g.moved = 'up'; setOpen(true); return; } // tah nahoru = jen otevřít
    if (Math.abs(dx) < 8) return;
    g.moved = true; g.x = e.clientX; clearTimeout(lpT); D.el.classList.add('is-drag'); setOpen(true); return; // od teď 1:1 s prstem
  }
  if (g.moved === 'up') return;
  const max = D.items.length - 1;
  let p = g.pos - dx / GAP;
  if (p < 0) p = -rubber(-p); else if (p > max) p = max + rubber(p - max);
  D.pos = p; D.v = 0; place();
  const now = performance.now(); g.hist.push([now, p]); while (g.hist.length > 2 && now - g.hist[0][0] > 90) g.hist.shift();
  const near = Math.round(p); if (near !== g.near) { g.near = near; navigator.vibrate?.(3); }
}
function up() {
  const g = D.drag; clearTimeout(lpT);
  D.el.removeEventListener('pointermove', move); D.el.removeEventListener('pointerup', up); D.el.removeEventListener('pointercancel', up);
  D.drag = null; D.el.classList.remove('is-drag'); if (!g) return;
  if (g.moved === 'up') return;
  if (g.moved) {
    const [t0, p0] = g.hist[0], [t1, p1] = g.hist[g.hist.length - 1];
    const v = t1 > t0 ? ((p1 - p0) / (t1 - t0)) * 1000 : 0; // položky za sekundu
    const proj = D.pos + (v / 1000) * 0.99 / (1 - 0.99); // Apple project() s rychlejším dojezdem (0,99), ať švih nepřeletí celé kolo
    return commit(Math.round(proj), { velocity: v, damping: Math.abs(v) > 3 ? 0.85 : 1 });
  }
  if (g.item) return commit(Number(g.item.dataset.wi)); // sousední ikona je vidět i v klidu: jedno ťuknutí a stránka se otevře
  if (!D.open) return setOpen(true); // klepnutí na čočku = otevřít
  if (g.onLens) return commit(Math.round(D.pos));
  setOpen(false);
}
addEventListener('keydown', e => { if (e.key === 'Escape' && D.open) setOpen(false); });
addEventListener('hashchange', () => { if (D.open && !D.drag && !D.arrive) setOpen(false); });

// Spodní kolečko. ALL = položky menu ({id,label,icon,count,dot}). Kreslí se mimo #app, aby ho překreslení stránky nerušilo.
export function tabbarHtml(r, ALL) {
  all = ALL; syncFromProfile(); D.route = r.id;
  refresh();
  return '';
}
// Kde kolečko odpočívá: na otevřené stránce, když v něm je, jinak na Chatu (Jakub 18. 12.).
const restOf = list => { const i = list.findIndex(n => n.id === D.route); return i >= 0 ? i : Math.max(0, list.findIndex(n => n.id === 'chat')); };
function refresh() {
  const prev = D.items.map(n => n.id).join(), list = wheelItems();
  if (prev && prev !== list.map(n => n.id).join()) { // seznam se změnil: přepočítat pozici, ať nic neskočí
    const shift = i => { const id = D.items[i]?.id, j = list.findIndex(n => n.id === id); return j < 0 ? restOf(list) : j; };
    const pi = Math.round(D.pos); D.pos += shift(pi) - pi; D.target = shift(Math.round(D.target)); D.cur = shift(D.cur);
  }
  D.items = list;
  const i = restOf(list);
  if (!D.drag && !D.open && !D.arrive && i !== D.cur) { D.cur = i; if (D.el) springTo(i); else { D.pos = D.target = i; } }
  queueMicrotask(sync);
}

// Menu: celé menu po skupinách jako dlaždice + úprava widgetů.
export function moreHtml(NAV, navItem, cur) {
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <aside class="drawer more-sheet" role="dialog" aria-modal="true" aria-label="Menu" data-el="menu" data-layer>
    <div class="drawer-head"><h2 class="grow">Menu</h2>
      <button type="button" class="btn btn-sm" data-act="zkratky-edit">${icon('grid', 16)}Upravit kolečko</button>
      <button type="button" class="btn btn-icon btn-quiet" data-act="modal-cancel" aria-label="Zavřít" data-autofocus>${icon('x')}</button></div>
    <div class="drawer-body">
      <div class="more-grid more-top"><a class="nav-item" href="#/dnes" ${cur === 'dnes' ? 'aria-current="page"' : ''}>${icon('sun')}<span>Dnes</span></a><a class="nav-item" href="#/chat" ${cur === 'chat' ? 'aria-current="page"' : ''}>${icon('chat')}<span>Chat</span></a></div>
      ${NAV.map(g => ({ ...g, items: g.items.filter(n => !n.hidden && n.id !== 'chat') })).filter(g => g.items.length).map(g => `<div class="nav-group more-group"><div class="nav-label">${esc(g.group)}</div><div class="more-grid">${g.items.map(n => navItem(n, cur)).join('')}</div></div>`).join('')}
    </div>
  </aside>`;
}

// Menu jako hlavní stránka #/menu: v kolečku zůstane vybrané Menu.
export function menuScreen(NAV, navItem) {
  return {
    title: () => 'Menu',
    render: () => `<div class="page menu-page" data-el="menu">
      <header class="page-head menu-head"><div class="titles"><h1>Menu</h1></div><div class="actions"><button type="button" class="btn btn-sm" data-act="zkratky-edit">${icon('grid', 16)}Upravit kolečko</button></div></header>
      <div class="more-grid more-top"><a class="nav-item" href="#/dnes">${icon('sun')}<span>Dnes</span></a><a class="nav-item" href="#/chat">${icon('chat')}<span>Chat</span></a></div>
      ${NAV.map(g => ({ ...g, items: g.items.filter(n => !n.hidden && n.id !== 'chat') })).filter(g => g.items.length).map(g => `<section class="nav-group more-group"><div class="nav-label">${esc(g.group)}</div><div class="more-grid">${g.items.map(n => navItem(n, '')).join('')}</div></section>`).join('')}
    </div>`,
  };
}

// ---------- úprava kolečka (Jakub 18. 12.) ----------
// Vlastní panel mimo překreslování aplikace: při přidání, odebrání ani přesunu se znovu nevysouvá.
// Nahoře řada = kolečko v pořadí, položky se chytí a přetáhnou (i Chat a Menu), − odebere. Dole dlaždice k přidání.
// Každá změna se hned uloží a kolečko pod panelem se rovnou přestaví.
const E = { el: null, list: [], nodes: new Map(), drag: null, w: 0 };
const arcY = (cx, W) => { const t = (cx - W / 2) / (W / 2); return 16 * t * t; }; // stejný mírný oblouk jako kolečko
function openEditor(fromWheel) {
  if (E.el) return;
  if (fromWheel === true && D.open) setOpen(false);
  E.list = order(); E.nodes = new Map();
  const el = document.createElement('div'); el.className = 'wed-root';
  el.innerHTML = `<div class="wed-back"></div>
  <section class="wed" role="dialog" aria-modal="true" aria-labelledby="wed-t" data-el="upravit-kolecko">
    <header class="wed-head"><h2 id="wed-t">Kolečko</h2><button type="button" class="btn btn-icon btn-quiet" data-wx aria-label="Zavřít">${icon('x')}</button></header>
    <p class="wed-hint">Ikonu chyťte a přesuňte.</p>
    <div class="wed-row" data-row></div>
    <p class="wed-msg" data-msg aria-live="polite"></p>
    <h3 class="wed-sub">Přidat do kolečka</h3>
    <div class="wed-grid" data-grid>${pool().map(n => `<button type="button" class="wed-tile" data-add="${esc(n.id)}" aria-pressed="false"><span class="wed-ic">${icon(n.icon, 22)}<i class="wed-ok">${icon('check', 12)}</i></span><span class="wed-l">${esc(short(n.label))}</span></button>`).join('')}</div>
    <footer class="wed-foot"><button type="button" class="btn btn-quiet" data-wreset>Výchozí</button><button type="button" class="btn btn-primary" data-wx>Hotovo</button></footer>
  </section>`;
  document.body.append(el); E.el = el;
  el.addEventListener('click', edClick);
  el.querySelector('[data-row]').addEventListener('pointerdown', edDown);
  el.querySelector('[data-row]').addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('keydown', edKey); addEventListener('resize', edLayout);
  edRender(true);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-in')));
}
function edClose() {
  const el = E.el; if (!el) return;
  E.el = null; removeEventListener('keydown', edKey); removeEventListener('resize', edLayout);
  el.classList.remove('is-in'); el.classList.add('is-out');
  setTimeout(() => el.remove(), still() ? 0 : 320);
}
const edKey = e => { if (e.key === 'Escape') edClose(); };
function edCommit() { save(E.list); refresh(); edRender(); }
function edRender(first) {
  const row = E.el.querySelector('[data-row]');
  const seen = new Set(E.list);
  E.list.forEach(id => {
    if (E.nodes.has(id)) return;
    const n = item(id); if (!n) return;
    const d = document.createElement('div');
    d.className = `wed-it${id === 'chat' ? ' is-main' : ''}${first ? '' : ' is-new'}`; d.dataset.id = id;
    d.innerHTML = `<span class="wed-ic">${icon(n.icon, 22)}</span><span class="wed-l">${esc(short(n.label))}</span>${FIXED.has(id) ? '' : `<button type="button" class="wed-x" data-rm="${esc(id)}" aria-label="Odebrat ${esc(n.label)}">${icon('minus', 12)}</button>`}`;
    row.append(d); E.nodes.set(id, d);
  });
  for (const [id, d] of E.nodes) if (!seen.has(id)) { E.nodes.delete(id); d.classList.add('is-gone'); setTimeout(() => d.remove(), 220); }
  edLayout();
  requestAnimationFrame(() => row.querySelectorAll('.is-new').forEach(d => d.classList.remove('is-new')));
  const full = E.list.filter(id => !FIXED.has(id)).length >= MAX;
  E.el.querySelectorAll('[data-add]').forEach(b => { const on = E.list.includes(b.dataset.add); b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); b.classList.toggle('is-full', full && !on); });
}
function edLayout() {
  if (!E.el) return;
  const row = E.el.querySelector('[data-row]'), W = row.clientWidth, n = E.list.length; E.w = W / n;
  E.cw = Math.min(64, Math.floor(E.w)); row.style.setProperty('--cw', E.cw + 'px'); // položky se nikdy nepřekrývají (iPhone SE)
  E.list.forEach((id, i) => {
    const d = E.nodes.get(id); if (!d || (E.drag && E.drag.id === id)) return;
    const cx = E.w * (i + 0.5); d.style.transform = `translate3d(${(cx - E.cw / 2).toFixed(1)}px,${arcY(cx, W).toFixed(1)}px,0)`;
  });
}
function edClick(e) {
  const t = e.target;
  if (t.closest('[data-wx]')) return edClose();
  if (t.closest('[data-wreset]')) { E.list = [...DEFAULT].filter(id => FIXED.has(id) || find(id)); return edCommit(); }
  const rm = t.closest('[data-rm]');
  if (rm) { E.list = E.list.filter(id => id !== rm.dataset.rm); msg(''); return edCommit(); }
  const add = t.closest('[data-add]');
  if (add) {
    const id = add.dataset.add;
    if (E.list.includes(id)) { E.list = E.list.filter(x => x !== id); msg(''); return edCommit(); }
    if (E.list.filter(x => !FIXED.has(x)).length >= MAX) { msg('Kolečko je plné, nejdřív jednu ikonu odeberte.'); return shake(); }
    const m = E.list.indexOf('menu'); if (m === E.list.length - 1) E.list.splice(m, 0, id); else E.list.push(id);
    msg(''); return edCommit();
  }
}
const msg = t => { const m = E.el?.querySelector('[data-msg]'); if (m) m.textContent = t; };
const shake = () => { const r = E.el.querySelector('[data-row]'); r.classList.remove('is-shake'); void r.offsetWidth; r.classList.add('is-shake'); navigator.vibrate?.([10, 40, 10]); };
// Přetažení: položka jede s prstem po oblouku, ostatní uhýbají; po puštění dosedne na místo.
function edDown(e) {
  const d = e.target.closest('.wed-it'); if (!d || e.target.closest('[data-rm]')) return;
  e.preventDefault();
  const row = E.el.querySelector('[data-row]'), r = row.getBoundingClientRect();
  const i = E.list.indexOf(d.dataset.id);
  E.drag = { id: d.dataset.id, d, x0: e.clientX, cx0: E.w * (i + 0.5), left: r.left, W: r.width, moved: false };
  d.classList.add('is-lift'); navigator.vibrate?.(6);
  try { row.setPointerCapture(e.pointerId); } catch { /* */ }
  row.addEventListener('pointermove', edMove); row.addEventListener('pointerup', edUp); row.addEventListener('pointercancel', edUp);
}
function edMove(e) {
  const g = E.drag; if (!g) return;
  const dx = e.clientX - g.x0; if (!g.moved && Math.abs(dx) < 4) return; g.moved = true;
  const cx = Math.max(E.w / 2, Math.min(g.W - E.w / 2, g.cx0 + dx));
  g.d.style.transform = `translate3d(${(cx - E.cw / 2).toFixed(1)}px,${(arcY(cx, g.W) - 6).toFixed(1)}px,0) scale(1.14)`;
  const to = Math.max(0, Math.min(E.list.length - 1, Math.floor(cx / E.w))), from = E.list.indexOf(g.id);
  if (to !== from) { E.list.splice(from, 1); E.list.splice(to, 0, g.id); edLayout(); navigator.vibrate?.(4); }
}
function edUp() {
  const g = E.drag, row = E.el?.querySelector('[data-row]'); E.drag = null;
  if (row) { row.removeEventListener('pointermove', edMove); row.removeEventListener('pointerup', edUp); row.removeEventListener('pointercancel', edUp); }
  if (!g) return;
  g.d.classList.remove('is-lift'); edLayout();
  if (g.moved) { save(E.list); refresh(); }
}

export const act = {
  'zkratky-edit': openEditor,
  'dock-run': el => find(el.dataset.arg)?.run?.(),
};

// Vždy čerstvá verze: GitHub Pages drží soubory ~10 min v cache, takže telefon po nasazení ukazoval starý admin.
// Když je na serveru novější nasazení (Last-Modified index.html) než to, co běží, stáhnou se soubory znovu a stránka se jednou obnoví.
// Rozepsaný text, otevřené okno nebo běžící akce: obnovení počká, až se člověk k adminu příště vrátí a nic rozdělaného nebude.
let ceka = false;
const rozdelano = () => !!document.querySelector('textarea:focus, input:focus, [contenteditable]:focus, .chat-comp.is-rec, #layer > *, .wed-root, [aria-busy="true"]') || [...document.querySelectorAll('#app textarea, #app [contenteditable="true"]')].some(e => (e.value ?? e.textContent).trim());
async function fresh() {
  if (/^(localhost|127\.)/.test(location.hostname) || location.protocol === 'file:') return;
  try {
    const lm = r => Date.parse(r.headers.get('last-modified') || '') || 0;
    const [srv, cur] = await Promise.all([fetch('index.html', { cache: 'no-store' }), fetch('js/main.js')]);
    const s = lm(srv), c = lm(cur);
    if (!s || !c || s <= c || localStorage.getItem('atelier.fresh') === String(s)) return;
    localStorage.setItem('atelier.fresh', String(s));
    const own = performance.getEntriesByType('resource').map(x => x.name).filter(u => u.startsWith(location.origin));
    await Promise.all([...new Set([...own, location.href.split('#')[0]])].map(u => fetch(u, { cache: 'reload' }).catch(() => 0)));
    if (rozdelano()) ceka = true; else location.reload();
  } catch { /* offline: nic */ }
}
let hidAt = Date.now();
setTimeout(fresh, 1500);
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') hidAt = Date.now(); else if (Date.now() - hidAt > 60_000) { if (ceka && !rozdelano()) location.reload(); else fresh(); } });
