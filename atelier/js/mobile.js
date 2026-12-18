// Admin na telefonu jako aplikace (Jakub 18. 12., 2. verze): dole mírný polokruh, uprostřed velký Chat,
// kolem něj 3 hravé widgety s živými čísly (hot actions) a Menu. Widgety si každý upraví sám:
// podržet polokruh, nebo Menu → Upravit widgety. Ukládá se do prohlížeče i do účtu (prefs.zkratky).
import { ui, set, toast } from './ui.js';
import { esc } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';
import { use } from './remote.js';
import { auth } from './auth.js';
import { LIVE } from './config.js';

const KEY = 'atelier.zkratky', MAX = 5;
const DEFAULT = ['tisk', 'varka', 'inbox', 'gls'];
const SKIP = new Set(['chat', 'dnes']); // Chat je vždycky uprostřed, Dnes = klik na logo
// Akce, které nejsou stránka: dají se dát do polokruhu stejně jako stránky.
const ACTIONS = [
  { id: 'a:hlasovka', label: 'Hlasovka', icon: 'mic', run: () => import('./screens/chat.js').then(m => m.quickVoice()) },
  { id: 'a:hledat', label: 'Hledat', icon: 'search', run: () => set({ modal: { type: 'palette', q: '', sel: 0 } }) },
  { id: 'dnes', label: 'Dnes', icon: 'sun' },
];
const TONES = ['t-peach']; // Jakub 18. 12.: kolečko celé v oranžové značky, žádné další barvy
let all = [];
const pool = () => [...all.filter(n => !SKIP.has(n.id) && !n.hidden), ...ACTIONS];
const find = id => pool().find(n => n.id === id);
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(v)) return v; } catch { /* nic */ } return null; };
export const shortcuts = () => (load() || DEFAULT).filter(id => find(id)).slice(0, MAX);
function save(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode */ }
  if (LIVE && data.profileSave) data.profileSave(null, null, { zkratky: list }).catch(() => { /* zůstane aspoň v tomhle prohlížeči */ });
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
const short = l => l.replace('Kontrola várky', 'Várka').replace('Fulfilment 2.0', 'Tisk').replace('Zpětná vazba', 'Recenze');
const badge = c => (c ? `<b class="dk-n">${c > 99 ? '99+' : c}</b>` : '');
const tone = id => TONES[[...id].reduce((s, ch) => s + ch.charCodeAt(0), 0) % TONES.length];

// ---------- otočné kolečko (Jakub 18. 12., 3. verze) ----------
// Zavřené: vidět je jen velká ikona vybrané stránky s textem a pod ní mírně vykukuje kolo.
// Tah do strany kolo vysune a otáčí, po puštění se přichytí na nejbližší položku a ta se otevře.
// Klepnutí na ikonu kolo vysune, klepnutí na položku ji vybere, klepnutí mimo kolo ho zase schová. Podržení = úprava.
const STEP = 36, PX = 62; // úhel mezi položkami, kolik px tahu = jedna položka
const D = { el: null, items: [], sel: 0, rot: 0, open: false, drag: null, key: '' };
function wheelItems(r) {
  const list = [{ id: 'chat', label: 'Chat', icon: 'chat' }, ...shortcuts().map(find), { id: 'menu', label: 'Menu', icon: 'menu' }];
  if (!list.some(n => n.id === r.id)) {
    const cur = all.find(n => n.id === r.id) || (r.id === 'dnes' ? { id: 'dnes', label: 'Dnes', icon: 'sun' } : null);
    if (cur) list.splice(1, 0, cur);
  }
  return list;
}
const countOf = n => (n.id === 'chat' ? unread() : n.count?.() || 0);
function itemHtml(n, i) {
  const c = countOf(n), cls = n.id === 'chat' ? 't-chat' : tone(n.id);
  return `<button type="button" class="wi ${cls}" data-wi="${i}" data-a="${i * STEP}" aria-label="${esc(n.label)}${c ? ', ' + c : ''}">${icon(n.icon, 22)}<span class="wi-l">${esc(short(n.label))}</span>${badge(c)}${!c && n.dot?.() ? '<i class="dk-dot"></i>' : ''}</button>`;
}
function paint() {
  if (!D.el) {
    D.el = document.createElement('div'); D.el.id = 'dock'; D.el.className = 'wheel-root'; document.body.append(D.el);
    D.el.addEventListener('pointerdown', down); D.el.addEventListener('contextmenu', e => e.preventDefault());
  }
  if (D.drag) return; // během tahu nic nepřekreslovat
  const html = `<div class="wheel-back" data-wb></div><div class="wheel" data-wheel><span class="wheel-disc" aria-hidden="true"></span>${D.items.map(itemHtml).join('')}</div>
    <button type="button" class="wheel-edit" data-wedit>${icon('grid', 14)}Upravit kolečko</button>`;
  if (html !== D.key) { D.el.innerHTML = html; D.key = html; }
  place(false);
}
// Rozmístí položky podle otočení: jen transformace, žádné překreslení (plynulé i na slabém telefonu).
function place(live) {
  const root = D.el; if (!root) return;
  root.classList.toggle('is-open', D.open);
  root.classList.toggle('is-drag', !!live);
  root.querySelectorAll('[data-wi]').forEach(b => {
    const ang = Number(b.dataset.a) + D.rot, sel = Math.abs(ang) < STEP / 2, far = Math.min(1, Math.abs(ang) / 95);
    b.style.transform = `rotate(${ang}deg) translateY(calc(-1 * var(--wr))) rotate(${-ang}deg) scale(${sel ? 1 : 0.86})`;
    b.classList.toggle('is-sel', sel);
    b.style.opacity = D.open ? String(Math.max(0, 1 - far * far)) : sel ? '1' : '0';
    b.style.pointerEvents = D.open || sel ? 'auto' : 'none';
  });
}
const setOpen = v => { D.open = v; place(false); };
function choose(i) {
  i = Math.max(0, Math.min(D.items.length - 1, i));
  D.rot = -i * STEP; place(false); navigator.vibrate?.(8);
  const n = D.items[i];
  setTimeout(() => {
    setOpen(false);
    if (n.run) { D.rot = -D.sel * STEP; place(false); return n.run(); }
    D.sel = i; if (location.hash !== '#/' + n.id) location.hash = '#/' + n.id;
  }, 170);
}
let lpT = 0;
function down(e) {
  const t = e.target;
  if (t.closest('[data-wedit]')) return openEditor(true);
  if (t.closest('[data-wb]')) { e.preventDefault(); D.rot = -D.sel * STEP; return setOpen(false); }
  if (!t.closest('[data-wheel]')) return;
  e.preventDefault();
  D.drag = { x: e.clientX, rot: D.rot, moved: false, item: t.closest('[data-wi]') };
  try { D.el.setPointerCapture(e.pointerId); } catch { /* */ }
  clearTimeout(lpT); lpT = setTimeout(() => { if (D.drag && !D.drag.moved) { D.drag = null; navigator.vibrate?.(15); openEditor(true); } }, 600);
  D.el.addEventListener('pointermove', move); D.el.addEventListener('pointerup', up); D.el.addEventListener('pointercancel', up);
}
function move(e) {
  const g = D.drag; if (!g) return;
  const dx = e.clientX - g.x;
  if (!g.moved && Math.abs(dx) < 6) return;
  if (!g.moved) { g.moved = true; clearTimeout(lpT); D.open = true; }
  const min = -(D.items.length - 1) * STEP;
  let r = g.rot + (dx / PX) * STEP;
  if (r > 0) r /= 3; if (r < min) r = min + (r - min) / 3; // gumový konec
  D.rot = r; place(true);
  const near = Math.round(-r / STEP); if (near !== g.near) { g.near = near; navigator.vibrate?.(4); }
}
function up() {
  const g = D.drag; clearTimeout(lpT);
  D.el.removeEventListener('pointermove', move); D.el.removeEventListener('pointerup', up); D.el.removeEventListener('pointercancel', up);
  D.drag = null; if (!g) return;
  if (g.moved) return choose(Math.round(-D.rot / STEP));
  if (!D.open) return setOpen(true); // klepnutí na ikonu = vysunout kolo
  const i = g.item ? Number(g.item.dataset.wi) : -1;
  if (i >= 0) return choose(i);
  D.rot = -D.sel * STEP; setOpen(false);
}
addEventListener('keydown', e => { if (e.key === 'Escape' && D.open) { D.rot = -D.sel * STEP; setOpen(false); } });
addEventListener('hashchange', () => { if (D.open && !D.drag) setOpen(false); });

// Spodní kolečko. ALL = položky menu ({id,label,icon,count,dot}). Kreslí se mimo #app, aby ho překreslení stránky nerušilo.
export function tabbarHtml(r, ALL) {
  all = ALL; syncFromProfile();
  D.items = wheelItems(r);
  const i = Math.max(0, D.items.findIndex(n => n.id === r.id));
  if (!D.drag && !D.open) { D.sel = i; D.rot = -i * STEP; }
  queueMicrotask(paint);
  return '';
}

// Menu: celé menu po skupinách jako dlaždice + úprava widgetů.
export function moreHtml(NAV, navItem, cur) {
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <aside class="drawer more-sheet" role="dialog" aria-modal="true" aria-label="Menu" data-el="menu" data-layer>
    <div class="drawer-head"><h2 class="grow">Menu</h2>
      <button type="button" class="btn btn-sm" data-act="zkratky-edit">${icon('grid', 16)}Upravit widgety</button>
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

// Úprava: nahoře náhled polokruhu (klepnutím widget odeberete), dole dlaždice (klepnutím přidáte).
function editorHtml() {
  const sel = ui.modal.sel;
  const slot = i => { const n = find(sel[i]); return n ? `<button type="button" class="ed-slot is-full" data-act="zkratky-toggle" data-arg="${esc(n.id)}" aria-label="Odebrat ${esc(n.label)}"><span class="dk-ic ${tone(n.id)}">${icon(n.icon, 22)}<i class="ed-x">${icon('x', 12)}</i></span><span class="dk-l">${esc(short(n.label))}</span></button>`
    : `<span class="ed-slot"><span class="dk-ic ed-empty">${icon('plus', 20)}</span><span class="dk-l muted">volné</span></span>`; };
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <aside class="drawer more-sheet zk-sheet" role="dialog" aria-modal="true" aria-labelledby="zk-t" data-el="upravit-widgety" data-layer>
    <div class="drawer-head"><div class="grow"><h2 id="zk-t">Kolečko dole</h2><p class="muted small">Klepnutím přidáte nebo odeberete. Chat a Menu jsou v kolečku vždycky.</p></div>
      <button type="button" class="btn btn-icon btn-quiet" data-act="modal-cancel" aria-label="Zavřít">${icon('x')}</button></div>
    <div class="drawer-body">
      <div class="ed-preview"><span class="ed-slot ed-fixed"><span class="dk-chat-in">${icon('chat', 20)}</span><span class="dk-l">Chat</span></span>${[0, 1, 2, 3, 4].map(slot).join('')}<span class="ed-slot ed-fixed"><span class="dk-ic t-ink">${icon('menu', 18)}</span><span class="dk-l">Menu</span></span></div>
      <div class="ed-grid">${pool().map(n => { const on = sel.includes(n.id), c = n.count?.() || 0;
        return `<button type="button" class="ed-tile${on ? ' is-on' : ''}" data-act="zkratky-toggle" data-arg="${esc(n.id)}" aria-pressed="${on}"><span class="dk-ic ${tone(n.id)}">${icon(n.icon, 22)}${badge(c)}</span><span class="dk-l">${esc(short(n.label))}</span>${on ? `<i class="ed-check">${icon('check', 12)}</i>` : ''}</button>`; }).join('')}</div>
    </div>
    <div class="zk-foot"><button type="button" class="btn btn-quiet" data-act="zkratky-reset">Výchozí</button><button type="button" class="btn btn-primary" data-act="zkratky-save">Hotovo</button></div>
  </aside>`;
}
// Bez probliknutí (Jakub 18. 12.): ztmavení pozadí se nepřehrává znovu a kolečko se zavře až pod hotovým editorem.
const openEditor = fromWheel => {
  document.body.classList.add('no-fade'); setTimeout(() => document.body.classList.remove('no-fade'), 450);
  set({ modal: { type: 'zkratky', sel: shortcuts(), html: editorHtml } });
  if (fromWheel === true) requestAnimationFrame(() => requestAnimationFrame(() => setOpen(false, true)));
};

export const act = {
  'zkratky-edit': openEditor,
  'zkratky-toggle': el => {
    const id = el.dataset.arg, s = ui.modal.sel, i = s.indexOf(id);
    if (i >= 0) s.splice(i, 1); else if (s.length < MAX) s.push(id); else { s.shift(); s.push(id); } // plno: nejstarší ustoupí, žádný mrtvý klik
    set({});
  },
  'zkratky-reset': () => { ui.modal.sel = [...DEFAULT]; set({}); },
  'zkratky-save': () => { save(ui.modal.sel.slice(0, MAX)); set({ modal: null }); toast('Widgety uložené', { ico: 'check', ms: 1800 }); },
  'dock-run': el => find(el.dataset.arg)?.run?.(),
};

// Vždy čerstvá verze: GitHub Pages drží soubory ~10 min v cache, takže telefon po nasazení ukazoval starý admin.
// Když je na serveru novější nasazení (Last-Modified index.html) než to, co běží, stáhnou se soubory znovu a stránka se jednou obnoví.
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
    if (!document.querySelector('textarea:focus, input:focus, [contenteditable]:focus') && !document.querySelector('.chat-comp.is-rec')) location.reload();
  } catch { /* offline: nic */ }
}
let hidAt = Date.now();
setTimeout(fresh, 1500);
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') hidAt = Date.now(); else if (Date.now() - hidAt > 60_000) fresh(); });
