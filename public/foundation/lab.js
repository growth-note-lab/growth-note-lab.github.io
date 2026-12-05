import { openFoundation } from './database.js';
import { formatOccurrence } from './dates.js';
import { inspectImageSource } from './image-source.js';
import { preparePrint } from './printing.js';
import { exportFoundation, restoreFoundation } from './backup.js';

const byId = id => document.getElementById('lab-' + id);
const controls = ['add', 'save-photo', 'edit', 'print', 'export', 'import'];
let database, job;
const urls = new Map();
const printed = { unprinted: '未印刷', printed: '印刷済み', reprint: '要再印刷' };

async function redraw() {
  const records = await database.listRecords();
  const rows = await Promise.all(records.map(async record => {
    const li = document.createElement('li');
    li.textContent = `${record.title}　${formatOccurrence(record.occurred)}　${printed[await database.printStatus(record.id)]}`;
    return li;
  }));
  byId('records').replaceChildren(...rows);
  return records;
}

function clearLinks(id) {
  for (const url of urls.get(id) || []) URL.revokeObjectURL(url);
  urls.set(id, []);
  byId(id).replaceChildren();
}

function offer(id, file, label) {
  const link = document.createElement('a');
  const address = URL.createObjectURL(file);
  urls.get(id).push(address);
  link.href = address;
  link.download = file.name;
  link.className = 'button';
  link.textContent = label;
  byId(id).append(link);
}

function action(name, work) {
  byId(name).addEventListener('click', async () => {
    if (job) return;
    job = new AbortController();
    for (const control of [...controls, 'confirm']) byId(control).disabled = true;
    byId('cancel').hidden = name === 'print';
    try { await work(job.signal); }
    catch (error) { byId('status').textContent = error.name === 'QuotaExceededError' ? '容量不足です。既存データを保持しました。' : error.message; }
    finally {
      job = undefined;
      for (const control of [...controls, 'confirm']) byId(control).disabled = false;
      byId('cancel').hidden = true;
    }
  });
}

function password() {
  const value = byId('password').value;
  byId('password').value = '';
  return value;
}

let pendingPrint;
action('add', async signal => {
  if ((await database.listRecords()).length >= 10) throw new Error('試験画面から作成できる見本は10件までです。');
  const response = await fetch('./assets/sample-1.jpg');
  if (!response.ok) throw new Error('見本写真を取得できません。');
  await database.saveRecord({ kind: 'daily', title: '架空の成長記録', body: '共通基盤で保存した見本です。',
    occurred: { precision: 'month', date: '2026-07' } }, { photos: [await response.blob()], signal });
  await redraw();
  byId('status').textContent = '見本を保存しました。';
});
for (const [current, other] of [['photo', 'compatible'], ['compatible', 'photo']]) {
  byId(current).addEventListener('change', () => { if (byId(current).files.length) byId(other).value = ''; });
}
action('save-photo', async signal => {
  const selected = byId('photo').files[0] || byId('compatible').files[0];
  if (!selected) throw new Error('架空の試験写真を選んでください。');
  if ((await database.listRecords()).length >= 10) throw new Error('試験画面の見本は10件までです。');
  const mime = await inspectImageSource(selected);
  await database.saveRecord({ kind: 'daily', title: '架空の取り込み試験', body: '端末上で選んだ試験写真です。',
    occurred: { precision: 'unknown' } }, { photos: [selected], signal });
  byId('photo').value = byId('compatible').value = '';
  await redraw();
  byId('status').textContent = `${mime} を端末内で変換して保存しました。`;
});
action('edit', async signal => {
  const record = (await database.listRecords()).at(-1);
  if (!record) throw new Error('見本を追加してください。');
  await database.saveRecord({ ...record, body: record.body + '\n架空の追記。' }, { expectedVersion: record.version, dataset: record.dataset, signal });
  await redraw();
  byId('status').textContent = '保存版を更新しました。';
});
action('print', async () => {
  pendingPrint = undefined;
  byId('confirm').hidden = true;
  clearLinks('pdf');
  pendingPrint = await preparePrint(database, (await database.listRecords()).map(record => record.id));
  offer('pdf', pendingPrint.file, 'A4 PDFを保存');
  if (navigator.canShare?.({ files: [pendingPrint.file] })) {
    const file = pendingPrint.file;
    const share = document.createElement('button');
    share.textContent = '共有・印刷';
    share.addEventListener('click', () => navigator.share({ files: [file] }).catch(error => {
      if (error.name !== 'AbortError') byId('status').textContent = error.message;
    }));
    byId('pdf').append(share);
  }
  byId('confirm').hidden = false;
  byId('status').textContent = 'PDFを生成しました。印刷後に紙面を確認してください。';
});
action('confirm', async signal => {
  if (!pendingPrint || !confirm('紙に印刷されたことを確認しましたか？')) return;
  await pendingPrint.confirmPrinted({ confirmed: true, signal });
  byId('confirm').hidden = true;
  await redraw();
  byId('status').textContent = '印刷を記録しました。';
});
action('export', async signal => {
  clearLinks('exports');
  try {
    for await (const file of exportFoundation(database, password(), { signal })) offer('exports', file, file.name);
  } catch (error) { clearLinks('exports'); throw error; }
  byId('status').textContent = 'すべての分割ファイルを「ファイル」に保存してください。';
});
action('import', async signal => {
  if (!confirm('検証に成功した場合だけ、試験データを置き換えます。続けますか？')) return;
  await restoreFoundation(database, [...byId('input').files], password(), { signal });
  byId('input').value = '';
  await redraw();
  byId('status').textContent = 'すべて検証してから復元しました。';
});
byId('cancel').addEventListener('click', () => job?.abort());

try {
  database = await openFoundation('taitai-foundation-lab-v1');
  await redraw();
  for (const control of controls) byId(control).disabled = false;
} catch (error) { byId('status').textContent = error.message; }
