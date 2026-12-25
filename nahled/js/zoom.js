// Lightbox zoom: mouse wheel / trackpad zooms around the cursor, drag pans, double-click resets.
// While zoomed (or right after a drag) a click on the picture does not close it.
const Z = { s: 1, x: 0, y: 0, img: null, drag: null, moved: false };
const apply = () => { if (!Z.img) return; Z.img.style.transform = `translate(${Z.x}px, ${Z.y}px) scale(${Z.s})`; Z.img.classList.toggle('is-zoomed', Z.s > 1.01); };
const reset = img => { Object.assign(Z, { s: 1, x: 0, y: 0, img, drag: null }); apply(); };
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

addEventListener('pointerdown', e => {
  const img = target(e); if (!img) return;
  if (Z.img !== img) reset(img);
  Z.moved = false; if (Z.s <= 1) return;
  e.preventDefault(); Z.drag = { x: e.clientX - Z.x, y: e.clientY - Z.y }; img.setPointerCapture?.(e.pointerId);
});
addEventListener('pointermove', e => { if (!Z.drag) return; Z.x = e.clientX - Z.drag.x; Z.y = e.clientY - Z.drag.y; Z.moved = true; apply(); });
addEventListener('pointerup', () => { Z.drag = null; });
addEventListener('dblclick', e => { const img = target(e); if (img) { e.preventDefault(); reset(img); } });
addEventListener('click', e => { const img = target(e); if (img && (Z.s > 1.01 || Z.moved)) { e.stopPropagation(); e.preventDefault(); Z.moved = false; } }, true);
// a new picture (lightbox re-rendered) starts unzoomed
new MutationObserver(() => { const img = document.querySelector('.lightbox img.zoomable'); if (img && img !== Z.img) reset(img); }).observe(document.getElementById('layer') || document.body, { childList: true });
