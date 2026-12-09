const prefix = 'growth-notebook-' + self.registration.scope + '-';
const version = prefix + '0c23e28102f87bd4c180';
const assets = [["app-version.js","sha256-ExvKWiaiEbZG48imN7Ex/mqDdQqu5maEeKATw5DKZlM="],["app.js","sha256-z9vQ+yTKM5QoSWRyS6ocV4EAO4oWQMsg8ERNGR1AYPU="],["app.webmanifest","sha256-+S3M6FmsOg2bGbJx31Y/wFHoIJ9PGuyYUpwkW33nnVA="],["archive.js","sha256-6E0JNm4ougxQaVUd0QkkPJu+jejUPkyJfWxXq7gD1XQ="],["assets/icon-192.png","sha256-OUXPwPoijl38p+2stMOkM1YddzjsMqxsesTxd22pQ0Y="],["assets/icon-512.png","sha256-QGCgLlsEA66RItDFlwDyKWzTGKAVbRj3uUkOwkgrb/A="],["assets/sample-1.jpg","sha256-pDCuXlzmfS4gLTrERlZKkCSiDYQcTW14IbLeygQ1d3Q="],["assets/sample-2.jpg","sha256-k0ur+Ly28+gAwC29wztpf647shnWjbQLHHQUib/KYA8="],["assets/sample-3.jpg","sha256-Iry+8HUOCf9RNxeyVgyO1QJdTzk02mER3jpxd9BVxU0="],["assets/sample-4.jpg","sha256-X/ekeOoSo7JeMBrYq+zAGwIDIexjz4pCEnGDxYWPxzI="],["assets/sample-5.jpg","sha256-fZNh6K3aRuLRWVX4GuludR4Uj95XHG8YVj91gYjqjKY="],["foundation-lab.html","sha256-s8+QyxQ/SBcRoNqIqT4VG2pudA6Ov5a7nmX9HVFJOdo="],["foundation/backup.js","sha256-Z8FsSvMOetcLBM4wbacyUDHrSDoNBZ8WOGsZisGnFJo="],["foundation/database.js","sha256-yT2U2MdEQvSBgmni3lMCmsuiJzoWRIRimBF2lXaTzVg="],["foundation/dates.js","sha256-m4OEmsVcivCd1R890sNH+egOGcnU5djOi7I4DWdUK78="],["foundation/fixtures.js","sha256-HgDMWm3PfZ2mR4Dcyuq2uZDY3x4/nC+RqZQ5CMMIhpU="],["foundation/image-source.js","sha256-9lBm0mgaWgvp3YrKd26TLBHGAaewljuUJVO8dbSt3lQ="],["foundation/images.js","sha256-ug1kNVbHZOSdqxtBfzUSS3vhhOjxzw4flRdE3puQqz4="],["foundation/jpeg.js","sha256-NSUE1OaArm2COH/9470SJxneSAYW2ZrP9A4aZbdu0ac="],["foundation/lab.js","sha256-M7QMy+Ql1iGvfYP2p9NzRqzmxGg7djRAY1DcDlZVLW0="],["foundation/model.js","sha256-m3/meDtXGdxKA/N0CEbDc4vJhk+7JUarkQGIY2eppGM="],["foundation/printing.js","sha256-We+gu4zgkzaZSrT1SfezqsSrcgnHAd0IZgsy+/wyTq0="],["foundation/volume-writer.js","sha256-YXcnNMw3i+aAHj0P4tVsaQkxHOvkzAI2fryD8nZhyOQ="],["foundation/volumes.js","sha256-Q0RfnGsd7qUVURr81zlR0SgenRfbrB4z18s76G3masI="],["index.html","sha256-+24sfqiS0MwapkAohp/V+8vgB0os/y3CkWHBFW2gBcM="],["print.js","sha256-YQClLnkpkBJJURORnzSR4bXWP7rqswtQIklXDlZwCxM="],["records.js","sha256-801fps/DQ3lWt/rnf/xFcw7hwmmIHI3nrrQwVIaIv3g="],["storage.js","sha256-GQ5aw2kOzJaSPtcMWZBFMiDpljt8n4CpmcfRcgY6ruw="],["style.css","sha256-ZAuYOC0kMhULVGKpruE1EibM4mOYtyfR/4JOeqm/dsw="],["vendor/fontkit.umd.min.js","sha256-2N9WG5+6mOJPLlEw5AlIgJKBu7xVogxBI1nxoKXrNaY="],["vendor/noto-sans-jp.ttf","sha256-7H8qHR7BB5k5sA+mp1OkQ6vSdjG0wYU1HxHwWVWwX5Y="],["vendor/pdf-lib.min.js","sha256-D5pcrQeUHwgmWGyU4InYm5GMRuXBfPLVo8b2ZuO8aU8="],["vendor/pdf.min.mjs","sha256-UirSyDvIoAEOfwzGDQiSt3yNK/LJcC3BIogxHZQnD0I="],["vendor/pdf.worker.min.mjs","sha256-tMg1Pe0NiNLiAJV0op604MP/fpQuzfUe9fcVZqlmfzE="],["version-status.js","sha256-LKf9i+MnuFTY1yfnMC/vMd26EPFSADC06hkVTLZlQCg="],["viewer.js","sha256-GZxfRMRPK/7Ot83LjEcUmsVGrX5ePwb3xsloCtnlu3o="]];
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
