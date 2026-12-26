// Keeps the app itself in the browser, so it opens with no internet and even
// when the HomeCal helper isn't running. Calendar data lives in IndexedDB.
const CACHE = 'homecal';

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const page = await fetch('/', { cache: 'reload' });
    const html = await page.clone().text();
    await cache.put('/', page);
    await cache.addAll([...html.matchAll(/(?:src|href)="\.?(\/[^"]+)"/g)].map((m) => m[1]));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const key = e.request.mode === 'navigate' ? '/' : url.pathname;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok) await cache.put(key, res.clone());
      return res;
    } catch {
      return (await cache.match(key)) ?? Response.error();
    }
  })());
});
