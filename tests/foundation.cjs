const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFileSync, existsSync } = require('node:fs');
const { readFile: read } = require('node:fs/promises');
const { resolve, extname, sep } = require('node:path');

const root = resolve(__dirname, '../public');
const traffic = [];
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.webmanifest': 'application/manifest+json', '.jpg': 'image/jpeg', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  traffic.push({ path: req.url, method: req.method, payload: req.headers['content-length'] || req.headers['transfer-encoding'] });
  const target = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
  if (!target.startsWith(root + sep)) return res.writeHead(404).end();
  try {
    const contents = await read(target);
    res.writeHead(200, { 'Content-Type': mime[extname(target)] || 'application/octet-stream' }).end(contents);
  } catch { res.writeHead(404).end(); }
});

(async () => {
  await new Promise((ok, bad) => server.listen(0, '127.0.0.1', ok).once('error', bad));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
      args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-precise-memory-info'] });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const external = [], errors = [];
    context.on('request', r => { if (/^https?:/.test(r.url()) && !r.url().startsWith(origin + '/')) external.push(r.url()); });
    const page = await context.newPage();
    page.on('console', m => { if (m.text().startsWith('PASS')) console.log(m.text()); });
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + '/');
    await page.getByText('オフラインで使えます', { exact: true }).waitFor();
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    const prior = await page.evaluate(async () => {
      const { getState } = await import('/storage.js');
      return (await getState()).revision;
    });
    // The positive bulk fixture holds a source, destination, and OPFS copy at once.
    const bulkQuota = await context.newCDPSession(page);
    await bulkQuota.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 2500 * 1024 ** 2 });
    assert((await bulkQuota.send('Storage.getUsageAndQuota', { origin })).overrideActive);
    const heicFixture = [...readFileSync(resolve(__dirname, 'fixtures/synthetic-64x96.heic'))];
    const legacyJpegArchive = [...readFileSync(resolve(__dirname, 'fixtures/legacy-canvas-app1.taitai'))];
    const results = await page.evaluate(async ({ fixtureBytes, legacyJpegArchive }) => {
      const { ageAt, dateBounds, occurrence, formatOccurrence } = await import('/foundation/dates.js');
      const { prepareImage, verifyImage } = await import('/foundation/images.js');
      const { normalizeJpeg } = await import('/foundation/jpeg.js');
      const { inspectImageSource } = await import('/foundation/image-source.js');
      const { openFoundation } = await import('/foundation/database.js');
      const { exportFoundation, restoreFoundation } = await import('/foundation/backup.js');
      const { exportVolumes, scratchDirectory, volumeParts } = await import('/foundation/volumes.js');
      const { generateSamples } = await import('/foundation/fixtures.js');
      const { preparePrint } = await import('/foundation/printing.js');
      const { openPreview, renderPreviewPage } = await import('/viewer.js');
      const oldArchive = await import('/archive.js');
      const { getState } = await import('/storage.js');
      const yes = (value, label) => { if (!value) throw new Error('FAIL ' + label); };
      const eq = (a, b, label) => yes(JSON.stringify(a) === JSON.stringify(b), label + ': ' + JSON.stringify(a));
      const rejects = async (fn, filter) => {
        try { await fn(); } catch (error) {
          if (!filter || filter.test(error.name + ' ' + error.message)) return;
          throw error;
        }
        throw new Error('Expected rejection: ' + filter);
      };
      const day = date => ({ precision: 'day', date });
      const month = { precision: 'month', date: '2024-02' };
      const exact = { precision: 'day', date: '2024-02-29', time: { kind: 'exact', value: '23:59', offset: '-05:00' } };
      const approx = { precision: 'day', date: '2024-02-29', time: { kind: 'approximate', label: '午後' } };
      const dates = [day('2024-02-29'), month, { precision: 'year', date: '2024' }, exact, approx, { precision: 'unknown', note: '夕方を記憶' }];
      for (const date of dates) eq(occurrence(date), date, 'precision round trip');
      await rejects(() => occurrence(day('2023-02-29')), /存在/);
      await rejects(() => occurrence(day('2024-04-31')), /存在/);
      await rejects(() => occurrence({ ...exact, time: { kind: 'exact', value: '24:00' } }), /時刻/);
      await rejects(() => occurrence({ ...month, time: exact.time }), /時刻/);
      eq(dateBounds(month), ['2024-02-01', '2024-02-29'], 'leap month bounds');
      eq(ageAt('2024-01-31', day('2024-02-29')).totalMonths, 1, 'month end');
      eq(ageAt('2024-02-29', day('2025-02-28')).totalMonths, 12, 'leap birthday');
      eq(ageAt('2023-01-15', month), { kind: 'approximate', minMonths: 12, maxMonths: 13 }, 'partial age');
      eq(ageAt('2024-01-01', dates[5]).kind, 'unknown', 'unknown age');
      yes(formatOccurrence(exact).includes('23:59 -05:00') && formatOccurrence(approx).includes('概時'), 'time boundary preserved');
      console.log('PASS 1 six date precisions, month/leap boundaries and age');

      const db = await openFoundation();
      const second = await openFoundation();
      eq(await db.listRecords(), [], 'no automatic seed');
      const fixture = await (await fetch('/assets/sample-1.jpg')).blob();
      const alpha = document.createElement('canvas');
      alpha.width = 8; alpha.height = 8;
      const actx = alpha.getContext('2d');
      actx.fillRect(4, 4, 4, 4);
      const transparent = await new Promise(ok => alpha.toBlob(ok, 'image/png'));
      const illustration = await prepareImage(transparent, 'illustrations');
      await verifyImage(illustration, 'illustrations');
      const alphaCheck = await createImageBitmap(illustration.image);
      actx.clearRect(0, 0, 8, 8);
      actx.drawImage(alphaCheck, 0, 0);
      eq(actx.getImageData(0, 0, 1, 1).data[3], 0, 'transparent pixel');
      alphaCheck.close();

      const photoBuffer = new Uint8Array(await fixture.arrayBuffer());
      const exif = Uint8Array.from([255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0]);
      const rotated = await prepareImage(new Blob([photoBuffer.subarray(0,2), exif, photoBuffer.subarray(2)], { type: 'image/jpeg' }));
      eq([rotated.width, rotated.height], [800,1200], 'EXIF orientation');
      await verifyImage(rotated, 'photos');
      const sanitized = new Uint8Array(await rotated.image.arrayBuffer());
      yes(!sanitized.some((byte,i) => byte === 69 && sanitized[i+1] === 120 && sanitized[i+2] === 105 && sanitized[i+3] === 102), 'EXIF removed');
      await rejects(() => prepareImage(new Blob(['fake'], { type: 'image/svg+xml' })), /JPEG/);
      const heic = new File([Uint8Array.from(fixtureBytes)], 'synthetic.heic', { type:'application/octet-stream' });
      eq(await inspectImageSource(heic), 'image/heic', 'synthetic HEIC detected by bytes even without MIME');
      let nativeHeic;
      try {
        const converted = await prepareImage(heic);
        eq([converted.width, converted.height], [64, 96], 'native HEIC dimensions');
        eq(converted.image.type, 'image/jpeg', 'native HEIC local conversion');
        await verifyImage(converted, 'photos');
        nativeHeic = 'decoded';
      } catch (error) {
        if (!error.message.includes('互換モード')) throw error;
        nativeHeic = 'decoder-unavailable; explicit compatible-picker error';
      }
      const noMime = new Blob([await fixture.arrayBuffer()]);
      eq(await inspectImageSource(noMime), 'image/jpeg', 'picker-converted JPEG with no MIME');
      const invalidPng = new Uint8Array(await transparent.arrayBuffer());
      new DataView(invalidPng.buffer).setUint32(16, 100000);
      const oversized = new Blob([invalidPng], {type:'image/png'});
      const originalDecoder = globalThis.createImageBitmap;
      let decodeCalled = false;
      globalThis.createImageBitmap = (...args) => {
        decodeCalled = true;
        return originalDecoder(...args);
      };
      try {
        await rejects(() => prepareImage(oversized, 'illustrations'), /寸法/);
        await rejects(() => verifyImage({ ...illustration, image: oversized }, 'illustrations'), /寸法/);
        yes(!decodeCalled, 'declared oversized images fail before native decoding');
      } finally { globalThis.createImageBitmap = originalDecoder; }
      console.log('PASS image review: ' + nativeHeic + '; oversized rejected before decoding');
      const fakeMetadata = new TextEncoder().encode('Exif\0\0FICTIONAL GPS, XMP and comment');
      const segment = marker => new Blob([Uint8Array.of(255,marker,0,fakeMetadata.length+2), fakeMetadata]);
      const changed = new Blob([rotated.image.slice(0,2), segment(225), segment(226), segment(237),
        rotated.image.slice(2,-2), segment(254), rotated.image.slice(-2)], { type:'image/jpeg' });
      await rejects(() => verifyImage({ ...rotated, image:changed }, 'photos'), /メタデータ/);
      const cleaned = await normalizeJpeg(changed);
      const bytesFor = async blob => Array.from(new Uint8Array(await blob.arrayBuffer()));
      eq(await bytesFor(cleaned.blob), await bytesFor(rotated.image), 'metadata removal leaves all coded pixels byte identical');
      eq([cleaned.width, cleaned.height], [800,1200], 'normalization preserves oriented frame dimensions');
      const originalToBlob = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function(callback, type, quality) {
        originalToBlob.call(this, blob => callback(new Blob([blob.slice(0,2), segment(225), blob.slice(2)],
          { type:'image/jpeg' })), type, quality);
      };
      try {
        const app1Canvas = await prepareImage(fixture);
        await verifyImage(app1Canvas, 'photos');
      } finally { HTMLCanvasElement.prototype.toBlob = originalToBlob; }
      const legacyDestination = await openFoundation('taitai-test-legacy-canvas-app1');
      const legacy = new Blob([Uint8Array.from(legacyJpegArchive)]);
      try {
        await restoreFoundation(legacyDestination, [legacy], 'fictional-jpeg-fixture-2026', { unpack:volumeParts });
        const archived = await legacyDestination.listRecords();
        eq(archived.length, 2, 'historical archive restores both records');
        eq((await legacyDestination.describe()).counts.photos, 2, 'historical archive restores both photos');
        const saved = await legacyDestination.getImage('photos', archived[0].photoIds[0]);
        yes((await normalizeJpeg(saved)).blob === saved, 'restored photo already sanitized');
        const priorLegacy = await legacyDestination.describe();
        await rejects(() => restoreFoundation(legacyDestination, [legacy], 'wrong-fixture-passphrase', { unpack:volumeParts }), /破損/);
        eq(await legacyDestination.describe(), priorLegacy, 'unsafe historical restore never switches active data');
        const malformed = new Blob([rotated.image.slice(0,2), Uint8Array.of(255,225,255,255), rotated.image.slice(2)], {type:'image/jpeg'});
        await rejects(() => normalizeJpeg(malformed), /形式/);
        const trailing = new Blob([rotated.image, Uint8Array.of(1)], {type:'image/jpeg'});
        await rejects(() => normalizeJpeg(trailing), /形式/);
      } finally { legacyDestination.close(); }
      console.log('PASS legacy WebKit-style APP1 backup, byte-identical coding, metadata at end of scans and early rejection');

      const artId = await db.addIllustration(transparent);
      await db.saveProfile({ id:'child', birthDate: '2023-01-15' }, { expectedRevision: (await db.describe()).revision });
      await db.saveSettings({ id:'appearance', theme:'natural', opacity:.2, headingId: artId, watermarkId: artId, showHeading:true, showWatermark:true },
        { expectedRevision: (await db.describe()).revision });
      const base = { kind: 'health', title: '架空の発熱と体重', body: '見本の本文。', occurred: exact, weightKg: 12.5 };
      const first = await db.saveRecord(base, { photos: Array(5).fill(fixture),
        events: [{ kind:'発熱', occurred:approx, value:38.2, unit:'度' }] });
      const other = await db.saveRecord({ ...base, title: '架空の年月記録', occurred: month });
      eq((await db.listRecords({ from:'2024-02-29', to:'2024-02-29' })).length, 2, 'overlap search');
      yes(!(await db.listRecords())[0].image && (await db.getRecord(first.id)).events[0].occurred.time.label === '午後', 'metadata only / health event');
      await rejects(() => second.saveRecord({ ...other, photoIds:[first.photoIds[0]] }, { expectedVersion:other.version, dataset:other.dataset }), /別の記録/);
      await rejects(() => db.saveRecord(base, { photos: Array(6).fill(fixture) }), /5枚/);
      const stopped = new AbortController(); stopped.abort();
      await rejects(() => db.saveRecord(base, { signal: stopped.signal }), /AbortError/);
      const middle = new AbortController();
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, ...args) {
        const result = put.call(this, value, ...args);
        if (this.name === 'records') middle.abort();
        return result;
      };
      try {
        await rejects(() => db.saveRecord({ ...first, title:'中断で残らない見本' },
          { dataset:first.dataset, expectedVersion:first.version, signal:middle.signal }), /AbortError/);
      } finally { IDBObjectStore.prototype.put = put; }
      eq((await db.getRecord(first.id)).title, first.title, 'aborted write retains title');
      eq((await db.getPreferences()).profile.birthDate, '2023-01-15', 'profile read');
      yes((await db.getImage('illustrations', artId, { thumbnail:true })).size, 'selective thumbnail read');
      console.log('PASS 2 CRUD prerequisites, image isolation, five-photo limit, EXIF orientation, transparency and safe abort');

      eq(await db.printStatus(first.id), 'unprinted', 'initial status');
      const oldSheet = await preparePrint(db, [first.id, other.id]);
      const viewer = openPreview(new Uint8Array(await oldSheet.file.arrayBuffer()));
      const pdf = await viewer.promise;
      eq(pdf.numPages, 2, 'combined PDF pages');
      const firstPage = await pdf.getPage(1);
      const extracted = (await firstPage.getTextContent()).items.map(item => item.str).join(' ');
      yes(extracted.includes('23:59 -05:00') && extracted.includes('午後') && extracted.includes('写真 5'), 'PDF precision and photos');
      const nextPage = await pdf.getPage(2);
      const partialText = (await nextPage.getTextContent()).items.map(item => item.str).join(' ');
      yes(partialText.includes('2024年2月') && partialText.includes('概算'), 'PDF approximated age');
      await viewer.destroy();
      eq(await db.printStatus(first.id), 'unprinted', 'generation not printed');
      await rejects(() => oldSheet.confirmPrinted({ confirmed: false }), /紙面/);
      const priorEvent = (await db.getRecord(first.id)).events[0];
      const unchangedEdit = await db.saveRecord(first, { expectedVersion:first.version, dataset:first.dataset, events:[priorEvent] });
      eq(unchangedEdit.version, first.version, 'no-op does not supersede a print version');
      const edit = await db.saveRecord(first, { expectedVersion:first.version, dataset:first.dataset, events:[{ ...priorEvent, value:37.4 }] });
      await rejects(() => second.saveRecord(first, { expectedVersion:first.version, dataset:first.dataset }), /更新/);
      await oldSheet.confirmPrinted({ confirmed:true });
      await rejects(() => oldSheet.confirmPrinted({ confirmed:true }), /紙面/);
      eq(await db.printStatus(first.id), 'reprint', 'old confirmed version');
      eq(await db.printStatus(other.id), 'printed', 'combined print other record');
      await (await preparePrint(db, [first.id])).confirmPrinted({ confirmed:true });
      eq(await db.printStatus(first.id), 'printed', 'latest print');
      const attachmentEdit = await db.saveRecord({ ...edit, photoIds: edit.photoIds.slice(1) },
        { expectedVersion:edit.version, dataset:edit.dataset });
      eq(await db.printStatus(first.id), 'reprint', 'attachment changed');
      eq((await db.describe()).counts.photos, 5, 'previous photo retained');
      const gone = await db.saveRecord({ ...base, title:'削除する見本' });
      await db.deleteRecord(gone.id, gone.version, { dataset: gone.dataset });
      yes(!(await db.getRecord(gone.id)), 'soft delete');
      eq(attachmentEdit.version, 3, 'stable revision');
      console.log('PASS 3 edit/conflict/delete, print PDF, explicit confirmation, three statuses and reprint');

      const secret = '架空の試験パスフレーズ-2026';
      const files = [];
      for await (const file of exportFoundation(db, secret, { framesPerPart: 3 })) files.push(file);
      const another = [];
      for await (const file of exportFoundation(db, secret, { framesPerPart: 3 })) another.push(file);
      yes(new Uint8Array(await files[0].slice(13,37).arrayBuffer()).some((value, i) => value !== new Uint8Array(24)[i]), 'random header nonzero');
      yes(await files[0].slice(13,37).text() !== await another[0].slice(13,37).text(), 'fresh salt/nonce');
      yes(!(await files[0].text()).includes(secret), 'passphrase not in file');
      const empty = await openFoundation('taitai-test-empty');
      const before = await empty.describe();
      const unchanged = async (fn, filter) => {
        const prior = await empty.describe();
        await rejects(fn, filter);
        eq(await empty.describe(), prior, 'former data stays active');
        eq((await empty.listPendingRestores()).length, 0, 'no incomplete restore visible');
      };
      await unchanged(() => restoreFoundation(empty, files.slice(1), secret), /欠落/);
      await unchanged(() => restoreFoundation(empty, [files[0], ...files], secret), /重複/);
      await unchanged(() => restoreFoundation(empty, [another[0], ...files.slice(1)], secret), /混在/);
      await unchanged(() => restoreFoundation(empty, files, 'invalid-password-1234'), /破損/);
      const corrupt = new Blob([files[0].slice(0,-1), Uint8Array.of((new Uint8Array(await files[0].slice(-1).arrayBuffer()))[0] ^ 255)]);
      await unchanged(() => restoreFoundation(empty, [corrupt,...files.slice(1)], secret), /破損/);
      const cancel = new AbortController();
      await unchanged(() => restoreFoundation(empty, files, secret, { signal:cancel.signal, onProgress:n => {if(n===3) cancel.abort();} }), /AbortError/);
      const quit = exportFoundation(db, secret, { framesPerPart: 2 });
      await quit.next();
      await db.saveRecord({ ...base, title:'同時更新の見本' });
      await rejects(() => quit.next(), /変更|更新/);
      const early = await openFoundation('taitai-audit-early-restore');
      const headerRaced = {
        ...early,
        async describe() {
          const previous = await early.describe();
          await early.saveRecord({ ...base, title:'復号準備中に保存した架空記録' });
          return previous;
        },
      };
      await rejects(() => restoreFoundation(headerRaced, files, secret), /開始後に既存データが更新/);
      eq((await early.listRecords())[0].title, '復号準備中に保存した架空記録', 'edit after initial snapshot kept');
      eq(await early.listPendingRestores(), [], 'early conflict does not allocate staging');
      early.close();
      console.log('PASS initial restore revision is checked before staging');
      const restoreCollision = openFoundation('taitai-test-empty');
      let saveDuringRestore;
      await rejects(() => restoreFoundation(empty, files, secret, { onProgress(n) {
        if (n === 2) saveDuringRestore = restoreCollision.then(otherDb => otherDb.saveRecord({ ...base, title:'別画面で保存した見本' }));
      }}), /既存データが更新/);
      await saveDuringRestore;
      yes((await empty.listRecords()).some(row => row.title === '別画面で保存した見本'), 'simultaneous edit survives');
      eq(await empty.listPendingRestores(), [], 'failed staging cleared');
      const oldFixture = await oldArchive.exportArchive((await getState()).snapshot, secret);
      await unchanged(() => restoreFoundation(empty, oldFixture, secret), /試作バックアップ/);
      const clean = await openFoundation('taitai-test-clean');
      await restoreFoundation(clean, [...files].reverse(), secret);
      eq((await clean.getRecord(first.id)).occurred, exact, 'restore original precision');
      eq(await clean.printStatus(first.id), 'reprint', 'restore print history');
      const cleanArea = await clean.describe();
      eq(cleanArea.counts, { profiles:1,records:3,healthEvents:1,photos:5,illustrations:1,settings:1,printJobs:2 }, 'all categories restored');
      eq((await clean.listRecords()).length, 2, 'tombstone hidden');
      const recovered = await clean.capturePrint([first.id]);
      const source = await db.capturePrint([first.id]);
      const digest = async blob => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())));
      eq(await digest(recovered.entries[0].photos[0]), await digest(source.entries[0].photos[0]), 'image bytes unchanged');
      await restoreFoundation(clean, files, secret);
      eq((await clean.describe()).counts, cleanArea.counts, 'repeated restore does not duplicate rows');
      yes((await clean.listRetainedDatasets()).some(entry => entry.set === cleanArea.set), 'previous data retained');
      await rejects(() => clean.discardRetainedDataset(cleanArea.set), /確認/);
      eq(await clean.discardRetainedDataset(cleanArea.set, { confirmed:true }), true, 'explicit guarded cleanup');
      eq(await clean.discardRetainedDataset((await clean.describe()).set, { confirmed:true }), false, 'cannot delete active area');
      yes((await empty.describe()).set === before.set, 'conflict never switched former dataset');
      const broken = await empty.startRestore();
      const bad = { ...first, photoIds:['missing-photo'] };
      await empty.stageRow(broken, 'records', bad);
      await rejects(() => empty.stageRow(broken, 'records', bad), /ConstraintError/);
      await rejects(() => empty.finishRestore(broken, { profiles:0,records:1,healthEvents:0,photos:0,illustrations:0,settings:0,printJobs:0 }), /関連/);
      eq((await empty.describe()).set, before.set, 'orphan references never activate');
      eq(await empty.discardRestore(broken.id), true, 'abandoned staging cleanup');
      console.log('PASS 4 all-store authenticated backup, fresh salts, atomic restore, repeated restore, failed/canceled/competing restore and guarded cleanup');

      const large = await openFoundation('taitai-test-large');
      const largeDestination = await openFoundation('taitai-test-large-dest');
      const noise = document.createElement('canvas');
      noise.width = 800; noise.height = 600;
      const context2d = noise.getContext('2d');
      const pixels = new ImageData(800,600);
      let random = 0x5a23b51d;
      for (let i = 0; i < pixels.data.length; i += 4) {
        random ^= random << 13; random ^= random >>> 17; random ^= random << 5;
        pixels.data[i] = random; pixels.data[i+1] = random >>> 8; pixels.data[i+2] = random >>> 16; pixels.data[i+3] = 255;
      }
      context2d.putImageData(pixels,0,0);
      const noisyPhoto = await new Promise(ok => noise.toBlob(ok,'image/jpeg',.94));
      for (let i = 0; i < 40; i++) await large.saveRecord({ ...base, title:'大容量の架空記録 ' + i },
        { photos: [noisyPhoto, noisyPhoto, noisyPhoto] });
      const big = [];
      let maxHeap = 0;
      const sample = () => { maxHeap = Math.max(maxHeap, performance.memory?.usedJSHeapSize ?? 0); };
      const initialHeap = performance.memory?.usedJSHeapSize ?? null;
      const clock = performance.now();
      for await (const part of exportFoundation(large, secret)) { big.push(part); sample(); }
      const exported = performance.now();
      await restoreFoundation(largeDestination, big.reverse(), secret, { onProgress:sample });
      const imported = performance.now();
      const sizes = big.map(part=>part.size);
      const expected = (await large.describe()).counts;
      eq((await largeDestination.describe()).counts, expected, 'large restore counts');
      const restoredRows = await largeDestination.listRecords();
      const originalRows = await large.listRecords();
      eq(restoredRows.map(r => [r.id,r.title,r.version]), originalRows.map(r => [r.id,r.title,r.version]), 'large record identities');
      const one = (await largeDestination.capturePrint([restoredRows[0].id])).entries[0];
      eq(one.photos.length, 3, 'large restored photo relation');
      eq(await digest(one.photos[0]), await digest((await large.capturePrint([originalRows[0].id])).entries[0].photos[0]), 'large restored bytes');
      const total = sizes.reduce((a,b)=>a+b,0);
      yes(total > 32 * 1024 * 1024, 'larger than prototype');
      console.log('PASS 5 large archive: ' + JSON.stringify({ records:40, photos:120, parts:sizes.length, totalBytes:total,
        largestPart: Math.max(...sizes), exportMs: Math.round(exported-clock), restoreMs:Math.round(imported-exported), initialHeap, maxHeap }));
      const small = await exportVolumes(clean, secret);
      eq(small.files.length, 1, 'small backup has a single file');
      eq((await clean.backupStatus()).last, undefined, 'generating does not confirm saved');
      await rejects(() => clean.confirmBackup(small.snapshot), /確認/);
      await clean.confirmBackup(small.snapshot, { confirmed:true });
      eq((await clean.backupStatus()).changed, false, 'confirmed snapshot is current');
      await clean.saveRecord(base);
      eq((await clean.backupStatus()).changed, true, 'mutation marks confirmed backup stale');
      const scratch = await scratchDirectory();
      const staging = await clean.startRestore();
      try {
        const busy = await clean.runRestore(() => clean.capacityReport());
        eq(busy.find(area => area.id === staging.id).type, 'pending', 'live restore cannot be reclaimed');
        eq(await clean.runRestore(() => clean.discardArea({ id:staging.id, type:'abandoned' }, true)), false, 'rechecks live lock before deleting');
        const areas = await clean.capacityReport();
        const orphan = areas.find(area => area.id === staging.id);
        eq(orphan.type, 'abandoned', 'stopped restore can be reclaimed');
        await rejects(() => clean.discardArea(orphan), /確認/);
        eq(await clean.discardArea(orphan, true), true, 'confirmed removal reclaims abandoned staging');
        eq(await clean.discardArea(areas.find(area => area.type === 'active'), true), false, 'active cleanup denied');
      } finally { await clean.discardRestore(staging.id); }
      const bundleRead = (destination, input, password = secret, options) =>
        restoreFoundation(destination, input, password, { unpack:volumeParts, ...options });
      const unpacked = [];
      for await (const part of volumeParts(small.files)) unpacked.push(part);
      eq(unpacked.length > 0, true, 'inner parts exposed for legacy readers');
      await restoreFoundation(clean, unpacked, secret);
      eq((await clean.backupStatus()).changed, true, 'restore is a new dataset');
      eq((await clean.describe()).counts, cleanArea.counts, 'legacy reader restored original encrypted frames');
      const corruptLength = new Blob([small.files[0].slice(0,8), Uint8Array.of(255,255,255,255), small.files[0].slice(12)]);
      await unchanged(() => bundleRead(empty, [corruptLength]), /容器/);
      const tamperByte = (new Uint8Array(await small.files[0].slice(-1).arrayBuffer()))[0] ^ 255;
      const badBundle = new Blob([small.files[0].slice(0,-1), Uint8Array.of(tamperByte)]);
      await unchanged(() => bundleRead(empty, [badBundle]), /破損/);
      await unchanged(() => bundleRead(empty, small.files, 'not-correct-123456'), /破損/);
      const bundleCancel = new AbortController();
      await unchanged(() => bundleRead(empty, small.files, secret, {
        signal:bundleCancel.signal, onProgress:n => { if (n===2) bundleCancel.abort(); }
      }), /AbortError/);
      // Exercises the iPhone-oriented sync worker route using a real OPFS handle.
      const workerDirectory = {
        getFileHandle: async (...args) => {
          const handle = await scratch.getFileHandle(...args);
          Object.defineProperty(handle, 'createWritable', { value:undefined });
          return handle;
        },
        removeEntry: (...args) => scratch.removeEntry(...args),
      };
      const workerExport = await exportVolumes(clean, secret, { directory:workerDirectory });
      try { await bundleRead(clean, workerExport.files); }
      finally { for (const name of workerExport.names) await scratch.removeEntry(name); }
      console.log('PASS aggregate safety, legacy compatibility, backup confirmation, forced worker writer and guarded reclamation');

      const bulk = await openFoundation('taitai-volume-bulk');
      const bulkDest = await openFoundation('taitai-volume-bulk-dest');
      for (const targetMB of [100, 500]) {
        console.log('PASS bulk run started ' + targetMB + ' MB');
        const start = performance.now();
        await generateSamples(bulk, targetMB);
        const created = performance.now();
        const logical = (await bulk.capacityReport()).find(area => area.type === 'active').bytes;
        eq(logical >= targetMB * 1000 ** 2, true, 'synthetic study reached requested data size');
        const archive = await exportVolumes(bulk, secret, { directory:scratch, onProgress:sample });
        const sealedAt = performance.now();
        const sizes = archive.files.map(file => file.size);
        eq(sizes.length, targetMB === 100 ? 1 : 2, 'user-visible file count');
        if (sizes.length > 1) {
          await unchanged(() => bundleRead(empty, archive.files.slice(1)), /欠落/);
          await unchanged(() => bundleRead(empty, [archive.files[0], ...archive.files]), /重複/);
        }
        await bundleRead(bulkDest, [...archive.files].reverse(), secret, { onProgress:sample });
        const restored = performance.now();
        const result = await bulkDest.describe();
        eq(result.counts, (await bulk.describe()).counts, 'full-size restored counts');
        const originalRecord = (await bulk.listRecords())[0];
        const restoredPhoto = await bulkDest.getImage('photos', originalRecord.photoIds[0]);
        eq(await digest(restoredPhoto), await digest(await bulk.getImage('photos', originalRecord.photoIds[0])), 'image bytes intact');
        console.log('PASS aggregate volume ' + JSON.stringify({ targetMB, logical, files:sizes, records:result.counts.records,
          photos:result.counts.photos, generateMs:Math.round(created-start), exportMs:Math.round(sealedAt-created),
          restoreMs:Math.round(restored-sealedAt), maxHeap }));
        for (const name of archive.names) await scratch.removeEntry(name);
        for (const retained of await bulkDest.listRetainedDatasets()) await bulkDest.discardRetainedDataset(retained.set, {confirmed:true});
      }
      bulk.close();
      bulkDest.close();

      const quotaSource = await openFoundation('taitai-quota-source');
      await quotaSource.saveRecord(base, { photos:[noisyPhoto,noisyPhoto,noisyPhoto,noisyPhoto,noisyPhoto] });
      const quotaFiles = [];
      for await (const part of exportFoundation(quotaSource, secret, { framesPerPart:2 })) {
        const bytes = new Uint8Array(await part.arrayBuffer());
        let binary = '';
        for (let i=0;i<bytes.length;i+=16384) binary += String.fromCharCode(...bytes.subarray(i,i+16384));
        quotaFiles.push(btoa(binary));
      }
      quotaSource.close();
      (await restoreCollision).close();
      for (const database of [db,second,empty,clean,large,largeDestination]) database.close();
      return { oldRevision:(await getState()).revision, quotaFiles };
    }, { fixtureBytes:heicFixture, legacyJpegArchive });
    assert.equal(results.oldRevision, prior);

    const quota = await browser.newContext();
    const limited = await quota.newPage();
    const cdp = await quota.newCDPSession(limited);
    await limited.route(origin + '/quota.html', r => r.fulfill({ body:'<!doctype html><link rel=icon href=/assets/icon-192.png>',contentType:'text/html' }));
    await limited.goto(origin + '/quota.html');
    await cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 700 * 1024 });
    assert((await cdp.send('Storage.getUsageAndQuota',{origin})).overrideActive);
    const result = await limited.evaluate(async encodedFiles => {
      const {openFoundation}=await import('/foundation/database.js');
      const {restoreFoundation}=await import('/foundation/backup.js');
      const {volumeParts}=await import('/foundation/volumes.js');
      const db=await openFoundation('taitai-quota-stage3');
      const old=await db.saveRecord({kind:'daily',title:'元の見本',occurred:{precision:'unknown'}});
      const prior=await db.describe();
      const noise=document.createElement('canvas');
      noise.width=1200;noise.height=1000;
      const draw=noise.getContext('2d'), data=draw.createImageData(1200,1000);
      for(let i=0;i<data.data.length;i+=65536) crypto.getRandomValues(data.data.subarray(i,i+65536));
      for(let i=3;i<data.data.length;i+=4)data.data[i]=255;
      draw.putImageData(data,0,0);
      const photo=await new Promise(ok=>noise.toBlob(ok,'image/jpeg',.95));
      let failure;
      try{await db.saveRecord(old,{dataset:old.dataset,expectedVersion:old.version,photos:Array(5).fill(photo)});}catch(e){failure=e.name;}
      const now=await db.describe();
      const opened=await db.getRecord(old.id);
      const archive = encodedFiles.map(encoded => new Blob([Uint8Array.from(atob(encoded), char=>char.charCodeAt(0))]));
      let restoreFailure;
      const wrapped = new Blob(['TTVOL001', ...archive.flatMap(file => {
        const length = new Uint8Array(4);
        new DataView(length.buffer).setUint32(0, file.size);
        return [length, file];
      })]);
      try { await restoreFoundation(db, [wrapped], '架空の試験パスフレーズ-2026', { unpack:volumeParts }); } catch (e) { restoreFailure = e.name; }
      const restored = await db.describe();
      const staged = await db.listPendingRestores();
      db.close();
      return {failure, unchanged:now.revision===prior.revision, version:opened.version, photos:now.counts.photos,
        restoreFailure, restoreUnchanged:restored.revision===prior.revision, staged:staged.length};
    }, results.quotaFiles);
    assert.deepEqual(result,{failure:'QuotaExceededError',unchanged:true,version:1,photos:0,
      restoreFailure:'QuotaExceededError',restoreUnchanged:true,staged:0});
    await quota.close();
    console.log('PASS 6 browser-enforced simulated quota aborts entire save and staged restore');

    const readFormal = () => page.evaluate(async () => {
      const { openFoundation } = await import('/foundation/database.js');
      const db = await openFoundation();
      try { return await db.describe(); } finally { db.close(); }
    });
    const formalBefore = await readFormal();
    await page.goto(origin + '/foundation-lab.html');
    const release = readFileSync(root+'/app-version.js','utf8').match(/[a-f0-9]{20}/)[0];
    const versionStatus = page.locator('#build-status').filter({ hasText:`アプリ版 ${release} ／ Service Worker版 ${release} ／ 版一致` });
    await versionStatus.waitFor();
    await page.getByRole('button',{name:'写真付きの見本を追加'}).click();
    await page.getByText('見本を保存しました。',{exact:true}).waitFor();
    await page.locator('#lab-compatible').setInputFiles({
      name: 'synthetic-picker-export.jpg', mimeType: 'application/octet-stream',
      buffer: readFileSync(root + '/assets/sample-1.jpg')
    });
    await page.locator('#lab-save-photo').click();
    await page.getByText('image/jpeg を端末内で変換して保存しました。',{exact:true}).waitFor();
    await page.getByRole('img',{name:'最新の試験写真'}).waitFor();
    await page.locator('#lab-password').fill('架空のUI試験パスフレーズ');
    await page.locator('#lab-export').click();
    const save = page.getByRole('link',{name:'バックアップを保存',exact:true});
    await save.waitFor();
    assert.match(await page.locator('#lab-backup-state').textContent(),/まだありません/);
    const downloading = page.waitForEvent('download');
    await save.click();
    const downloaded = await downloading;
    assert.match(downloaded.suggestedFilename(),/\.taitai$/);
    const acceptDialog = () => page.once('dialog', dialog => dialog.accept());
    acceptDialog();
    await page.locator('#lab-saved').click();
    await page.getByText('保存確認を記録しました。',{exact:true}).waitFor();
    assert.match(await page.locator('#lab-backup-state').textContent(),/変更なし/);
    await page.locator('#lab-edit').click();
    await page.getByText('保存版を更新しました。',{exact:true}).waitFor();
    assert.match(await page.locator('#lab-backup-state').textContent(),/変更あり/);
    await page.locator('#lab-input').setInputFiles(await downloaded.path());
    await page.locator('#lab-password').fill('架空のUI試験パスフレーズ');
    acceptDialog();
    await page.locator('#lab-import').click();
    await page.locator('#lab-restore-result').getByText(/復元前 記録 2件、写真 2枚 ／ 復元後 記録 2件、写真 2枚/).waitFor();
    await page.locator('#lab-input').setInputFiles(await downloaded.path());
    await page.locator('#lab-password').fill('誤った架空のUI試験パスフレーズ');
    acceptDialog();
    await page.locator('#lab-import').click();
    await page.locator('#lab-restore-result').getByText(/復元できませんでした。.*破損/).waitFor();
    assert.match(await page.locator('#lab-counts').textContent(), /記録 2件、写真 2枚/);
    await page.locator('#lab-capacity').click();
    await page.getByText(/^旧データ/).waitFor();
    assert.deepEqual(await readFormal(), formalBefore);
    console.log('PASS lab end-to-end download, explicit save confirmation, restore counts and formal DB separation');

    await context.setOffline(true);
    await page.reload();
    await versionStatus.waitFor();
    await page.getByRole('button',{name:'まとめPDFを生成'}).click();
    await page.getByRole('link',{name:'A4 PDFを保存'}).waitFor();
    assert.equal(await page.evaluate(async()=> (await (await import('/storage.js')).getState()).revision),prior);
    assert.deepEqual(external,[]);
    assert.deepEqual(errors,[]);
    const assets = JSON.parse(readFileSync(root+'/sw.js','utf8').match(/^const assets = (.*);$/m)[1]);
    const allow = new Set(['/', '/sw.js', ...assets.map(([file])=>'/' + file)]);
    assert(traffic.every(r=>r.method === 'GET' && !r.payload && allow.has(r.path)),JSON.stringify(traffic.filter(r=>!allow.has(r.path))));
    console.log('PASS 7 lab UI offline, legacy DB intact, only static same-origin requests: ' + traffic.length);
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error=>{ console.error(error); process.exitCode=1; });
