const CACHE_PREFIX = 'top000-github-pages-';
const CACHE = CACHE_PREFIX + 'v12';
const FILES = [
  './', 'index.html', 'app.css?v=12', 'app.js?v=12', 'config.js?v=12', 'i18n.js?v=12', 'data/rundown.json?v=12',
  'manifest.webmanifest?v=12', 'icons/eagle-192.png', 'icons/eagle-512.png',
  'assets/eagle.svg', 'assets/legendarios.svg', 'assets/top.svg'
];

self.addEventListener('install', event => {
  const requests = FILES.map(path => new Request(new URL(path, self.registration.scope), { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(requests)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE).map(key => caches.delete(key))
  )).then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok) {
        await cache.put(request, response.clone()).catch(() => {});
        return response;
      }
      return (await cache.match(request)) || response;
    } catch {
      const cached = await cache.match(request);
      if (cached) return cached;
      if (request.mode === 'navigate' && url.pathname === scope.pathname) {
        return (await cache.match(scope.href)) || Response.error();
      }
      return Response.error();
    }
  })());
});
