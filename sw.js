const prefix = 'growth-notebook-' + self.registration.scope + '-';
const version = prefix + 'd747bf36afc889eb0d72';
const assets = [["app.js","sha256-9UdpgKy8LzrYAskPu8T/DWDkqgt/VdHXy+8bFJWz2ns="],["app.webmanifest","sha256-3Bz2bPUKSyzj7fzkxSawVTf/xIWMnSQxB80jjTxUTTk="],["archive.js","sha256-6E0JNm4ougxQaVUd0QkkPJu+jejUPkyJfWxXq7gD1XQ="],["assets/icon-192.png","sha256-OUXPwPoijl38p+2stMOkM1YddzjsMqxsesTxd22pQ0Y="],["assets/icon-512.png","sha256-QGCgLlsEA66RItDFlwDyKWzTGKAVbRj3uUkOwkgrb/A="],["assets/sample-1.jpg","sha256-pDCuXlzmfS4gLTrERlZKkCSiDYQcTW14IbLeygQ1d3Q="],["assets/sample-2.jpg","sha256-k0ur+Ly28+gAwC29wztpf647shnWjbQLHHQUib/KYA8="],["assets/sample-3.jpg","sha256-Iry+8HUOCf9RNxeyVgyO1QJdTzk02mER3jpxd9BVxU0="],["assets/sample-4.jpg","sha256-X/ekeOoSo7JeMBrYq+zAGwIDIexjz4pCEnGDxYWPxzI="],["assets/sample-5.jpg","sha256-fZNh6K3aRuLRWVX4GuludR4Uj95XHG8YVj91gYjqjKY="],["index.html","sha256-+Q9E9QKZCVQpzKrPl6mQJTuSSI7rlKJplvt9iU39iwg="],["print.js","sha256-j+8SKP6S87M76QXookrAle6uc01OA4t4GZJmNbZ8CT4="],["records.js","sha256-801fps/DQ3lWt/rnf/xFcw7hwmmIHI3nrrQwVIaIv3g="],["storage.js","sha256-GQ5aw2kOzJaSPtcMWZBFMiDpljt8n4CpmcfRcgY6ruw="],["style.css","sha256-uwrnoYPPTfLvWvOSUaeW4s83yNSuE2J/VmOmhopptiY="],["vendor/fontkit.umd.min.js","sha256-2N9WG5+6mOJPLlEw5AlIgJKBu7xVogxBI1nxoKXrNaY="],["vendor/noto-sans-jp.ttf","sha256-7H8qHR7BB5k5sA+mp1OkQ6vSdjG0wYU1HxHwWVWwX5Y="],["vendor/pdf-lib.min.js","sha256-D5pcrQeUHwgmWGyU4InYm5GMRuXBfPLVo8b2ZuO8aU8="],["vendor/pdf.min.mjs","sha256-DSnEhx7/C3LziWgl8mc93337zPgVpwlaXRT1qmj6sOU="],["vendor/pdf.worker.min.mjs","sha256-f8RCwmjRB9ZWdVJSzzjEIqiOglt/DKqsal9YNk3/QXk="],["viewer.js","sha256-Y8z9Ck9qGwDHhDkggnmUsWY0npvJFQYcB/UuzVBncLs="]];
const scope = new URL(self.registration.scope);
const paths = new Set(assets.map(([path]) => new URL(path, scope).href));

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
