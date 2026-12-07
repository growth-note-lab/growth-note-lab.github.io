const prefix = 'growth-notebook-' + self.registration.scope + '-';
const version = prefix + '__VERSION__';
const assets = __ASSETS__;
const scope = new URL(self.registration.scope);
const paths = new Set(assets.map(([path]) => new URL(path, scope).href));

self.addEventListener('message', event => {
  if (event.data === 'taitai-version' && event.ports[0]) {
    event.ports[0].postMessage(version.slice(prefix.length));
  }
});

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(version);
    try {
      for (const [path, integrity] of assets) {
        const url = new URL(path, scope);
        const response = await fetch(new Request(url, { integrity, cache: 'reload', redirect: 'error', credentials: 'same-origin' }));
        if (!response.ok) throw new Error('Missing or changed app asset');
        await cache.put(url, response);
      }
    } catch (error) {
      await caches.delete(version);
      throw error;
    }
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const versions = await caches.keys();
    await Promise.all(versions.filter(key => key.startsWith(prefix) && key !== version).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate' && [scope.href, new URL('index.html', scope).href].includes(request.url)) {
    event.respondWith(caches.open(version).then(cache => cache.match(new URL('index.html', scope))).then(response => response || Response.error()));
  } else if (paths.has(request.url)) {
    event.respondWith(caches.open(version).then(cache => cache.match(request)).then(response => response || Response.error()));
  }
});
