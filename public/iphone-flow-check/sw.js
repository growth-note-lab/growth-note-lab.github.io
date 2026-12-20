const prefix = 'growth-notebook-' + self.registration.scope + '-';
const version = prefix + '78edb9e1f835a9191bfc';
const assets = [["foundation/backup.js","sha256-Z8FsSvMOetcLBM4wbacyUDHrSDoNBZ8WOGsZisGnFJo="],["foundation/database.js","sha256-yT2U2MdEQvSBgmni3lMCmsuiJzoWRIRimBF2lXaTzVg="],["foundation/dates.js","sha256-m4OEmsVcivCd1R890sNH+egOGcnU5djOi7I4DWdUK78="],["foundation/image-source.js","sha256-9lBm0mgaWgvp3YrKd26TLBHGAaewljuUJVO8dbSt3lQ="],["foundation/images.js","sha256-ug1kNVbHZOSdqxtBfzUSS3vhhOjxzw4flRdE3puQqz4="],["foundation/jpeg.js","sha256-NSUE1OaArm2COH/9470SJxneSAYW2ZrP9A4aZbdu0ac="],["foundation/model.js","sha256-m3/meDtXGdxKA/N0CEbDc4vJhk+7JUarkQGIY2eppGM="],["foundation/volume-writer.js","sha256-YXcnNMw3i+aAHj0P4tVsaQkxHOvkzAI2fryD8nZhyOQ="],["foundation/volumes.js","sha256-Q0RfnGsd7qUVURr81zlR0SgenRfbrB4z18s76G3masI="],["growth-series.js","sha256-61UsnkV0C0bZjEqckV1UVSKMF9sqiOmNSOUEgIZ6Ob8="],["growth-trial.css","sha256-cCMDwETeonHHJ+ZRuXrI2vkQO5MYnvKuFgrNbki2DpU="],["growth-trial.js","sha256-MaN8vzhkbRLH2anIVovq/sOLrpjq+n7g7F2lC7Vcqh4="],["index.html","sha256-baLbFkAS+ARAZ1XYtAi5a4tH/HEujtNuJwLKbnv8pb4="],["print.js","sha256-RTY63C7Wuk0DUR2sXE58GN1zW3xRdpp3cc5gHYp+vZA="],["records.js","sha256-801fps/DQ3lWt/rnf/xFcw7hwmmIHI3nrrQwVIaIv3g="],["sample-1.jpg","sha256-pDCuXlzmfS4gLTrERlZKkCSiDYQcTW14IbLeygQ1d3Q="],["trial-files.js","sha256-gFw7EU/KQLgnkfAJGxlwovXk1mtE3/ae7uy+aQ/NaYA="],["vendor/fontkit.umd.min.js","sha256-2N9WG5+6mOJPLlEw5AlIgJKBu7xVogxBI1nxoKXrNaY="],["vendor/noto-sans-jp.ttf","sha256-7H8qHR7BB5k5sA+mp1OkQ6vSdjG0wYU1HxHwWVWwX5Y="],["vendor/pdf-lib.min.js","sha256-D5pcrQeUHwgmWGyU4InYm5GMRuXBfPLVo8b2ZuO8aU8="]];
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
  if (request.mode === 'navigate' && [scope.pathname, new URL('index.html', scope).pathname].includes(new URL(request.url).pathname)) {
    event.respondWith(caches.open(version).then(cache => cache.match(new URL('index.html', scope))).then(response => response || Response.error()));
  } else if (paths.has(request.url)) {
    event.respondWith(caches.open(version).then(cache => cache.match(request)).then(response => response || Response.error()));
  }
});
