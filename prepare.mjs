import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';

const root = new URL('./public/', import.meta.url);
const vendor = JSON.parse(await readFile(new URL('./vendor-lock.json', import.meta.url), 'utf8'));
const cacheFiles = new Set([
  'app.js', 'app.webmanifest', 'archive.js', 'index.html', 'print.js', 'records.js',
  'foundation-lab.html',
  ...['dates', 'images', 'image-source', 'jpeg', 'model', 'database', 'backup', 'printing', 'lab', 'volumes', 'volume-writer', 'fixtures'].map(name => `foundation/${name}.js`),
  'storage.js', 'style.css', 'viewer.js', 'assets/icon-192.png', 'assets/icon-512.png',
  ...Array.from({ length: 5 }, (_, i) => `assets/sample-${i + 1}.jpg`),
  'vendor/fontkit.umd.min.js', 'vendor/noto-sans-jp.ttf', 'vendor/pdf-lib.min.js',
  'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs',
]);
const allowed = new Set([...cacheFiles, '.nojekyll', 'sw.js', ...Object.keys(vendor.files).map(name => 'vendor/' + name)]);
const tree = new Map();

async function list(prefix = '') {
  for (const entry of await readdir(new URL(prefix, root), { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory() && [...allowed].some(path => path.startsWith(name + '/'))) await list(name + '/');
    else {
      if (!entry.isFile() || !allowed.has(name)) throw new Error(`公開対象外のファイルがあります: ${name}`);
      tree.set(name, await readFile(new URL(name, root)));
    }
  }
}

await list();
const checkOnly = process.argv.includes('--check');
for (const name of allowed) {
  if ((!checkOnly && name === 'sw.js') || tree.has(name)) continue;
  throw new Error(`公開資材がありません: ${name}`);
}
for (const [name, entry] of Object.entries(vendor.files)) {
  if (createHash('sha256').update(tree.get('vendor/' + name)).digest('hex') !== entry.sha256) {
    throw new Error(`同梱資材のハッシュが一致しません: ${name}`);
  }
}
const assets = [...cacheFiles].sort().map(name => [
  name, 'sha256-' + createHash('sha256').update(tree.get(name)).digest('base64'),
]);
const manifest = JSON.stringify(assets);
const template = await readFile(new URL('./sw-template.js', import.meta.url), 'utf8');
const version = createHash('sha256').update(manifest).update(template).digest('hex').slice(0, 20);
const worker = template.replace('__VERSION__', version).replace('__ASSETS__', manifest);
if (!checkOnly) await writeFile(new URL('./sw.js', root), worker);
else if (tree.get('sw.js').toString('utf8') !== worker) throw new Error('npm run build を実行してください。');
console.log(`public: ${allowed.size} files; cache: ${assets.length} assets; version: ${version}`);
