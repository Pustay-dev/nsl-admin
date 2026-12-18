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

const KEY = 'atelier.zkratky', MAX = 3;
const DEFAULT = ['tisk', 'varka', 'inbox'];
const SKIP = new Set(['chat', 'dnes']); // Chat je vždycky uprostřed, Dnes = klik na logo
// Akce, které nejsou stránka: dají se dát do polokruhu stejně jako stránky.
const ACTIONS = [
  { id: 'a:hlasovka', label: 'Hlasovka', icon: 'mic', run: () => import('./screens/chat.js').then(m => m.quickVoice()) },
  { id: 'a:hledat', label: 'Hledat', icon: 'search', run: () => set({ modal: { type: 'palette', q: '', sel: 0 } }) },
  { id: 'dnes', label: 'Dnes', icon: 'sun' },
];
const TONES = ['t-peach', 't-mint', 't-sky', 't-lilac', 't-sun'];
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

function widget(id, cur, pos) {
  const n = find(id);
  if (!n) return `<button type="button" class="dk dk-${pos}" data-act="zkratky-edit" aria-label="Přidat widget"><span class="dk-ic ed-empty">${icon('plus', 20)}</span><span class="dk-l">Přidat</span></button>`;
  const c = n.count?.() || 0, dot = !c && n.dot?.();
  const inner = `<span class="dk-ic ${tone(n.id)}">${icon(n.icon, 22)}${badge(c)}${dot ? '<i class="dk-dot"></i>' : ''}</span><span class="dk-l">${esc(short(n.label))}</span>`;
  return n.run ? `<button type="button" class="dk dk-${pos}" data-act="dock-run" data-arg="${esc(n.id)}" data-el="widget-${esc(n.id)}">${inner}</button>`
    : `<a class="dk dk-${pos}" href="#/${n.id}" data-el="widget-${esc(n.id)}" ${cur === n.id ? 'aria-current="page"' : ''}>${inner}</a>`;
}

// Spodní polokruh. ALL = položky menu ({id,label,icon,count,dot}).
export function tabbarHtml(r, ALL) {
  all = ALL; syncFromProfile();
  const w = shortcuts(), u = unread(), inDock = r.id === 'chat' || w.includes(r.id);
  return `<nav class="tabbar dock" aria-label="Rychlé akce" data-el="spodni-polokruh" data-longpress="zkratky">
    <span class="dock-arc" aria-hidden="true"></span>
    ${widget(w[0], r.id, 1)}${widget(w[1], r.id, 2)}
    <a class="dk-chat" href="#/chat" data-el="widget-chat" ${r.id === 'chat' ? 'aria-current="page"' : ''} aria-label="Chat${u ? ', ' + u + ' nepřečtených' : ''}"><span class="dk-chat-in">${icon('chat', 28)}${badge(u)}</span><span class="dk-l">Chat</span></a>
    ${widget(w[2], r.id, 3)}
    <button type="button" class="dk dk-4" data-act="more" data-el="widget-menu" ${!inDock && r.id !== 'dnes' ? 'aria-current="page"' : ''}><span class="dk-ic t-ink">${icon('menu', 22)}</span><span class="dk-l">Menu</span></button>
  </nav>`;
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

// Úprava: nahoře náhled polokruhu (klepnutím widget odeberete), dole dlaždice (klepnutím přidáte).
function editorHtml() {
  const sel = ui.modal.sel;
  const slot = i => { const n = find(sel[i]); return n ? `<button type="button" class="ed-slot is-full" data-act="zkratky-toggle" data-arg="${esc(n.id)}" aria-label="Odebrat ${esc(n.label)}"><span class="dk-ic ${tone(n.id)}">${icon(n.icon, 22)}<i class="ed-x">${icon('x', 12)}</i></span><span class="dk-l">${esc(short(n.label))}</span></button>`
    : `<span class="ed-slot"><span class="dk-ic ed-empty">${icon('plus', 20)}</span><span class="dk-l muted">volné</span></span>`; };
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <aside class="drawer more-sheet zk-sheet" role="dialog" aria-modal="true" aria-labelledby="zk-t" data-el="upravit-widgety" data-layer>
    <div class="drawer-head"><div class="grow"><h2 id="zk-t">Widgety dole</h2><p class="muted small">Klepnutím přidáte nebo odeberete. Chat a Menu jsou tam vždycky.</p></div>
      <button type="button" class="btn btn-icon btn-quiet" data-act="modal-cancel" aria-label="Zavřít">${icon('x')}</button></div>
    <div class="drawer-body">
      <div class="ed-preview">${slot(0)}${slot(1)}<span class="ed-slot ed-fixed"><span class="dk-chat-in">${icon('chat', 24)}</span><span class="dk-l">Chat</span></span>${slot(2)}<span class="ed-slot ed-fixed"><span class="dk-ic t-ink">${icon('menu', 20)}</span><span class="dk-l">Menu</span></span></div>
      <div class="ed-grid">${pool().map(n => { const on = sel.includes(n.id), c = n.count?.() || 0;
        return `<button type="button" class="ed-tile${on ? ' is-on' : ''}" data-act="zkratky-toggle" data-arg="${esc(n.id)}" aria-pressed="${on}"><span class="dk-ic ${tone(n.id)}">${icon(n.icon, 22)}${badge(c)}</span><span class="dk-l">${esc(short(n.label))}</span>${on ? `<i class="ed-check">${icon('check', 12)}</i>` : ''}</button>`; }).join('')}</div>
    </div>
    <div class="zk-foot"><button type="button" class="btn btn-quiet" data-act="zkratky-reset">Výchozí</button><button type="button" class="btn btn-primary" data-act="zkratky-save">Hotovo</button></div>
  </aside>`;
}
const openEditor = () => set({ modal: { type: 'zkratky', sel: shortcuts(), html: editorHtml } });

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

// Podržení polokruhu otevře úpravu widgetů (jako na ploše telefonu).
let lp = 0, lpFired = false;
document.addEventListener('pointerdown', e => {
  if (!e.target.closest?.('[data-longpress="zkratky"]')) return;
  lpFired = false; clearTimeout(lp);
  lp = setTimeout(() => { lpFired = true; navigator.vibrate?.(15); openEditor(); }, 550);
});
for (const t of ['pointerup', 'pointercancel', 'pointerleave', 'scroll']) document.addEventListener(t, () => clearTimeout(lp), true);
document.addEventListener('click', e => { if (lpFired && e.target.closest?.('[data-longpress="zkratky"]')) { e.preventDefault(); e.stopImmediatePropagation(); lpFired = false; } }, true);
document.addEventListener('contextmenu', e => { if (e.target.closest?.('[data-longpress="zkratky"]')) e.preventDefault(); });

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
