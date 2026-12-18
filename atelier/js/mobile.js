// Admin na telefonu jako aplikace (Jakub 18. 12.): spodní lišta = Chat vždycky + až 3 vlastní zkratky + Další.
// Zkratky si každý nastaví sám (podržet lištu, nebo Další → Upravit zkratky). Ukládají se do prohlížeče
// a do sdíleného profilu (admin_profile_save prefs.zkratky), takže platí na telefonu i počítači.
import { ui, set, toast } from './ui.js';
import { esc } from './format.js';
import { icon } from './icons.js';
import { data } from './data/index.js';
import { use, peek } from './remote.js';
import { auth } from './auth.js';
import { LIVE } from './config.js';

const KEY = 'atelier.zkratky', MAX = 3;
const DEFAULT = ['tisk', 'varka', 'inbox'];
const SKIP = new Set(['chat', 'dnes']); // Chat je vždycky, Dnes = klik na logo
let all = [];
const load = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(v)) return v; } catch { /* nic */ } return null; };
export const shortcuts = () => (load() || DEFAULT).filter(id => all.some(n => n.id === id) && !SKIP.has(id)).slice(0, MAX);
function save(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode */ }
  if (LIVE && data.profileSave) data.profileSave(null, null, { zkratky: list }).catch(() => { /* zůstane aspoň v tomhle prohlížeči */ });
}
// Při prvním načtení převzít zkratky ze sdíleného profilu (nastavené na jiném zařízení).
let synced = false;
function syncFromProfile() {
  if (synced || !LIVE || !data.profileGet || auth.step !== 'ok') return; synced = true;
  data.profileGet().then(p => {
    const mine = (p?.team || []).find(t => t.email === p.me)?.prefs?.zkratky;
    if (Array.isArray(mine) && JSON.stringify(mine) !== JSON.stringify(load())) { try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch { /* */ } set({}); }
  }).catch(() => { synced = false; });
}

const unread = () => (data.chatUnread && auth.step === 'ok' ? use('chat-unread', data.chatUnread).data || 0 : 0);
const short = l => l.replace('Kontrola várky', 'Várka').replace('Fulfilment 2.0', 'Fulfilment').replace('Zpětná vazba', 'Recenze');

// ALL = položky menu ({id,label,icon,count}). chat musí být mezi nimi.
export function tabbarHtml(r, ALL) {
  all = ALL; syncFromProfile();
  const ids = ['chat', ...shortcuts()], inBar = ids.includes(r.id);
  const tab = id => {
    const n = ALL.find(x => x.id === id); if (!n) return '';
    const c = id === 'chat' ? unread() : n.count?.() || 0;
    return `<a class="tab" href="#/${id}" data-el="zkratka-${id}" ${r.id === id ? 'aria-current="page"' : ''}>${icon(n.icon, 22)}<span>${esc(short(n.label))}</span>${c ? `<span class="nav-count">${c > 99 ? '99+' : c}</span>` : ''}</a>`;
  };
  return `<nav class="tabbar tabbar-${ids.length + 1}" aria-label="Zkratky" data-el="spodni-navigace" data-longpress="zkratky">${ids.map(tab).join('')}
    <button type="button" class="tab" data-act="more" ${!inBar ? 'aria-current="page"' : ''}>${icon('menu', 22)}<span>Další</span></button></nav>`;
}

// „Další“: celé menu po skupinách + úprava zkratek.
export function moreHtml(NAV, navItem, cur) {
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <aside class="drawer more-sheet" role="dialog" aria-modal="true" aria-label="Celé menu" data-el="dalsi-sekce" data-layer>
    <div class="drawer-head"><h2 class="grow">Menu</h2><button type="button" class="btn btn-icon btn-quiet" data-act="modal-cancel" aria-label="Zavřít" data-autofocus>${icon('x')}</button></div>
    <div class="drawer-body">
      ${NAV.map(g => `<div class="nav-group more-group"><div class="nav-label">${esc(g.group)}</div><div class="more-grid">${g.items.filter(n => !n.hidden).map(n => navItem(n, cur)).join('')}</div></div>`).join('')}
      <div class="more-foot"><button type="button" class="btn" data-act="zkratky-edit">${icon('pin', 18)}Upravit zkratky</button>
      <button type="button" class="btn btn-quiet" data-act="palette">${icon('search', 18)}Hledat</button></div>
    </div>
  </aside>`;
}

function editorHtml() {
  const sel = ui.modal.sel;
  const opts = all.filter(n => !SKIP.has(n.id) && !n.hidden);
  return `<div class="layer-back" data-act="modal-cancel"></div>
  <aside class="drawer more-sheet zk-sheet" role="dialog" aria-modal="true" aria-labelledby="zk-t" data-el="upravit-zkratky" data-layer>
    <div class="drawer-head"><div class="grow"><h2 id="zk-t">Zkratky dole</h2><p class="muted small">Chat je tam vždycky. Vyberte až ${MAX} další (${sel.length}/${MAX}).</p></div>
      <button type="button" class="btn btn-icon btn-quiet" data-act="modal-cancel" aria-label="Zavřít">${icon('x')}</button></div>
    <div class="drawer-body"><div class="zk-list">
      ${opts.map(n => { const i = sel.indexOf(n.id), on = i >= 0, off = !on && sel.length >= MAX;
        return `<button type="button" class="zk-opt${on ? ' is-on' : ''}" data-act="zkratky-toggle" data-arg="${esc(n.id)}" aria-pressed="${on}" ${off ? 'aria-disabled="true"' : ''}>${icon(n.icon, 20)}<span class="grow">${esc(n.label)}</span><span class="zk-n">${on ? i + 1 : ''}</span></button>`; }).join('')}
    </div></div>
    <div class="foot zk-foot"><button type="button" class="btn btn-quiet" data-act="zkratky-reset">Výchozí</button><button type="button" class="btn btn-primary" data-act="zkratky-save" data-autofocus>Uložit</button></div>
  </aside>`;
}
const openEditor = () => set({ modal: { type: 'zkratky', sel: shortcuts(), html: editorHtml } });

export const act = {
  'zkratky-edit': openEditor,
  'zkratky-toggle': el => {
    const id = el.dataset.arg, s = ui.modal.sel, i = s.indexOf(id);
    if (i >= 0) s.splice(i, 1); else if (s.length < MAX) s.push(id); else return toast(`Víc než ${MAX} zkratky se nevejdou. Nejdřív jednu odeberte.`, { ico: 'alert', ms: 2600 });
    set({});
  },
  'zkratky-reset': () => { ui.modal.sel = [...DEFAULT]; set({}); },
  'zkratky-save': () => { save(ui.modal.sel.slice(0, MAX)); set({ modal: null }); toast('Zkratky uložené', { ico: 'check', ms: 1800 }); },
};

// Podržení spodní lišty otevře úpravu zkratek (jako v aplikacích).
let lp = 0, lpFired = false;
document.addEventListener('pointerdown', e => {
  if (!e.target.closest?.('[data-longpress="zkratky"]')) return;
  lpFired = false; clearTimeout(lp);
  lp = setTimeout(() => { lpFired = true; navigator.vibrate?.(15); openEditor(); }, 550);
});
for (const t of ['pointerup', 'pointercancel', 'pointerleave', 'scroll']) document.addEventListener(t, () => clearTimeout(lp), true);
document.addEventListener('click', e => { if (lpFired && e.target.closest?.('[data-longpress="zkratky"]')) { e.preventDefault(); e.stopImmediatePropagation(); lpFired = false; } }, true);
document.addEventListener('contextmenu', e => { if (e.target.closest?.('[data-longpress="zkratky"]')) e.preventDefault(); });
