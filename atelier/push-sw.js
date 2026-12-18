// Notifikace adminu (18. 12. 2026). ZÁMĚRNĚ jen push: žádný fetch handler, žádná cache.
// (Předchozí sw.js s cachováním zablokoval na iPhonu načítání; tenhle do sítě vůbec nevstupuje.)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  const base = self.registration.scope; // https://admin.pustay.cz/atelier/
  e.waitUntil(self.registration.showNotification(d.title || 'nechsenakreslit.cz admin', {
    body: d.body || '',
    icon: base + 'img/app-192.png',
    badge: base + 'img/badge-96.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { url: d.url || '' },
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const base = self.registration.scope, hash = String(e.notification.data?.url || '');
  const target = base + (hash.startsWith('#') ? hash : '');
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = all.find(x => x.url.startsWith(base));
    if (c) { c.postMessage({ type: 'nk-open', hash }); return c.focus(); }
    return self.clients.openWindow(target);
  })());
});
