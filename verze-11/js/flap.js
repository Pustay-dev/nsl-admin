// Split-flap numbers ("letištní tabule"): when an amount changes, every digit that differs flips forward through the
// digits in between and settles on the new one; unchanged digits stay put. Usage: flap('key', kc(x)) in a template,
// then syncFlaps() after each render (main.js). The animation is time-based and keyed, not tied to one DOM node, so a
// full re-render in the middle (data refresh, another card loading) just continues it on the new element.
import { esc } from './format.js';

const STEP = 70, LAG = 35;          // ms per digit flip, extra start delay per position from the right
const seen = new Map();             // key -> last value shown
const runs = new Map();             // key -> { from, to, t0, end }
let raf = 0;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const isD = c => c >= '0' && c <= '9';

export const flap = (key, text) => `<span class="flap" data-flap="${esc(key)}" data-v="${esc(text)}">${esc(text)}</span>`;

// Characters of `run` at time `now`: right-aligned, digits step forward from the old digit to the new one.
function frame(run, now) {
  const { from, to } = run, n = to.length, out = [];
  for (let i = 0; i < n; i++) {
    const pos = n - 1 - i, tc = to[i], fc = from[from.length - 1 - pos] ?? '';
    if (!isD(tc)) { out.push({ c: tc, d: false }); continue; }
    const f = isD(fc) ? +fc : 0, steps = (+tc - f + 10) % 10;
    const k = Math.max(0, Math.min(steps, Math.floor((now - run.t0 - pos * LAG) / STEP) + 1));
    out.push({ c: String((f + k) % 10), d: true, moving: k < steps });
  }
  return out;
}
const duration = (from, to) => { let m = 0; for (let i = 0; i < to.length; i++) { const pos = to.length - 1 - i, tc = to[i]; if (!isD(tc)) continue; const fc = from[from.length - 1 - pos]; const steps = (+tc - (isD(fc) ? +fc : 0) + 10) % 10; m = Math.max(m, pos * LAG + steps * STEP); } return m + STEP; };

function paint(el, cells) {
  if (!el._cells || el._cells.length !== cells.length) { // fresh element (re-render) or length change: build the cells once
    el.textContent = ''; el._cells = cells.map(x => { const s = document.createElement('span'); s.className = x.d ? 'fc d' : 'fc'; s.textContent = x.c; el.append(s); return s; });
    return;
  }
  cells.forEach((x, i) => { const s = el._cells[i]; if (s.textContent === x.c) return; s.textContent = x.c; s.classList.remove('flip'); void s.offsetWidth; s.classList.add('flip'); });
}

function tick() {
  raf = 0; const now = performance.now();
  for (const [key, run] of runs) {
    const els = document.querySelectorAll(`[data-flap="${CSS.escape(key)}"]`);
    if (now >= run.end) { runs.delete(key); els.forEach(el => { el.classList.remove('is-run'); el.classList.add('is-done'); el.removeAttribute('aria-label'); if (el.textContent !== run.to) { el.textContent = run.to; el._cells = null; } }); continue; } // po zaseknutí nebo schované kartě nesmí zůstat rozjetá číslice
    const cells = frame(run, now);
    els.forEach(el => { el.classList.add('is-run'); el.setAttribute('aria-label', run.to); paint(el, cells); });
  }
  if (runs.size) raf = requestAnimationFrame(tick);
}

// Call after every render: starts a flip for each value that differs from the last one shown, continues running ones.
export function syncFlaps(root = document) {
  const now = performance.now();
  root.querySelectorAll('[data-flap]').forEach(el => {
    const key = el.dataset.flap, v = el.dataset.v, prev = seen.get(key), run = runs.get(key);
    if (run && run.to === v) return;                                  // same change still flipping: tick() repaints this new node
    seen.set(key, v);
    if (prev === v || still()) return;
    const from = run ? frame(run, now).map(x => x.c).join('') : prev ?? v.replace(/\d/g, '0'); // first sight: spin up from zeros
    runs.set(key, { from, to: v, t0: now, end: now + duration(from, v) });
  });
  if (runs.size && !raf) raf = requestAnimationFrame(tick);
}
