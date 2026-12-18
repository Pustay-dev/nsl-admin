// Admin service worker (Jakub 18. 12.): lehké a vždy aktuální.
// - kód (html, js, css): vždy se zeptá serveru, jestli je novější (krátké 304, nikdy směs starých a nových souborů),
//   bez sítě vrátí poslední uloženou verzi
// - písma, logo, ikony: z telefonu, server se neptá (mění se jen se jménem souboru)
// - Supabase a jiné domény: SW do nich nesahá
const C = 'atelier-v1';
const STATIC = /\/(fonts|img)\/|favicon\.svg$/;
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== C) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith('/atelier/') || u.pathname.endsWith('/sw.js')) return;
  if (STATIC.test(u.pathname)) {
    e.respondWith(caches.open(C).then(async c => (await c.match(r)) || fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; })));
    return;
  }
  e.respondWith((async () => {
    const c = await caches.open(C);
    const key = u.origin + u.pathname; // ?x=čas a podobné nemění soubor
    try {
      const res = await fetch(r, { cache: 'no-cache' });
      if (res.ok && res.type === 'basic') c.put(key, res.clone());
      return res;
    } catch (err) {
      const hit = await c.match(key) || (r.mode === 'navigate' ? await c.match(location.origin + '/atelier/') || await c.match(location.origin + '/atelier/index.html') : null);
      if (hit) return hit;
      throw err;
    }
  })());
});
