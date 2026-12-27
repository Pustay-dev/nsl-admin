// Spodní panely („trays“) na telefonu jako na iOS (Jakub 18. 12., skill apple-design):
// - panel vyjede zespodu a odjede stejnou cestou zpátky (i při zavření křížkem nebo klepnutím vedle)
// - jde chytit a stáhnout dolů prstem, sleduje prst 1:1, nahoru jen gumově; pustíte rychle nebo nízko = zavře se
// - když panel scrolluje, stahuje se až od horního okraje obsahu (jako v iOS)
// Dialogy (potvrzení) zůstávají uprostřed jako upozornění v iOS. Desktop beze změny.
const phone = () => matchMedia('(max-width: 640px)').matches;
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const EXIT_MS = 280;
let passing = false; // náš vlastní klik po animaci: nechat projít

// Zavření (vedle, křížek, „Zavřít“): nejdřív odjet dolů, pak teprve zavřít.
addEventListener('click', e => {
  if (passing || !phone() || reduce()) return;
  const t = e.target.closest?.('#layer .layer-back, #layer .drawer [data-act="modal-cancel"], #layer .drawer .drawer-head a[aria-label^="Zavřít"]');
  const d = t && document.querySelector('#layer .drawer');
  if (!d || !horni(d)) return; // nad panelem je otevřené okno: zavírá se jen to okno, panel zůstává
  if (d.classList.contains('is-leaving')) { e.preventDefault(); e.stopImmediatePropagation(); return; } // druhé ťuknutí během odjezdu
  e.preventDefault(); e.stopImmediatePropagation();
  leave(d, () => zavri(t));
}, true);

const horni = d => [...document.querySelectorAll('#layer [data-layer]')].pop() === d;
// Panel se během odjezdu mohl překreslit (přišla data): klik na starý, už odpojený křížek by nic nezavřel.
const zavri = t => (t?.isConnected ? t : document.querySelector('#layer .layer-back'))?.click();

function leave(d, done) {
  d.classList.remove('is-drag');
  d.classList.add('is-leaving');
  d.style.transform = 'translateY(105%)';
  document.querySelector('#layer .layer-back')?.classList.add('is-leaving');
  setTimeout(() => { passing = true; try { done(); } finally { passing = false; } }, EXIT_MS);
}

// Stažení prstem.
let g = null;
addEventListener('touchstart', e => {
  if (!phone() || e.touches.length !== 1) return;
  const d = e.target.closest?.('#layer .drawer');
  if (!d || !horni(d) || d.classList.contains('is-leaving') || e.target.closest('input, textarea, select, [contenteditable], .no-drag')) return;
  const body = d.querySelector('.drawer-body'), inHead = !e.target.closest('.drawer-body');
  g = { d, y0: e.touches[0].clientY, y: 0, t: performance.now(), v: 0, on: false, body, inHead, top: !body || body.scrollTop <= 0 };
}, { passive: true });
addEventListener('touchmove', e => {
  if (!g) return;
  const y = e.touches[0].clientY, dy = y - g.y0, now = performance.now();
  if (!g.on) {
    if (Math.abs(dy) < 8) return; // hystereze, ať klepnutí zůstane klepnutím
    if (dy < 0 || !(g.inHead || (g.top && g.body.scrollTop <= 0))) { g = null; return; } // scroll obsahu má přednost
    g.on = true; g.y0 = y; g.d.classList.add('is-drag');
  }
  e.preventDefault();
  const off = y - g.y0, move = off < 0 ? -Math.sqrt(-off) * 2 : off; // nahoru gumově
  g.v = (move - g.y) / Math.max(1, now - g.t); g.y = move; g.t = now;
  g.d.style.transform = `translateY(${move}px)`;
  const back = document.querySelector('#layer .layer-back');
  if (back) back.style.opacity = String(Math.max(0.15, 1 - move / g.d.offsetHeight));
}, { passive: false });
const end = () => {
  if (!g) return;
  const { d, y, v, on } = g; g = null;
  if (!on) return;
  const back = document.querySelector('#layer .layer-back');
  // kam gesto míří: rychlé švihnutí dolů zavře, i když je panel ještě vysoko
  if (y > d.offsetHeight * 0.3 || (v > 0.5 && y > 24)) {
    const close = d.querySelector('[data-act="modal-cancel"], .dlg-x, .drawer-head a[aria-label^="Zavřít"]') || back;
    if (back) back.style.opacity = '';
    leave(d, () => zavri(close));
    return;
  }
  d.classList.remove('is-drag');
  d.style.transform = '';
  if (back) back.style.opacity = '';
};
addEventListener('touchend', end);
addEventListener('touchcancel', end);
