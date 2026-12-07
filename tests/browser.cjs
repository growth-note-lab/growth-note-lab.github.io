const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { readFile, mkdtemp, rm, writeFile } = require('node:fs/promises');
const { spawnSync } = require('node:child_process');
const { createServer } = require('node:http');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../public');
const baseline = process.env.TAITAI_BASELINE_DIR;
let useBaseline = false;
const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.css': 'text/css', '.ttf': 'font/ttf', '.png': 'image/png', '.jpg': 'image/jpeg' };
const requests = [];
let tamper = false;
let servesUpdate = false;
let tamperedResponses = 0;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  requests.push({ method: req.method, url: req.url, body: Boolean(req.headers['content-length'] || req.headers['transfer-encoding']) });
  let relative = url.pathname.startsWith('/prototype/') ? url.pathname.slice('/prototype/'.length) : '';
  if (!relative && url.pathname === '/prototype/') relative = 'index.html';
  const servedRoot = useBaseline ? path.resolve(baseline) : root;
  const filename = path.join(servedRoot, relative);
  if (!filename.startsWith(servedRoot + path.sep) || req.method !== 'GET' || url.search) return res.writeHead(404).end();
  try {
    let asset = await readFile(filename);
    if (relative === 'sw.js' && servesUpdate) asset = Buffer.from(asset.toString().replace(/const version = prefix \+ '([a-f0-9]+)'/, "const version = prefix + '$1-test-update'"));
    if (relative === 'style.css' && tamper) {
      tamperedResponses++;
      asset = Buffer.concat([asset, Buffer.from('/* tampered */')]);
    }
    res.writeHead(200, { 'Content-Type': contentTypes[path.extname(filename)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(asset);
  } catch { res.writeHead(404).end(); }
});
const password = '架空パスフレーズ長め-12345';
const status = (page, selector, phrase) => page.locator(selector).getByText(phrase, { exact: false }).waitFor();
const button = (page, name) => page.getByRole('button', { name, exact: true });
async function download(page, locator, destination) {
  const pending = page.waitForEvent('download');
  await locator.click();
  await (await pending).saveAs(destination);
}

(async () => {
  const output = process.env.GROWTH_TEST_OUTPUT || await mkdtemp(path.join(os.tmpdir(), 'growth-pwa-acceptance-'));
  let browser;
  try {
    await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const url = origin + '/prototype/';
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || (require('node:fs').existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
    const external = [], pageErrors = [];
    context.on('request', request => {
      if (/^https?:/.test(request.url()) && !request.url().startsWith(origin + '/')) external.push(request.url());
    });
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(url);
    await status(page, 'body', 'オフラインで使えます');
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    const appVersion = (await readFile(path.join(root,'app-version.js'),'utf8')).match(/[a-f0-9]{20}/)[0];
    const matching = `アプリ版 ${appVersion} ／ Service Worker版 ${appVersion} ／ 版一致`;
    await status(page,'body',matching);
    // Simulate a different version response on the actual controller's local message port.
    const differentVersion = '0123456789abcdef0123';
    await page.evaluate(version => {
      navigator.serviceWorker.controller.postMessage = (message, [port]) => {
        if (message === 'taitai-version') port.postMessage(version);
      };
      window.dispatchEvent(new Event('pageshow'));
    },differentVersion);
    await status(page,'body',`アプリ版 ${appVersion} ／ Service Worker版 ${differentVersion} ／ 版不一致`);
    await page.evaluate(() => {
      delete navigator.serviceWorker.controller.postMessage;
      window.dispatchEvent(new Event('pageshow'));
    });
    await status(page,'body',matching);
    console.log('PASS running app and controller version display with genuine and simulated replies');
    assert.equal(await page.locator('#records li').count(), 4);
    await page.getByText('実機検証用・架空データ専用', { exact: true }).waitFor();
    assert.match(await page.title(), /^たいたい/);
    const manifest = JSON.parse(await readFile(path.join(root, 'app.webmanifest'), 'utf8'));
    assert.deepEqual([manifest.id, manifest.start_url, manifest.scope, manifest.display], ['./', './', './', 'standalone']);
    assert.equal(manifest.short_name, 'たいたい');
    assert.equal(await page.locator('input[type=file]').count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.screenshot({ path: path.join(output, 'home.png'), fullPage: true });

    const cases = [
      ['growth', '身長・体重の記録のPDFを作る', '身長', 0, 1],
      ['illness', '発熱と嘔吐の経過のPDFを作る', '嘔吐', 0, 1],
      ['photos', '写真で残す成長記録のPDFを作る', '見本写真 5', 5, 1],
      ['letter', '娘への手紙のPDFを作る', '手紙の結び', 0, 2],
      ['timeline', 'まとめてPDFを作る', '成長のあゆみ', 5, 5],
    ];
    for (const [id, label, content, photos, minPages] of cases) {
      await button(page, label).click();
      await page.locator('#pdf-canvas:visible').waitFor({ timeout: 30000 });
      const file = path.join(output, id + '.pdf');
      await download(page, page.locator('#pdf-download'), file);
      const tool = (program, ...args) => {
        const result = spawnSync(program, args, { encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr || String(result.error));
        assert.doesNotMatch(result.stderr, /invalid|syntax error/i);
        return result.stdout;
      };
      const info = tool('pdfinfo', file);
      assert.match(info, /Page size:\s+595\.28 x 841\.89 pts \(A4\)/);
      assert(Number(info.match(/Pages:\s+(\d+)/)[1]) >= minPages);
      assert(tool('pdftotext', file, '-').includes(content));
      const xPositions = [...tool('pdftotext', '-bbox', file, '-').matchAll(/<word xMin="([^"]+)"/g)].map(match => Number(match[1]));
      assert(Math.abs(Math.min(...xPositions) - 20 * 72 / 25.4) < .01, 'Expected 20 mm left text margin');
      assert.match(tool('pdffonts', file), /CID TrueType.+yes\s+no\s+yes/);
      const images = tool('pdfimages', '-list', file).split('\n').filter(line => /\bimage\s+1200\s+800\b/.test(line));
      assert.equal(images.length, photos);
      if (id === 'letter') {
        await button(page, '次のページ').click();
        await page.waitForFunction(() => document.querySelector('#page-label').textContent.startsWith('2 /'));
      }
      if (id === 'photos') await page.locator('#preview').screenshot({ path: path.join(output, 'preview.png') });
      if (id === 'timeline') {
        assert.match(await page.locator('#timeline-status').textContent(), /未印刷/);
        await button(page, '印刷を確認後、印刷済みにする').click();
        await status(page, '#preview', '印刷済みを記録しました');
        tool('pdftoppm', '-gray', '-r', '85', '-png', file, path.join(output, 'gray'));
      }
      await button(page, '閉じる').click();
    }
    console.log('PASS A4 PDF ×5, searchable Japanese, embedded TrueType, five JPEGs, grayscale render, pagination and print status');

    const typography = await page.evaluate(async () => {
      const { wrapJapanese, unsupportedCharacters, makePdf } = await import('./print.js');
      const { getState } = await import('./storage.js');
      const { snapshot } = await getState();
      const wrap = value => wrapJapanese(value, x => Array.from(x).length, 5);
      const results = {};
      for (const char of ['髙', '﨑', '𠮷', '\u{E0100}', '🙂']) {
        const record = { ...snapshot.records[0], text: char };
        try { await makePdf({ ...snapshot, records: [record] }, record.id); results[char] = 'render'; }
        catch (error) { results[char] = /U\+/.test(error.message) ? 'reject' : error.message; }
      }
      return { start: wrap('あいうえお、かき'), end: wrap('あいうえ「おか」'), results,
        unhandled: unsupportedCharacters('あ\u{E0100}', new Set([0x3042, 0xe0100])) };
    });
    assert.equal(typography.start[1][0], 'お');
    assert.equal(typography.end[1][0], '「');
    assert.equal(typography.results['\u{E0100}'], 'reject');
    assert.equal(typography.results['🙂'], 'reject');
    assert(typography.unhandled.length);
    for (const char of ['髙', '﨑', '𠮷']) assert(['render', 'reject'].includes(typography.results[char]));
    console.log('PASS Japanese line breaks and variant / unsupported character decisions', typography.results);

    await button(page, 'バックアップを保存').click();
    await page.locator('#password').fill(password);
    await page.locator('#password-confirm').fill(password);
    await button(page, '暗号化ファイルを作る').click();
    await status(page, '#backup-dialog', '暗号化ファイルができました');
    const backup = path.join(output, 'fixture.growthbackup');
    await download(page, page.getByRole('link', { name: 'ファイルを保存', exact: true }), backup);
    const sealed = await readFile(backup);
    for (const word of ['発熱と嘔吐', '手紙の結び', password]) assert(!sealed.includes(Buffer.from(word)));
    await button(page, '閉じる').click();

    await button(page, 'まとめてPDFを作る').click();
    await button(page, '印刷済みを取り消す').click();
    await status(page, '#preview', '未印刷に戻しました');
    await button(page, '閉じる').click();
    await button(page, 'バックアップから戻す').click();
    await page.locator('#archive-input').setInputFiles(backup);
    await page.locator('#password').fill('invalid-password');
    await button(page, '内容を確認する').click();
    await status(page, '#backup-dialog', 'パスフレーズが違うか');
    assert.match(await page.locator('#timeline-status').textContent(), /未印刷/);
    await page.locator('#password').fill(password);
    page.once('dialog', dialog => dialog.dismiss());
    await button(page, '内容を確認する').click();
    await status(page, '#backup-dialog', '復元を中止しました');
    assert.match(await page.locator('#timeline-status').textContent(), /未印刷/);
    await page.locator('#password').fill(password);
    page.once('dialog', dialog => dialog.accept());
    await button(page, '内容を確認する').click();
    await status(page, '#backup-dialog', '4件の記録と印刷状況を復元しました');
    assert.match(await page.locator('#timeline-status').textContent(), /印刷済み/);
    await button(page, '閉じる').click();

    const archive = await page.evaluate(async password => {
      const { getState, commitSnapshot } = await import('./storage.js');
      const { exportArchive, importArchive } = await import('./archive.js');
      const state = await getState();
      const photos = state.snapshot.records.find(r => r.id === 'photos').photos;
      const fixtureSize = 300 * 1024;
      const largePhotos = await Promise.all(photos.map(async photo => {
        const jpg = new Uint8Array(await photo.arrayBuffer());
        const padded = new Uint8Array(fixtureSize);
        padded.set(jpg.subarray(0, 2));
        let position = 2;
        let remaining = fixtureSize - jpg.length;
        while (remaining) {
          const size = Math.min(60000, remaining);
          if (size < 4) throw Error('Invalid fixture padding');
          padded.set([255, 254, (size - 2) >> 8, (size - 2) & 255], position);
          position += size;
          remaining -= size;
        }
        padded.set(jpg.subarray(2), position);
        return new Blob([padded], { type: 'image/jpeg' });
      }));
      const snapshot = { ...state.snapshot, records: [...state.snapshot.records.filter(r => r.kind !== 'photos'),
        ...Array.from({ length: 18 }, (_, i) => ({ id: 'fixture-' + i, kind: 'photos', date: '2026-09-01', title: '架空', text: '復元検証', photos: largePhotos }))] };
      const start = performance.now();
      const files = await exportArchive(snapshot, password);
      const exportMs = Math.round(performance.now() - start);
      const unchanged = async fn => {
        let rejected = false;
        try { await fn(); } catch { rejected = true; }
        if (!rejected || (await getState()).revision !== state.revision) throw Error('Rejection or original state check failed');
      };
      await unchanged(() => importArchive(files.slice(1), password));
      await unchanged(() => importArchive([files[0], ...files.slice(0, -1)], password));
      await unchanged(() => importArchive([new Blob([files[0].slice(0, -1), Uint8Array.of(5)]), ...files.slice(1)], password));
      await unchanged(() => importArchive([files[0].slice(0, -1), ...files.slice(1)], password));
      const cancel = new AbortController();
      await unchanged(() => importArchive(files, password, { signal: cancel.signal, onProgress: done => { if (done === 2) cancel.abort(); } }));
      await unchanged(() => commitSnapshot(snapshot, state.revision, cancel.signal));
      await unchanged(() => commitSnapshot(snapshot, 'obsolete'));
      const beforeRestore = performance.now();
      const restored = await importArchive([...files].reverse(), password);
      const restoreMs = Math.round(performance.now() - beforeRestore);
      const sourceBytes = await largePhotos[0].arrayBuffer();
      const restoredBytes = await restored.records.at(-1).photos[0].arrayBuffer();
      const hash = async source => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', source))).join(',');
      if (await hash(sourceBytes) !== await hash(restoredBytes)) throw Error('Attachment mismatch');
      return { files: files.length, count: restored.records.length, size: files.reduce((total, file) => total + file.size, 0), exportMs, restoreMs };
    }, password);
    assert.equal(archive.count, 21);
    assert(archive.files >= 3);
    console.log('PASS backup UI, encryption, photos, corruption, truncation, missing/duplicate parts, cancellation, reverse order and stale restore', archive);

    const quotaContext = await browser.newContext();
    const quotaPage = await quotaContext.newPage();
    await quotaPage.route('**/quota', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await quotaPage.goto(origin + '/quota');
    const quota = await quotaContext.newCDPSession(quotaPage);
    await quota.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 12 * 1024 * 1024 });
    const limit = await quota.send('Storage.getUsageAndQuota', { origin });
    assert(limit.overrideActive && limit.quota === 12 * 1024 * 1024);
    await quotaPage.goto(url);
    await quotaPage.locator('#records li').first().waitFor();
    const quotaResult = await quotaPage.evaluate(async () => {
      const { getState, commitSnapshot } = await import('./storage.js');
      const state = await getState();
      const base = state.snapshot.records.find(record => record.id === 'photos');
      const makeImage = () => {
        const bytes = new Uint8Array(2 * 1024 * 1024);
        for (let offset = 0; offset < bytes.length; offset += 65536) crypto.getRandomValues(bytes.subarray(offset, offset + 65536));
        return new Blob([bytes], { type: 'image/jpeg' });
      };
      const records = Array.from({ length: 2 }, (_, index) => ({ ...base, id: 'quota-' + index, photos: Array.from({ length: 5 }, makeImage) }));
      try { await commitSnapshot({ ...state.snapshot, records }, state.revision); }
      catch (error) {
        const saved = await getState();
        return { name: error.name, unchanged: saved.revision === state.revision, count: saved.snapshot.records.length };
      }
    });
    assert.deepEqual(quotaResult, { name: 'QuotaExceededError', unchanged: true, count: 4 });
    await quotaContext.close();

    await context.setOffline(true);
    await page.reload();
    await status(page, 'body', 'オフラインで使用中');
    await status(page,'body',matching);
    assert.match(await page.locator('#timeline-status').textContent(), /印刷済み/);
    await button(page, 'まとめてPDFを作る').click();
    await page.locator('#pdf-canvas:visible').waitFor();
    await button(page, '閉じる').click();
    await context.setOffline(false);

    const originalCache = await page.evaluate(async () => (await caches.keys()).filter(x => x.startsWith('growth-notebook-')));
    servesUpdate = true;
    tamper = true;
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => registration.update()));
    for (let retry = 0; !tamperedResponses && retry < 100; retry++) await new Promise(resolve => setTimeout(resolve, 100));
    assert(tamperedResponses > 0, 'Update must attempt to fetch the tampered asset');
    await page.waitForFunction(async expected => {
    const registration = await navigator.serviceWorker.getRegistration();
      const retained = await caches.keys();
      return !registration.installing && !registration.waiting && retained.length === expected.length &&
        retained.every(key => expected.includes(key));
    }, originalCache);
    assert.deepEqual(await page.evaluate(() => caches.keys()), originalCache);
    tamper = false;
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => registration.update()));
    await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).waiting);
    assert.equal((await page.evaluate(() => caches.keys())).length, originalCache.length + 1);
    await status(page,'body',matching);
    const upgradePage = await context.newPage();
    await page.close();
    await upgradePage.goto(url);
    await status(upgradePage, 'body', 'オフラインで使えます');
    await upgradePage.waitForFunction(async () => (await caches.keys()).every(key => key.endsWith('-test-update')));
    assert.match(await upgradePage.locator('#timeline-status').textContent(), /印刷済み/);
    await context.setOffline(true);
    await upgradePage.reload();
    await status(upgradePage, 'body', 'オフラインで使用中');
    assert.equal(await upgradePage.locator('#records li').count(), 4);
    const guard = await upgradePage.evaluate(async () => {
      const { openPreview, renderPreviewPage } = await import('./viewer.js');
      let rejected = false;
      try { openPreview('https://example.invalid/test.pdf'); } catch (error) { rejected = error instanceof TypeError; }
      const annotationMode = renderPreviewPage({ render: options => options.annotationMode }, {}, {});
      const { AnnotationMode, version } = await import('./vendor/pdf.min.mjs');
      const { getState, commitSnapshot } = await import('./storage.js');
      const state = await getState();
      const records = state.snapshot.records.map((record, index) => index ? record : { ...record, title: '<b>架空の文字表示</b>' });
      await commitSnapshot({ ...state.snapshot, records }, state.revision);
      return { rejected, annotationDisabled: annotationMode === AnnotationMode.DISABLE, version };
    });
    assert.deepEqual(guard, { rejected: true, annotationDisabled: true, version: '6.5.438' });
    await upgradePage.reload();
    assert.equal(await upgradePage.getByRole('heading', { name: '<b>架空の文字表示</b>', exact: true }).count(), 1);
    assert.equal(await upgradePage.locator('#records h3 b').count(), 0);
    console.log('PASS viewer policy, PWA identity, A4 left margin and inert display of imported title');

    if (baseline) {
      const baselineManifest = JSON.parse(await readFile(path.join(baseline, 'app.webmanifest'), 'utf8'));
      for (const key of ['id', 'start_url', 'scope', 'display']) assert.equal(manifest[key], baselineManifest[key], key);
      const migration = await browser.newContext();
      migration.on('request', request => {
        if (/^https?:/.test(request.url()) && !request.url().startsWith(origin + '/')) external.push(request.url());
      });
      try {
        useBaseline = true;
        servesUpdate = false;
        const currentPage = await migration.newPage();
        await currentPage.goto(url);
        await status(currentPage, 'body', 'オフラインで使えます');
        await currentPage.waitForFunction(() => navigator.serviceWorker.controller);
        const originalTitle = (await readFile(path.join(baseline, 'index.html'), 'utf8')).match(/<title>([^<]+)<\/title>/)[1];
        assert.equal(await currentPage.title(), originalTitle);
        const baseCache = await currentPage.evaluate(async () => (await caches.keys())[0]);
        assert(baseCache);
        const saved = await currentPage.evaluate(async () => {
          const { getState, commitSnapshot } = await import('./storage.js');
          const current = await getState();
          return (await commitSnapshot({ ...current.snapshot, printed: { timeline: new Date(0).toISOString() } }, current.revision)).revision;
        });
        useBaseline = false;
        await currentPage.evaluate(() => navigator.serviceWorker.getRegistration().then(registration => registration.update()));
        await currentPage.waitForFunction(async () => (await navigator.serviceWorker.getRegistration()).waiting);
        const session = await migration.newCDPSession(currentPage);
        // Synchronize with Chromium's worker installation, then activate the candidate in this test only.
        const installed = new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('Candidate worker not installed')), 15000);
          session.on('ServiceWorker.workerVersionUpdated', ({ versions }) => {
            if (!versions.some(worker => worker.status === 'installed')) return;
            clearTimeout(timer);
            resolve();
          });
        });
        await session.send('ServiceWorker.enable');
        await installed;
        await session.send('ServiceWorker.skipWaiting', { scopeURL: url });
        await currentPage.waitForFunction(async oldCache => {
          const registration = await navigator.serviceWorker.getRegistration();
          const names = await caches.keys();
          return registration.active?.state === 'activated' && !registration.waiting && names.length === 1 &&
            !names.includes(oldCache) && (await (await caches.match(new URL('index.html', location.href)))?.text())?.includes('<title>たいたい');
        }, baseCache);
        await session.detach();
        await currentPage.reload();
        assert.match(await currentPage.title(), /^たいたい/);
        const retained = await currentPage.evaluate(async () => {
          const { getState } = await import('./storage.js');
          const state = await getState();
          return [state.revision, state.snapshot.records.length, state.snapshot.records.find(record => record.id === 'photos').photos.length,
            state.snapshot.printed.timeline];
        });
        assert.deepEqual(retained, [saved, 4, 5, new Date(0).toISOString()]);
        await migration.setOffline(true);
        await currentPage.reload();
        await status(currentPage, 'body', 'オフラインで使用中');
        await button(currentPage, 'まとめてPDFを作る').click();
        await currentPage.locator('#pdf-canvas:visible').waitFor();
        console.log('PASS exact baseline-to-candidate update keeps prior revision, records, photos and print history');
      } finally {
        await migration.close();
      }
    }
    assert.deepEqual(external, []);
    assert.deepEqual(pageErrors, []);
    const workerSource = await readFile(path.join(root, 'sw.js'), 'utf8');
    const assetNames = JSON.parse(workerSource.match(/^const assets = (.*);$/m)[1]).map(([name]) => name);
    const allowedPaths = new Set(['', 'sw.js', ...assetNames].map(name => '/prototype/' + name));
    assert(requests.every(item => item.method === 'GET' && !item.body && allowedPaths.has(item.url)));
    console.log('PASS simulated quota preserves prior data, offline reload/PDF, failed integrity update retains prior assets, no outside HTTP or data-bearing HTTP requests');
    console.log('Evidence directory:', output);
  } finally {
    await browser?.close();
    server.close();
    if (!process.env.GROWTH_TEST_OUTPUT && process.env.GROWTH_CLEAN_TEST_OUTPUT === '1') await rm(output, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
