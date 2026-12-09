const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtemp, readFile, readdir, rm } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { extname, join, resolve, sep } = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium, webkit } = require('playwright');

const root = process.env.PHOTO_FLOW_ROOT || resolve(__dirname, '../public');
const types = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.jpg':'image/jpeg' };
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const target = resolve(root, '.' + path);
  if (!target.startsWith(root + sep)) return response.writeHead(404).end();
  try {
    const contents = await readFile(target);
    response.writeHead(200, { 'Content-Type':types[extname(target)] ?? 'application/octet-stream' }).end(contents);
  } catch { response.writeHead(404).end(); }
});

(async () => {
  let browser, context;
  const useWebKit = process.env.TEST_WEBKIT === '1';
  const scratch = await mkdtemp(join(tmpdir(), 'taitai-photo-flow-'));
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    if (useWebKit) {
      context = await webkit.launchPersistentContext(join(scratch,'webkit-profile'), {
        executablePath:process.env.WEBKIT_PATH, acceptDownloads:true,
      });
    } else {
      browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || '/usr/bin/chromium', args:['--no-sandbox'] });
      context = await browser.newContext({ acceptDownloads:true });
    }
    const requests = [];
    context.on('request', r => { if (/^https?:/.test(r.url())) requests.push([r.url(),r.method(),r.postData()]); });
    const page = await context.newPage();
    if (process.env.PHOTO_FLOW_TRACE) {
      page.on('pageerror', error => console.error(error));
      page.on('console', message => console.log(message.text()));
    }
    const control = id => page.locator('#lab-' + id);
    const password = 'fictional-photo-flow-passphrase';
    const confirm = () => page.once('dialog', dialog => dialog.accept());
    const metadata = () => page.evaluate(async () => {
      const { openFoundation } = await import('/foundation/database.js');
      const { verifyImage } = await import('/foundation/images.js');
      const db = await openFoundation('taitai-foundation-lab-v1');
      const photos = [];
      try {
        for (const record of await db.listRecords()) {
          for (const id of record.photoIds) {
            const image = await db.getImage('photos', id);
            const thumbnail = await db.getImage('photos', id, { thumbnail:true });
            const decoded = await createImageBitmap(image);
            const { width,height } = decoded;
            decoded.close();
            await verifyImage({ image, thumbnail, width,height }, 'photos');
            const hash = async blob => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),
              byte => byte.toString(16).padStart(2,'0')).join('');
            photos.push({ width,height, image:await hash(image), thumbnail:await hash(thumbnail) });
          }
        }
      } finally { db.close(); }
      return photos;
    });
    const save = async (link, destination) => {
      const pending = page.waitForEvent('download');
      await link.click();
      await (await pending).saveAs(destination);
    };
    const pdf = async (name, photos) => {
      console.log('Checking A4 PDF: ' + name);
      await control('print').click();
      const target = join(scratch,name+'.pdf');
      const link = page.getByRole('link',{name:'A4 PDFを保存'});
      await link.or(control('status').getByText(/JPEG|PDF.*失敗/)).first().waitFor();
      assert(await link.count(), await control('status').textContent());
      await save(link,target);
      assert.match(execFileSync('pdfinfo',[target],{encoding:'utf8'}), /595\.28 x 841\.89 pts \(A4\)/);
      const prefix = join(scratch,name+'-photo');
      execFileSync('pdfimages',['-j',target,prefix]);
      const saved = (await readdir(scratch)).filter(file => file.startsWith(name+'-photo') && file.endsWith('.jpg'));
      const digests = await Promise.all(saved.map(async file=>createHash('sha256').update(await readFile(join(scratch,file))).digest('hex')));
      assert.deepEqual(digests.sort(),photos.map(photo=>photo.image).sort(),'embedded JPEG retains the exact stored byte stream');
    };
    const backup = async name => {
      await control('password').fill(password);
      await control('export').click();
      await page.getByRole('link',{name:'バックアップを保存',exact:true}).waitFor();
      const target = join(scratch,name+'.taitai');
      await save(page.getByRole('link',{name:'バックアップを保存',exact:true}),target);
      return target;
    };
    const restore = async (file,pass,expectedCount) => {
      await control('input').setInputFiles(file);
      await control('password').fill(pass);
      confirm();
      await control('import').click();
      await control('restore-result').filter({hasText:new RegExp('復元後 記録 '+expectedCount+'件、写真 '+expectedCount+'枚')}).waitFor();
      assert(await page.getByRole('img',{name:'最新の試験写真'}).evaluate(async image=>{await image.decode();return image.naturalWidth>0;}));
    };

    await page.goto(origin+'/foundation-lab.html');
    await page.locator('#build-status').filter({ hasText:'Service Worker版 未制御 ／ 照合できません' }).waitFor();
    for (const [field,file] of [['photo','sample-1.jpg'],['compatible','sample-2.jpg']]) {
      await control(field).setInputFiles(join(root,'assets',file));
      await control('save-photo').click();
      try { await page.waitForFunction(id => !document.getElementById('lab-' + id).value, field, { timeout:10000 }); }
      catch (error) { throw new Error(field + ': ' + await control('status').textContent(), { cause:error }); }
    }
    const fresh = await metadata();
    assert.equal(fresh.length,2);
    await pdf('fresh',fresh);
    await restore(await backup('one'),password,2);
    assert.deepEqual(await metadata(),fresh);
    await pdf('restored-fresh',fresh);
    await restore(await backup('two'),password,2);
    assert.deepEqual(await metadata(),fresh);
    await pdf('restored-twice',fresh);

    await restore(resolve(__dirname,'fixtures/legacy-canvas-app1.taitai'),'fictional-jpeg-fixture-2026',2);
    const legacy = await metadata();
    assert.deepEqual(legacy.map(({width,height})=>[width,height]),[[20,12],[20,12]]);
    await pdf('restored-legacy',legacy);
    await restore(await backup('legacy'),password,2);
    assert.deepEqual(await metadata(),legacy);
    await pdf('restored-legacy-twice',legacy);
    const safety = await page.evaluate(async pass => {
      const { openFoundation } = await import('/foundation/database.js');
      const { restoreFoundation } = await import('/foundation/backup.js');
      const { exportVolumes, volumeParts } = await import('/foundation/volumes.js');
      const db = await openFoundation('taitai-foundation-lab-v1');
      const before = await db.describe();
      let message;
      try {
        const archive = await exportVolumes(db, pass);
        const faultyStore = { ...db, async stageRow(session, kind, row, signal) {
          if (kind === 'photos') row = { ...row, image: new Blob(['simulated invalid stored JPEG'], { type:'image/jpeg' }) };
          return db.stageRow(session, kind, row, signal);
        } };
        try { await restoreFoundation(faultyStore, archive.files, pass, { unpack:volumeParts }); }
        catch (error) { message = error.message; }
        return { before, after:await db.describe(), pending:await db.listPendingRestores(), message };
      } finally { db.close(); }
    }, password);
    assert.match(safety.message,/JPEGの形式が不正/);
    assert.deepEqual(safety.after,safety.before);
    assert.deepEqual(safety.pending,[]);
    await page.evaluate(() => {
      const original = Blob.prototype.arrayBuffer;
      Blob.prototype.arrayBuffer = function () {
        return this.type === 'image/jpeg' ? Promise.resolve(new ArrayBuffer(0)) : original.call(this);
      };
    });
    await control('print').click();
    await control('pdf-result').filter({hasText:/PDFを生成できませんでした。記録 1 の写真 1/}).waitFor();
    assert.equal(await page.getByRole('link',{name:'A4 PDFを保存'}).count(),0);
    const release = (await readFile(join(root,'app-version.js'),'utf8')).match(/[a-f0-9]{20}/)[0];
    const current = page.locator('#build-status').filter({
      hasText:`アプリ版 ${release} ／ Service Worker版 ${release} ／ 版一致`,
    });
    await page.goto(origin+'/index.html');
    await current.waitFor();
    await page.goto(origin+'/foundation-lab.html');
    await current.waitFor();
    if (!useWebKit) {
      await context.setOffline(true);
      await page.reload();
      await current.waitFor();
    }
    assert(requests.every(([url,method,body])=>url.startsWith(origin+'/') && method==='GET' && !body));
    console.log('PASS '+(useWebKit?'WebKit':'Chromium')+' photo intake, original/legacy backup, repeated restore and 5 A4 PDFs with byte-identical JPEGs');
  } finally {
    await context?.close();
    await browser?.close();
    server.close();
    await rm(scratch,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
