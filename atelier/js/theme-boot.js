// Vzhled je jeden pro všechny (Jedna po druhé, 27. 12.), z uloženého vzhledu platí jen velikost písma.
// Runs before CSS paints (classic script in <head>): applies the saved look (Můj účet → Vzhled) so the page never flashes the wrong theme.
(function () {
  var h = document.documentElement, l = {};
  try { l = JSON.parse(localStorage.getItem('atelier.look') || '{}') || {}; } catch (e) { /* private mode */ }
  h.dataset.theme = 'dark';
  if (l.font === 's' || l.font === 'l') h.dataset.font = l.font;
})();
