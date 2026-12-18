const CACHE_NAME = 'kqps-offline-v3';
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.add(new Request(OFFLINE_URL, { cache: 'reload' }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith('kqps-offline-') && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.mode !== 'navigate') return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response.status >= 500) {
        const body = (await response.clone().text()).toLowerCase();
        const isWakePage = response.status === 503 &&
          ['waking up', 'container is starting', 'starting your container', 'container is waking']
            .some(text => body.includes(text));
        if (isWakePage) return response;
        const offline = await caches.match(OFFLINE_URL);
        return offline || response;
      }
      return response;
    } catch (error) {
      const offline = await caches.match(OFFLINE_URL);
      if (offline) return offline;
      return new Response('Connection to the server failed. Try again', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
