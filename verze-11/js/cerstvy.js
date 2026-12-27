// Vždy čerstvá verze: GitHub Pages drží soubory ~10 min v cache, takže telefon po nasazení ukazoval starý admin.
// Když je na serveru novější nasazení (Last-Modified index.html) než to, co běží, stáhnou se soubory znovu a stránka se jednou obnoví.
// Rozepsaný text, otevřené okno nebo běžící akce: obnovení počká, až se člověk k adminu příště vrátí a nic rozdělaného nebude.
let ceka = false;
const rozdelano = () => !!document.querySelector('textarea:focus, input:focus, [contenteditable]:focus, .chat-comp.is-rec, #layer > *, [aria-busy="true"]') || [...document.querySelectorAll('#app textarea, #app [contenteditable="true"]')].some(e => (e.value ?? e.textContent).trim());
async function fresh() {
  if (/^(localhost|127\.)/.test(location.hostname) || location.protocol === 'file:') return;
  try {
    const lm = r => Date.parse(r.headers.get('last-modified') || '') || 0;
    const [srv, cur] = await Promise.all([fetch('index.html', { cache: 'no-store' }), fetch('js/main.js')]);
    const s = lm(srv), c = lm(cur);
    if (!s || !c || s <= c || localStorage.getItem('atelier.fresh') === String(s)) return;
    localStorage.setItem('atelier.fresh', String(s));
    const own = performance.getEntriesByType('resource').map(x => x.name).filter(u => u.startsWith(location.origin));
    await Promise.all([...new Set([...own, location.href.split('#')[0]])].map(u => fetch(u, { cache: 'reload' }).catch(() => 0)));
    if (rozdelano()) ceka = true; else location.reload();
  } catch { /* offline: nic */ }
}
let hidAt = Date.now();
setTimeout(fresh, 1500);
addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') hidAt = Date.now(); else if (Date.now() - hidAt > 60_000) { if (ceka && !rozdelano()) location.reload(); else fresh(); } });
