// Runs before CSS paints (classic script in <head>): applies the saved light/dark choice so the page never flashes the wrong theme.
try { if (localStorage.getItem('atelier.theme') === 'dark') document.documentElement.dataset.theme = 'dark'; } catch (e) { /* private mode */ }
