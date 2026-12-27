// Výměna obsahu, která nezahodí rozdělanou práci: pole, do kterého se právě píše, zůstává v dokumentu (text, kurzor,
// klávesnice telefonu i rozepsaná diakritika), zbytek kolem něj se vymění. Rozepsané pole, které si obrazovka sama
// nepamatuje (bez data-input), se vrátí po překreslení na pozadí. Po kliknutí nebo odeslání se nevrací nic:
// text by se mohl přenést na jinou položku.
const POLE = 'input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=hidden]),textarea,select';
const PSANE = new Set(); // pole změněná člověkem od posledního kliknutí nebo odeslání
const hodnota = el => (el.tagName === 'SELECT' ? [...el.options].findIndex(o => o.defaultSelected) + '|' + el.options.length : el.defaultValue);

document.addEventListener('input', e => { const el = e.target; if (el.matches?.(POLE) && el.dataset.input == null) PSANE.add(el); }, true);
document.addEventListener('change', e => { if (e.target.dataset?.change != null) { PSANE.delete(e.target); e.target._vraceno = false; } }, true);
// Vrácený text pole, které se ukládá až při opuštění: prohlížeč už „change“ sám nepošle.
document.addEventListener('focusout', e => { const el = e.target; if (el._vraceno) { el._vraceno = false; if (el.isConnected) el.dispatchEvent(new Event('change', { bubbles: true })); } }, true);
export const zapomen = () => PSANE.clear();

const at = (n, v) => `[${n}="${CSS.escape(v)}"]`;
// Stálé označení prvku: podle něj se po překreslení pozná totéž pole nebo tlačítko.
export function klic(el) {
  if (!el?.dataset) return '';
  const d = el.dataset, f = el.form || el.closest('form');
  if (d.k) return at('data-k', d.k);
  if (el.id) return at('id', el.id);
  const attrs = ['input', 'change', 'act', 'arg', 'f'].filter(n => d[n] != null).map(n => at('data-' + n, d[n])).join('');
  if (el.matches(POLE)) return d.input != null || d.change != null ? el.localName + attrs : el.name && f?.dataset.submit ? `form${at('data-submit', f.dataset.submit)}${f.dataset.arg != null ? at('data-arg', f.dataset.arg) : ''} ${at('name', el.name)}` : '';
  if (el.matches('a[href]')) return 'a' + at('href', el.getAttribute('href')); // odkaz v menu, záložka
  return d.act && d.arg ? el.localName + attrs : '';
}
const jedno = (root, k) => { const a = k ? root.querySelectorAll(k) : []; return a.length === 1 ? a[0] : null; };
const cesta = (el, root) => { const c = []; for (let n = el; n && n !== root; n = n.parentNode) c.unshift(n); return c; };
function atributy(a, b) {
  for (const n of a.getAttributeNames()) if (!b.hasAttribute(n)) a.removeAttribute(n);
  for (const n of b.getAttributeNames()) if (n !== 'value' && a.getAttribute(n) !== b.getAttribute(n)) a.setAttribute(n, b.getAttribute(n));
}
// a = pole s kurzorem ve staré stránce, b = totéž pole v nové. Nechá pole a jeho předky, vymění všechno kolem.
function kolem(root, next, a, b) {
  const A = cesta(a, root), B = cesta(b, next);
  if (A.length !== B.length || A.some((n, i) => n.nodeName !== B[i].nodeName)) return false;
  A.forEach((n, i) => {
    const m = B[i], pred = [], po = [];
    for (let s = m.previousSibling; s; s = s.previousSibling) pred.unshift(s);
    for (let s = m.nextSibling; s; s = s.nextSibling) po.push(s);
    while (n.previousSibling) n.previousSibling.remove();
    while (n.nextSibling) n.nextSibling.remove();
    n.before(...pred); n.after(...po); atributy(n, m);
  });
  const text = b.value, drzet = a.dataset.input == null && PSANE.has(a) && a.defaultValue === b.defaultValue, bylo = a.value;
  if (a.defaultValue !== b.defaultValue) a.defaultValue = b.defaultValue;
  const chci = drzet ? bylo : text;
  if (a.value !== chci) a.value = chci;
  return true;
}
export function vymen(root, html) {
  const a = document.activeElement, tady = a && a !== root && root.contains(a), psane = [...PSANE].filter(el => root.contains(el) && el !== a);
  const k = tady && a.matches('input,textarea') && a.matches(POLE) && jedno(root, klic(a)) === a ? klic(a) : '';
  const rozepsane = tady && PSANE.has(a) ? [...psane, a] : psane;
  for (const el of PSANE) if (!el.isConnected) PSANE.delete(el);
  if (!k && !rozepsane.length) { root.innerHTML = html; return; }
  const zpet = rozepsane.map(el => { const kk = klic(el); return jedno(root, kk) === el ? { kk, tag: el.localName, def: hodnota(el), v: el.value } : null; }).filter(Boolean);
  const t = document.createElement('template'); t.innerHTML = html;
  const b = jedno(t.content, k), drzim = !!b && b.localName === a.localName && b.type === a.type && kolem(root, t.content, a, b);
  if (!drzim) root.replaceChildren(document.importNode(t.content, true));
  for (const z of zpet) {
    const el = jedno(root, z.kk); if (!el || el === a || el.localName !== z.tag || hodnota(el) !== z.def || el.value === z.v) continue;
    el.value = z.v; PSANE.add(el); if (el.dataset.change != null) el._vraceno = true;
  }
}

// (summary s vlastním data-act řídí obrazovka sama, tomu se do toho neplete.)
// Posun uvnitř stránky (řada filtrů na telefonu, dlouhá tabulka) a rozbalené vysvětlivky přežijí překreslení téže stránky.
const POSUN = new Set();
document.addEventListener('scroll', e => { const el = e.target; if (el.nodeType === 1 && el.dataset.scroll == null && el.classList.length) POSUN.add(el); }, { capture: true, passive: true });
document.addEventListener('click', e => { const s = e.target.closest?.('summary'); if (s && !s.dataset.act && s.parentElement?.tagName === 'DETAILS') s.parentElement._sam = true; }, true);
const poradi = (root, el) => { const sel = el.localName + '.' + CSS.escape(el.classList[0] || ''); return el.classList.length ? [sel, [...root.querySelectorAll(sel)].indexOf(el)] : null; };
export function zapamatuj(root) {
  const posun = [], otevrene = [];
  for (const el of POSUN) { if (!el.isConnected) { POSUN.delete(el); continue; } if (root.contains(el) && (el.scrollLeft || el.scrollTop)) posun.push([...poradi(root, el), el.scrollLeft, el.scrollTop]); }
  root.querySelectorAll('details').forEach((d, i) => { if (d._sam) otevrene.push([i, d.querySelector('summary')?.textContent, d.open]); });
  return () => {
    for (const [sel, i, x, y] of posun) { const el = root.querySelectorAll(sel)[i]; if (el) { if (el.scrollLeft !== x) el.scrollLeft = x; if (el.scrollTop !== y) el.scrollTop = y; } }
    if (otevrene.length) { const ds = root.querySelectorAll('details'); for (const [i, text, open] of otevrene) if (ds[i]?.querySelector('summary')?.textContent === text) { ds[i].open = open; ds[i]._sam = true; } }
  };
}
