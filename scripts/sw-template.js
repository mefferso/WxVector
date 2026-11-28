const FILES = __FILES__;
const CACHE = __CACHE__;
const urls = new Set(FILES.map(file => new URL(file, self.registration.scope).href));
const home = new URL('./index.html', self.registration.scope).href;

self.addEventListener('install', event => event.waitUntil(
  caches.open(CACHE).then(cache => cache.addAll(FILES.map(file => new Request(file, { cache: 'reload' })))),
));

self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys
    .filter(key => key.startsWith('wxvector-shell-') && key !== CACHE)
    .map(key => caches.delete(key)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(self.registration.scope)) return;
  const navigation = event.request.mode === 'navigate';
  if (!navigation && !urls.has(event.request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (!navigation && event.request.url.includes('/assets/')) {
      const asset = await cache.match(event.request);
      if (asset) return asset;
    }
    try {
      const response = await fetch(event.request, { cache: 'no-cache' });
      if (response.ok) return response;
      return (await cache.match(navigation ? home : event.request)) || response;
    } catch {
      return (await cache.match(navigation ? home : event.request)) || Response.error();
    }
  })());
});
