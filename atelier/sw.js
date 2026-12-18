// Vypnuto (18. 12.): service worker způsoboval na iPhonu nenačtení adminu. Tahle verze se sama odinstaluje,
// smaže svou cache a otevřené stránky jednou obnoví. Nic nezachytává.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
})()));
