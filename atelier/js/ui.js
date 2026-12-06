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
export function set(patch) { Object.assign(ui, patch); subs.forEach(fn => fn()); }
export const refresh = () => subs.forEach(fn => fn());

// ---------- toasts ----------
let tid = 0;
export function toast(msg, { undo = false, tone = '', ico = 'check', ms = 5200 } = {}) {
  const id = ++tid;
  ui.toasts = [{ id, msg, undo, tone, ico, mark: store.historySize() }]; // one at a time: undo always reverts exactly what the toast names
  renderToasts();
  setTimeout(() => dismiss(id), ms);
  return id;
}
export function dismiss(id) { ui.toasts = ui.toasts.filter(t => t.id !== id); renderToasts(); }
export function renderToasts() {
  const el = document.getElementById('toasts');
  if (!el) return;
  el.innerHTML = ui.toasts.map(t => `<div class="toast ${t.tone}" data-el="toast">${icon(t.ico, 18)}<span class="msg">${esc(t.msg)}</span>
    ${t.undo && t.mark === store.historySize() ? `<button type="button" class="btn btn-sm" data-act="toast-undo" data-arg="${t.id}">${icon('undo', 16)}Zpět</button>` : ''}
    <button type="button" class="btn btn-sm btn-icon" data-act="toast-close" data-arg="${t.id}" aria-label="Zavřít oznámení">${icon('x', 16)}</button></div>`).join('');
}
export function undoToast(id) {
  const t = ui.toasts.find(x => x.id === Number(id));
  dismiss(Number(id));
  if (t && t.mark === store.historySize() && store.undo()) toast('Vráceno zpět', { ico: 'undo', ms: 2600 });
}

// ---------- confirm ----------
let pending = null;
export function confirm({ title, body = '', ok = 'Potvrdit', cancel = 'Zrušit', tone = 'primary', el = 'potvrzeni' }) {
  return new Promise(res => { pending = res; set({ modal: { type: 'confirm', title, body, ok, cancel, tone, el } }); });
}
export function settle(v) { const p = pending; pending = null; set({ modal: null }); p?.(v); }

export const confirmHtml = m => `<div class="layer-back" data-act="modal-cancel"></div>
  <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dlg-t" data-el="${esc(m.el)}" data-layer>
    <h2 id="dlg-t">${esc(m.title)}</h2><div class="body">${m.body}</div>
    <div class="foot"><button type="button" class="btn" data-act="modal-cancel">${esc(m.cancel)}</button>
      <button type="button" class="btn ${m.tone === 'danger' ? 'btn-danger' : 'btn-primary'}" data-act="modal-ok" data-autofocus>${esc(m.ok)}</button></div>
  </div>`;

// drawer shell: close goes back to the list route
export const drawer = ({ el, title, sub = '', body, foot = '', close, label }) => `<div class="layer-back" data-act="nav" data-arg="${esc(close)}"></div>
  <aside class="drawer" role="dialog" aria-modal="true" aria-label="${esc(label || title)}" data-el="${esc(el)}" data-layer>
    <div class="drawer-head"><div class="grow">${title}${sub ? `<div class="sub">${sub}</div>` : ''}</div>
      <a class="btn btn-icon btn-quiet" href="${esc(close)}" aria-label="Zavřít detail" data-autofocus>${icon('x')}</a></div>
    <div class="drawer-body">${body}</div>
    ${foot ? `<div class="drawer-foot">${foot}</div>` : ''}
  </aside>`;

export const empty = ({ art = '', title, text = '', action = '' }) => `<div class="empty">${art}<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${action}</div>`;
