// View state (not persisted) + small UI primitives: toasts, confirm dialog, drawer/dialog shells.
import { esc } from './format.js';
import { icon } from './icons.js';
import * as store from './store.js';

const subs = new Set();
export const ui = {
  q: {},            // search text per screen
  f: {},            // filters per screen
  modal: null,      // { type: 'confirm'|'help'|'palette'|'custom', ... }
  toasts: [],
  flash: null,      // one-shot highlight, e.g. { id: 'NK-3420' }
};
export const onUi = fn => subs.add(fn);
export function set(patch) {
  // Potvrzení nahrazené jiným oknem = „ne“. Jinak by akce, která na odpověď čeká, zůstala viset navždy (tlačítko „Odesílám…“).
  const p = pending; if (p && 'modal' in patch && patch.modal !== p.modal) { pending = null; queueMicrotask(() => p.res(false)); }
  Object.assign(ui, patch); subs.forEach(fn => fn());
}
export const refresh = () => subs.forEach(fn => fn());

// ---------- toasts ----------
let tid = 0;
export function toast(msg, { undo = false, tone = '', ico = 'check', ms = 5200 } = {}) {
  const id = ++tid;
  ui.toasts = [{ id, msg, undo, tone, ico, mark: store.historySize() }]; // one at a time: undo always reverts exactly what the toast names
  renderToasts();
  // Dlouhá nebo varovná hláška nesmí zmizet dřív, než se dá přečíst (asi 15 znaků za sekundu).
  const cist = Math.max(ms, String(msg).length > 60 || /bad|warn/.test(tone) || ico === 'alert' ? Math.min(15000, 2500 + String(msg).length * 70) : 0);
  const zmiz = () => { const t = document.querySelector('#toasts .toast'); if (ui.toasts.some(x => x.id === id) && t?.matches(':hover, :focus-within')) setTimeout(zmiz, 1500); else dismiss(id); };
  setTimeout(zmiz, cist);
  return id;
}
export function dismiss(id) { ui.toasts = ui.toasts.filter(t => t.id !== id); renderToasts(); }
export function renderToasts() {
  const el = document.getElementById('toasts');
  if (!el) return;
  const html = ui.toasts.map(t => `<div class="toast ${t.tone}" data-el="toast">${icon(t.ico, 18)}<span class="msg">${esc(t.msg)}</span>
    ${t.undo && t.mark === store.historySize() ? `<button type="button" class="btn btn-sm" data-act="toast-undo" data-arg="${t.id}">${icon('undo', 16)}Zpět</button>` : ''}
    <button type="button" class="btn btn-sm btn-icon" data-act="toast-close" data-arg="${t.id}" aria-label="Zavřít oznámení">${icon('x', 16)}</button></div>`).join('');
  if (el._html !== html) { el.innerHTML = html; el._html = html; } // stejná hláška se nekreslí znovu (neblikne, čtečka ji nečte dvakrát)
}
export function undoToast(id) {
  const t = ui.toasts.find(x => x.id === Number(id));
  dismiss(Number(id));
  if (t && t.mark === store.historySize() && store.undo()) toast('Vráceno zpět', { ico: 'undo', ms: 2600 });
}

// ---------- confirm ----------
let pending = null; // { res, modal }
// Dvojí ťuknutí: druhé dopadne na místo prvního, kde se mezitím objevilo okno, a potvrdilo by ho nepřečtené.
let tuk = null; // kde byl naposled prst nebo myš
globalThis.addEventListener?.('pointerdown', e => { tuk = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });
export const ukvapene = e => { const m = ui.modal, t = m?.tuk; return !!(t && e?.detail && e.timeStamp - m.cas < 450 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 40); }; // detail 0 = klávesnice
export function confirm({ title, body = '', ok = 'Potvrdit', cancel = 'Zrušit', tone = 'primary', el = 'potvrzeni' }) {
  return new Promise(res => { const modal = { type: 'confirm', title, body, ok, cancel, tone, el, od: Date.now(), cas: performance.now(), tuk }; set({ modal }); pending = { res, modal }; });
}
export function settle(v) { const p = pending; pending = null; set({ modal: null }); p?.res(v); }

export const confirmHtml = m => `<div class="layer-back" data-act="modal-cancel"></div>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-t" data-el="${esc(m.el)}" data-layer>
    <h2 id="dlg-t">${esc(m.title)}</h2><div class="body">${m.body}</div>
    <div class="foot"><button type="button" class="btn ${m.tone === 'danger' ? 'btn-danger' : 'btn-primary'}" data-act="modal-ok" data-autofocus>${esc(m.ok)}</button></div>
  </div>`;

// drawer shell: close goes back to the list route
export const drawer = ({ el, title, sub = '', body, foot = '', close, label, tools = '', cls = '' }) => `<div class="layer-back" data-act="nav" data-arg="${esc(close)}"></div>
  <aside class="drawer ${cls}" role="dialog" aria-modal="true" aria-label="${esc(label || title)}" data-el="${esc(el)}" data-layer>
    <div class="drawer-head"><div class="grow">${title}${sub ? `<div class="sub">${sub}</div>` : ''}</div>${tools}
      <a class="btn btn-icon btn-quiet" href="${esc(close)}" data-k="layer-x" aria-label="Zavřít detail" data-autofocus>${icon('x')}</a></div>
    <div class="drawer-body" data-scroll="${esc(el + location.hash)}">${body}</div>
    ${foot ? `<div class="drawer-foot">${foot}</div>` : ''}
  </aside>`;

export const empty = ({ art = '', title, text = '', action = '' }) => `<div class="empty">${art}<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${action}</div>`;
