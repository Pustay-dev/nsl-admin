// Runs before CSS paints (classic script in <head>): applies the saved look (Můj účet → Vzhled) so the page never flashes the wrong theme.
// atelier.look = { theme: light|dark|auto, accent, density: normal|compact, font: s|m|l }; atelier.theme = starší klíč jen pro režim.
(function () {
  var h = document.documentElement, l = {};
  try { l = JSON.parse(localStorage.getItem('atelier.look') || '{}') || {}; if (!l.theme) l.theme = localStorage.getItem('atelier.theme') || 'light'; } catch (e) { /* private mode */ }
  var dark = l.theme === 'dark' || (l.theme === 'auto' && window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  if (dark) h.dataset.theme = 'dark';
  if (l.accent && l.accent !== 'oranzova') h.dataset.accent = l.accent;
  if (l.density === 'compact') h.dataset.density = 'compact';
  if (l.font === 's' || l.font === 'l') h.dataset.font = l.font;
})();
