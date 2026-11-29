(function () {
  let theme = 'light';
  try { if (localStorage.getItem('nsl-theme') === 'dark') theme = 'dark'; } catch { /* storage unavailable */ }
  document.documentElement.setAttribute('data-theme', theme);
})();
