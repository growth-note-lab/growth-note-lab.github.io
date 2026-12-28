const prefix = 'growth-notebook-' + self.registration.scope + '-';
const version = prefix + '0f10c3d4a326fa7a116b';
const assets = [["app-version.js","sha256-TezF/IEXgY8o5EmSlEmXxB6RLar1vgonvBiiHEaj91E="],["app.webmanifest","sha256-28rTaoshA+3VDoOZtmNSiPnK1j+3qqthtlOJ7xHWZU4="],["appearance.js","sha256-x1gRBULs/BpFtprLhGN177/ZNFczue5TzMzI+nPbVoA="],["assets/icon-192.png","sha256-OUXPwPoijl38p+2stMOkM1YddzjsMqxsesTxd22pQ0Y="],["assets/icon-512.png","sha256-QGCgLlsEA66RItDFlwDyKWzTGKAVbRj3uUkOwkgrb/A="],["assets/sample-1.jpg","sha256-pDCuXlzmfS4gLTrERlZKkCSiDYQcTW14IbLeygQ1d3Q="],["category-fields.js","sha256-g7oj43wbCKyoe7rQE6oNCZRtzmFXavC+qEyqLuNtKR8="],["foundation/backup.js","sha256-aGYy7xoy5nXlOsTyDbljhCC7KM5CUvOCHICB8nV1ROA="],["foundation/database.js","sha256-DApat7xCjyA1eAageBaeUweIxMZ2UmK6vMKtteQnrxo="],["foundation/dates.js","sha256-m4OEmsVcivCd1R890sNH+egOGcnU5djOi7I4DWdUK78="],["foundation/image-source.js","sha256-9lBm0mgaWgvp3YrKd26TLBHGAaewljuUJVO8dbSt3lQ="],["foundation/images.js","sha256-v7RaCq6bSB9Y6IbqU61T+w8WEjakI5GSIGQiVhKMm/A="],["foundation/jpeg.js","sha256-NSUE1OaArm2COH/9470SJxneSAYW2ZrP9A4aZbdu0ac="],["foundation/model.js","sha256-ry4OPJICSWSGth/EfLuN6i99sJ5Wn213OZ0YJiHOMHA="],["foundation/volume-writer.js","sha256-YXcnNMw3i+aAHj0P4tVsaQkxHOvkzAI2fryD8nZhyOQ="],["foundation/volumes.js","sha256-fg/We3FSHqZbN1jq/VH9sCCWFqrzmpjwnzjoXbdRqRY="],["illness-timeline.js","sha256-4zLAXdXnDSP21HieiGaVM/mg5CW995KR2LIqUJFUT1s="],["index.html","sha256-45jtyP8fTpVekxm9WTrt5DVWljLG1lC+HoAAZOd/WJE="],["offline-register.js","sha256-jA6vuDjXIPwEryQt22Ga+JUPq2kuFKVJTsqy5s0xsl4="],["paper-preview.js","sha256-oIBzMxFRY0hvMgU+suuzC8kFWIIKqsqhU1lYB+o5bHM="],["photo-keeper.js","sha256-e1MT5S5ucQJRwZybHm7XGbKOEpdXN3HtY3B0NywAZTE="],["print.js","sha256-1Gs8wv1s3mqmCqLGSoIHeNJjVl8RfgDJDyStv8zITSM="],["private-growth/growth-series.js","sha256-61UsnkV0C0bZjEqckV1UVSKMF9sqiOmNSOUEgIZ6Ob8="],["private-growth/print.js","sha256-9DOmhZKP7mdlw1svNo+5e+iH9/Nrox2kh/pf1kMU8uM="],["private-growth/records.js","sha256-801fps/DQ3lWt/rnf/xFcw7hwmmIHI3nrrQwVIaIv3g="],["private-growth/vendor/noto-sans-jp.ttf","sha256-7H8qHR7BB5k5sA+mp1OkQ6vSdjG0wYU1HxHwWVWwX5Y="],["records-home.css","sha256-kcJRFNmzJNp/X5N58+9B2QtbiBV1Im2imrqlNwpO1hU="],["records-home.html","sha256-45jtyP8fTpVekxm9WTrt5DVWljLG1lC+HoAAZOd/WJE="],["records-home.js","sha256-6ZTclLlGNppmYg09xNyO8KPrapst+9Pz5aT1bxpDk4M="],["records.js","sha256-801fps/DQ3lWt/rnf/xFcw7hwmmIHI3nrrQwVIaIv3g="],["style.css","sha256-ZAuYOC0kMhULVGKpruE1EibM4mOYtyfR/4JOeqm/dsw="],["unified-print.js","sha256-Pvt8Iy1xea9DM6Phddm5WQ9wOrBBXnxCkCLhbll5fsA="],["vendor/NotoSansJP-OFL.txt","sha256-HAXGjDT5cIQVqtpR8X4bAJLSzqcJv0qUzTgRT55z19k="],["vendor/fontkit-LICENSE","sha256-zyK4GY8IhqjUYmEhV5EU8jFBBw4fzqsCqzwcNh4WNEA="],["vendor/fontkit.umd.min.js","sha256-2N9WG5+6mOJPLlEw5AlIgJKBu7xVogxBI1nxoKXrNaY="],["vendor/noto-sans-jp.ttf","sha256-7H8qHR7BB5k5sA+mp1OkQ6vSdjG0wYU1HxHwWVWwX5Y="],["vendor/pdf-lib-LICENSE.md","sha256-8sn8AP22brmawVa6Utc0r2bY0wn2V1OugJrTTuKIO8s="],["vendor/pdf-lib.min.js","sha256-D5pcrQeUHwgmWGyU4InYm5GMRuXBfPLVo8b2ZuO8aU8="],["vendor/pdf.min.mjs","sha256-UirSyDvIoAEOfwzGDQiSt3yNK/LJcC3BIogxHZQnD0I="],["vendor/pdf.worker.min.mjs","sha256-tMg1Pe0NiNLiAJV0op604MP/fpQuzfUe9fcVZqlmfzE="],["vendor/pdfjs-LICENSE","sha256-DVQuDIgE45qn836wDaWnYhSdxoLXgpRRKH4RuTjpRZQ="],["version-status.js","sha256-LKf9i+MnuFTY1yfnMC/vMd26EPFSADC06hkVTLZlQCg="],["viewer.js","sha256-GZxfRMRPK/7Ot83LjEcUmsVGrX5ePwb3xsloCtnlu3o="]];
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
