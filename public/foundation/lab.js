import { openFoundation } from './database.js';
import { formatOccurrence } from './dates.js';
import { inspectImageSource } from './image-source.js';
import { preparePrint } from './printing.js';
import { restoreFoundation } from './backup.js';
import { discardScratch, exportVolumes, holdScratch, volumeParts } from './volumes.js';
import { generateSamples } from './fixtures.js';

const byId = id => document.getElementById('lab-' + id);
const controls = ['add', 'save-photo', 'edit', 'print', 'export', 'import', 'generate', 'capacity', 'reset', 'scratch'];
let database, job;
const urls = new Map();
let pendingBackup;
const mb = bytes => (bytes / 1000 ** 2).toFixed(1) + ' MB';
const counts = state => `記録 ${state.counts.records}件、写真 ${state.counts.photos}枚`;
const printed = { unprinted: '未印刷', printed: '印刷済み', reprint: '要再印刷' };

async function redraw() {
  const records = await database.listRecords();
  byId('counts').textContent = counts(await database.describe()) + '（保管分を含む）';
  const state = await database.backupStatus();
  byId('backup-state').textContent = state.last
    ? `保存確認 ${new Date(state.last.confirmedAt).toLocaleString('ja-JP')} ／ ${state.changed ? '確認後に変更あり' : '確認後の変更なし'}`
    : '保存確認はまだありません。';
  clearLinks('preview');
  const latest = records.filter(record => record.photoIds.length).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const preview = latest?.photoIds.length && await database.getImage('photos', latest.photoIds[0], { thumbnail: true });
  if (preview) {
    const address = URL.createObjectURL(preview);
    urls.set('preview', [address]);
    const image = document.createElement('img');
    image.src = address;
    image.alt = '最新の試験写真';
    image.width = 144;
    byId('preview').append(image);
  }
  const rows = await Promise.all(records.slice(-10).map(async record => {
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
    for (const control of [...controls, 'confirm', 'saved', 'release']) byId(control).disabled = true;
    byId('cancel').hidden = name === 'print';
    byId('areas').replaceChildren();
    try { await work(job.signal); }
    catch (error) {
      const message = error.name === 'QuotaExceededError' ? '容量不足です。既存データを保持しました。' : error.message;
      if (name === 'import') byId('restore-result').textContent = '復元できませんでした。' + message;
      else {
        byId('status').textContent = message;
        if (name === 'print') byId('pdf-result').textContent = 'PDFを生成できませんでした。' + message;
      }
    }
    finally {
      job = undefined;
      for (const control of [...controls, 'confirm', 'saved', 'release']) byId(control).disabled = false;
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
  if ((await database.describe()).counts.records >= 1000) throw new Error('試験画面から作成できる見本は1000件までです。');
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
  if ((await database.describe()).counts.records >= 1000) throw new Error('試験画面の見本は1000件までです。');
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
  byId('pdf-result').textContent = '';
  pendingPrint = undefined;
  byId('confirm').hidden = true;
  clearLinks('pdf');
  pendingPrint = await preparePrint(database, (await database.listRecords()).slice(-5).map(record => record.id));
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
async function releaseBackup() {
  clearLinks('exports');
  byId('saved').hidden = byId('release').hidden = true;
  const prior = pendingBackup;
  pendingBackup = undefined;
  if (prior?.lease) {
    try { await Promise.all(prior.names.map(name => prior.lease.directory.removeEntry(name))); }
    finally { prior.lease.release(); }
  }
}

action('export', async signal => {
  await releaseBackup();
  const area = (await database.capacityReport(signal)).find(entry => entry.type === 'active');
  const lease = area.bytes > 16 * 1024 ** 2 ? await holdScratch() : undefined;
  let output;
  try {
    output = await exportVolumes(database, password(), { signal, directory:lease?.directory,
      onProgress: bytes => { byId('status').textContent = '暗号化済み ' + mb(bytes); } });
  } catch (error) {
    lease?.release();
    throw error;
  }
  pendingBackup = { ...output, lease };
  for (const [index, file] of output.files.entries()) {
    const label = output.files.length === 1 ? 'バックアップを保存' : `バックアップ ${index + 1}/${output.files.length} を保存`;
    const download = file;
    offer('exports', download, label);
    if (navigator.canShare?.({ files: [download] })) {
      const share = document.createElement('button');
      share.textContent = output.files.length === 1 ? '共有して「ファイル」に保存' : `${index + 1} を共有して保存`;
      share.addEventListener('click', () => navigator.share({ files: [download] }).catch(error => {
        if (error.name !== 'AbortError') byId('status').textContent = '共有できませんでした。保存リンクをお試しください。';
      }));
      byId('exports').append(share);
    }
  }
  byId('saved').hidden = byId('release').hidden = false;
  byId('status').textContent = `${output.files.length}個を「ファイル」に保存し、保存先で確認してください。`;
});
action('saved', async () => {
  if (!pendingBackup || !confirm('保存先で、今回のファイルがすべて開けることを確認しましたか？')) return;
  await database.confirmBackup(pendingBackup.snapshot, { confirmed: true });
  byId('saved').hidden = true;
  await redraw();
  byId('status').textContent = '保存確認を記録しました。';
});
action('release', async () => {
  if (!confirm('作成した一時ファイルを片付けますか？ 保存先へコピーしたファイルは残ります。')) return;
  await releaseBackup();
  byId('status').textContent = '作成した一時ファイルを片付けました。';
});
const restoreEstimate = files => files.reduce((sum, file) => sum + file.size, 0) * 1.5;
byId('input').addEventListener('change', () => {
  const files = [...byId('input').files];
  byId('restore-estimate').textContent = files.length ? '復元の追加作業容量の目安：' + mb(restoreEstimate(files)) : '';
});
action('import', async signal => {
  byId('restore-result').textContent = '';
  const files = [...byId('input').files];
  if (!files.length) throw new Error('保存したファイルを選んでください。');
  const before = await database.describe();
  if (!confirm(`${counts(before)}。復元に必要な追加容量の目安は ${mb(restoreEstimate(files))} です。検証に成功した場合だけ切り替えます。`)) return;
  byId('restore-result').textContent = 'バックアップを検証しています…';
  await restoreFoundation(database, files, password(), { signal, unpack: volumeParts });
  byId('input').value = '';
  byId('restore-estimate').textContent = '';
  await redraw();
  byId('restore-result').textContent = `復元前 ${counts(before)} ／ 復元後 ${counts(await database.describe())}。`;
});
action('generate', async signal => {
  const size = Number(byId('size').value);
  if (!confirm(`約${size} MBになるまで架空の写真を追加します。開始しますか？`)) return;
  try {
    await generateSamples(database, size, { signal, onProgress: bytes => { byId('status').textContent = '見本作成 ' + mb(bytes); } });
    byId('status').textContent = '大容量の見本を用意しました。';
  } finally { await redraw(); }
});
action('capacity', async signal => {
  const areas = await database.capacityReport(signal);
  const estimate = await navigator.storage.estimate?.().catch(() => undefined);
  const space = estimate?.quota && Number.isFinite(estimate.usage) ? ' ／ このサイトの推定残り ' + mb(Math.max(0, estimate.quota - estimate.usage)) : '';
  byId('status').textContent = '保存領域を確認しました。' + space;
  for (const area of areas) {
    const li = document.createElement('li');
    const labels = { active:'現用', retained:'旧データ', abandoned:'放棄済みの仮領域', pending:'確認待ちの仮領域' };
    li.textContent = `${labels[area.type]}　${area.at ? new Date(area.at).toLocaleString('ja-JP') + '　' : ''}${mb(area.bytes)}　記録 ${area.records}件、写真 ${area.photos}枚`;
    if (['retained', 'abandoned'].includes(area.type)) {
      const remove = document.createElement('button');
      remove.textContent = 'この領域を削除';
      remove.addEventListener('click', async () => {
        if (job || remove.disabled || !confirm(`${li.firstChild.textContent}を削除しますか？ 必要なデータがあれば先に保存先を確認してください。`)) return;
        remove.disabled = true;
        try {
          if (await database.discardArea(area, true)) li.remove();
          else byId('status').textContent = '領域を削除できませんでした。もう一度「容量を確認する」を押してください。';
        } catch (error) { byId('status').textContent = error.message; }
        finally { remove.disabled = false; }
      });
      li.append(remove);
    }
    byId('areas').append(li);
  }
});
action('scratch', async () => {
  if (pendingBackup?.lease) throw new Error('先に作成した一時ファイルを片付けてください。');
  if (!confirm('中断などで残った書出し用の一時ファイルを片付けますか？')) return;
  byId('status').textContent = `書出し用の一時ファイルを ${await discardScratch()} 個片付けました。`;
});
action('reset', async signal => {
  if (!confirm('空の試験領域に切り替えます。現在の試験記録は旧領域に残します。続けますか？')) return;
  await database.emptyLab(signal);
  await redraw();
  byId('status').textContent = '空の試験領域に切り替えました。';
});
byId('cancel').addEventListener('click', () => job?.abort());

try {
  database = await openFoundation('taitai-foundation-lab-v1');
  await redraw();
  for (const control of controls) byId(control).disabled = false;
} catch (error) { byId('status').textContent = error.message; }
