// Lightbox zoom: mouse wheel / trackpad zooms around the cursor, drag pans, double-click resets.
// Touch: two fingers zoom around their midpoint and move with it, one finger pans while zoomed.
// While zoomed (or right after a drag or pinch) a click on the picture does not close it.
const Z = { s: 1, x: 0, y: 0, img: null, drag: null, moved: false };
const apply = () => { if (!Z.img) return; Z.img.style.transform = `translate(${Z.x}px, ${Z.y}px) scale(${Z.s})`; Z.img.classList.toggle('is-zoomed', Z.s > 1.01); };
const reset = img => { Object.assign(Z, { s: 1, x: 0, y: 0, img, drag: null }); apply(); };
const P = new Map(); // pointers held on the picture: id -> last position
const target = e => e.target.closest?.('.lightbox img.zoomable');

addEventListener('wheel', e => {
  const img = target(e); if (!img) return;
  e.preventDefault();
  if (Z.img !== img) reset(img);
  const r = img.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top; // point under the cursor, in screen px
  const k = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)), s = Math.min(8, Math.max(1, Z.s * k)), f = s / Z.s;
  Z.x -= ox * (f - 1); Z.y -= oy * (f - 1); Z.s = s;
  if (s === 1) { Z.x = 0; Z.y = 0; }
  apply();
}, { passive: false });

const hold = p => { Z.drag = p && Z.s > 1 ? { x: p.x - Z.x, y: p.y - Z.y } : null; };
const span = () => { const [a, b] = P.values(); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
addEventListener('pointerdown', e => {
  if (e.isPrimary) P.clear(); // a first finger: nothing else can be held
  const img = target(e); if (!img) return;
  if (Z.img !== img) reset(img);
  if (!P.size) Z.moved = false;
  P.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (P.size > 1) { Z.drag = null; Z.moved = true; } else if (Z.s <= 1) return; else hold(P.get(e.pointerId));
  e.preventDefault(); img.setPointerCapture?.(e.pointerId);
});
addEventListener('pointermove', e => {
  const p = P.get(e.pointerId), at = { x: e.clientX, y: e.clientY }; if (!p) return;
  if (P.size < 2) { P.set(e.pointerId, at); if (!Z.drag) return; Z.x = at.x - Z.drag.x; Z.y = at.y - Z.drag.y; Z.moved = true; apply(); return; }
  const a = span(); P.set(e.pointerId, at); const b = span();
  if (!Z.img?.isConnected) return; // swapped under the fingers: the observer resets it first
  const o = Z.img.offsetParent.getBoundingClientRect(), left = o.left + Z.img.offsetLeft, top = o.top + Z.img.offsetTop; // unzoomed corner (the drawn one lags behind the transition)
  const s = Math.min(8, Math.max(1, Z.s * b.d / a.d)), f = s / Z.s;
  Z.x = b.x - left - (a.x - left - Z.x) * f; Z.y = b.y - top - (a.y - top - Z.y) * f; Z.s = s;
  if (s === 1) { Z.x = 0; Z.y = 0; }
  apply();
});
const lift = e => {
  if (!P.delete(e.pointerId)) return;
  hold(P.size === 1 ? [...P.values()][0] : null); // the finger that stays goes on panning from here
  if (!P.size && Z.s <= 1.01 && Z.s > 1 && e.pointerType === 'touch') reset(Z.img); // as good as closed: a tap closes the picture again
};
addEventListener('pointerup', lift);
addEventListener('pointercancel', lift);
addEventListener('dblclick', e => { const img = target(e); if (img) { e.preventDefault(); reset(img); } });
addEventListener('click', e => { const img = target(e); if (img && (Z.s > 1.01 || Z.moved)) { e.stopPropagation(); e.preventDefault(); Z.moved = false; } }, true);
// a new picture (lightbox re-rendered) starts unzoomed
new MutationObserver(() => { const img = document.querySelector('.lightbox img.zoomable'); if (img && img !== Z.img) reset(img); }).observe(document.getElementById('layer') || document.body, { childList: true });
