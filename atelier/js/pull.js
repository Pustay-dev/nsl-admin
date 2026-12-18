// Stažení dolů obnoví obrazovku (telefon, Jakub 18. 12.: méně tlačítek). Nahrazuje tlačítka „Obnovit“:
// po puštění klikne na obnovovací akci obrazovky (data-act končící na -reload). Indikátor jede jen transformací.
import { icon } from './icons.js';

const PHONE = () => matchMedia('(max-width: 640px) and (pointer: coarse)').matches;
const TH = 70; // kolik px stáhnout, než se obnoví
let g = null, el = null;
const reloadBtn = () => document.querySelector('#app .page-head [data-act$="-reload"]');
function ind() {
  if (el) return el;
  el = document.createElement('div'); el.className = 'pull-ind'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = icon('refresh', 20); document.body.append(el); return el;
}
const rubber = d => (d * 0.55 * 160) / (160 + 0.55 * d);
addEventListener('touchstart', e => {
  if (!PHONE() || e.touches.length !== 1 || scrollY > 2 || g?.spin) return;
  const t = e.target;
  if (t.closest?.('#dock, #layer, .wed-root, input, textarea, select, [contenteditable], .chat-conv, .drawer, .dialog')) return;
  for (let n = t; n && n !== document.body; n = n.parentElement) if (n.scrollTop > 0) return;
  if (!reloadBtn()) return;
  g = { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false, d: 0 };
}, { passive: true });
addEventListener('touchmove', e => {
  if (!g || g.spin) return;
  const dy = e.touches[0].clientY - g.y, dx = e.touches[0].clientX - g.x;
  if (!g.on) {
    if (dy < 8 || Math.abs(dx) > dy) { if (dy < -4 || Math.abs(dx) > 12) g = null; return; }
    if (scrollY > 2) { g = null; return; }
    g.on = true; g.y += 8; ind().classList.add('is-on');
  }
  g.d = rubber(Math.max(0, e.touches[0].clientY - g.y));
  const armed = g.d > TH * 0.8;
  if (armed !== g.armed) { g.armed = armed; navigator.vibrate?.(armed ? 6 : 0); }
  const i = ind(); i.classList.toggle('is-armed', armed);
  i.style.transform = `translate(-50%, ${(g.d - 52).toFixed(1)}px) rotate(${(g.d * 3).toFixed(0)}deg)`;
  i.style.opacity = String(Math.min(1, g.d / 40));
}, { passive: true });
function end() {
  if (!g) return;
  const was = g; if (!was.on) { g = null; return; }
  const i = ind();
  if (!was.armed) { i.classList.remove('is-on', 'is-armed'); i.style.transform = ''; i.style.opacity = ''; g = null; return; }
  was.spin = true; i.classList.add('is-spin'); i.style.transform = 'translate(-50%, 16px)'; i.style.opacity = '1';
  const btn = reloadBtn(); btn?.click();
  const t0 = Date.now();
  const done = () => { // počká, až obrazovka dočte (tlačítko není disabled), nejméně 0,6 s, nejvýš 4 s
    const b = reloadBtn();
    if (Date.now() - t0 < 600 || (b?.disabled && Date.now() - t0 < 4000)) return setTimeout(done, 120);
    i.classList.remove('is-spin', 'is-armed', 'is-on'); i.style.transform = ''; i.style.opacity = ''; g = null;
  };
  setTimeout(done, 120);
}
addEventListener('touchend', end, { passive: true });
addEventListener('touchcancel', end, { passive: true });
