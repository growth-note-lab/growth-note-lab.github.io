import { seedSnapshot, labels } from './records.js';
import { commitSnapshot, getState } from './storage.js';
import { exportArchive, importArchive } from './archive.js';
import { makePdf } from './print.js';

const element = id => document.getElementById(id);
const preview = element('preview'), backupDialog = element('backup-dialog');
const previewText = element('preview-status'), backupText = element('backup-result');
let state, pdfJob, backupJob, backupMode, offlineReady = false;

function message(target, text = '', error = false) {
  target.textContent = text;
  target.classList.toggle('error', error);
}

function errorText(error) {
  if (error?.name === 'QuotaExceededError') return '端末の保存領域が不足しています。既存の記録はそのままです。空き容量を増やしてからやり直してください。';
  if (error?.name === 'NotReadableError') return 'ファイルを読み込めません。ファイルを端末にダウンロードしてから選び直してください。';
  return error?.message || '処理に失敗しました。';
}

function formatDate(value) {
  return new Intl.DateTimeFormat('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric' }).format(new Date(value));
}

function printedText(id) {
  return Object.hasOwn(state.snapshot.printed, id) ? `印刷済み ${formatDate(state.snapshot.printed[id])}` : '未印刷';
}

function drawRecords() {
  const { records } = state.snapshot;
  element('record-count').textContent = `${records.length}件`;
  element('timeline-status').textContent = printedText('timeline');
  element('records').replaceChildren(...[...records].sort((a, b) => b.date.localeCompare(a.date)).map(record => {
    const li = document.createElement('li');
    li.className = 'record';
    const icon = document.createElement('span');
    icon.className = 'record-icon ' + record.kind;
    icon.textContent = labels[record.kind];
    const content = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = record.title;
    const summary = document.createElement('p');
    summary.textContent = `${record.date.replaceAll('-', '/')} ・ ${printedText(record.id)}`;
    content.append(title, summary);
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'PDFを作る';
    button.setAttribute('aria-label', record.title + 'のPDFを作る');
    button.addEventListener('click', () => showPdf(record.id));
    li.append(icon, content, button);
    return li;
  }));
}

function updateOffline() {
  if (!state) return;
  if (!navigator.onLine && offlineReady) message(element('status'), 'オフラインで使用中');
  else if (offlineReady) message(element('status'), 'オフラインで使えます');
  else message(element('status'), 'オフライン用の準備中です');
}

async function prepareOffline() {
  const workers = navigator.serviceWorker;
  offlineReady = Boolean(workers.controller);
  updateOffline();
  try {
    const existing = await workers.getRegistration();
    const registration = existing || await workers.register('./sw.js', { updateViaCache: 'none' });
    await workers.ready;
    offlineReady = true;
    updateOffline();
    if (existing && navigator.onLine) await registration.update();
    if (registration.waiting && workers.controller) {
      element('storage-status').textContent = '更新があります。入力作業を終え、アプリの画面をすべて閉じて開き直すと切り替わります。';
    }
  } catch (error) {
    if (!offlineReady) message(element('status'), 'オフライン準備ができませんでした。' + errorText(error), true);
  }
}

async function start() {
  try {
    state = await getState();
    if (!state) {
      const seed = await seedSnapshot();
      try { state = await commitSnapshot(seed, undefined); }
      catch (error) {
        state = await getState();
        if (!state) throw error;
      }
    }
    drawRecords();
    for (const id of ['timeline', 'backup', 'restore']) element(id).disabled = false;
    updateOffline();
    if ('serviceWorker' in navigator) {
      void prepareOffline();
    } else {
      message(element('status'), 'この環境ではオフライン起動に対応していません。', true);
    }
    if (navigator.storage) {
      const persistent = await navigator.storage.persisted();
      const estimate = await navigator.storage.estimate();
      const usage = Number.isFinite(estimate.usage) ? ` 約${Math.max(1, Math.ceil(estimate.usage / 1048576))} MiBを使用中。` : '';
      element('storage-status').textContent ||= `${persistent ? '永続ストレージが許可されています。' : '端末の空き容量に応じてデータが消えることがあります。'}${usage}バックアップを残してください。`;
    }
  } catch (error) {
    message(element('status'), errorText(error), true);
  }
}

async function paintPage(job, number) {
  if (!job.document || job.painting || !number || number > job.document.numPages) return;
  job.painting = true;
  element('previous').disabled = true;
  element('next').disabled = true;
  try {
    const pdfPage = await job.document.getPage(number);
    if (pdfJob !== job) return;
    const canvas = element('pdf-canvas');
    const viewport = pdfPage.getViewport({ scale: 1.35 });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    job.render = job.renderPreviewPage(pdfPage, canvas, viewport);
    await job.render.promise;
    if (pdfJob !== job) return;
    job.page = number;
    element('paper-preview').hidden = false;
    element('page-nav').hidden = false;
    element('page-label').textContent = `${number} / ${job.document.numPages}`;
    message(previewText, 'A4縦 ・ 左余白20 mm');
  } catch (error) {
    if (pdfJob === job) message(previewText, '画面内のプレビューに失敗しました。「PDFを開く」で確認できます。', true);
  } finally {
    job.painting = false;
    if (pdfJob === job) {
      element('previous').disabled = (job.page || 1) <= 1;
      element('next').disabled = (job.page || 1) >= job.document.numPages;
    }
  }
}

function updatePrintedButton(id) {
  element('printed').textContent = Object.hasOwn(state.snapshot.printed, id) ? '印刷済みを取り消す' : '印刷を確認後、印刷済みにする';
}

async function showPdf(id) {
  if (pdfJob || backupDialog.open) return;
  const job = { id, revision: state.revision, snapshot: state.snapshot, page: 1 };
  pdfJob = job;
  element('preview-title').textContent = id === 'timeline' ? '成長のあゆみ' : state.snapshot.records.find(record => record.id === id).title;
  for (const key of ['paper-preview', 'page-nav', 'pdf-actions', 'pdf-instructions', 'printed']) element(key).hidden = true;
  message(previewText, 'PDFを作成しています…');
  preview.showModal();
  try {
    job.file = await makePdf(job.snapshot, id);
    if (pdfJob !== job) return;
    job.url = URL.createObjectURL(job.file);
    element('pdf-open').href = job.url;
    element('pdf-download').href = job.url;
    element('pdf-download').download = job.file.name;
    element('pdf-share').hidden = !navigator.canShare?.({ files: [job.file] });
    for (const key of ['pdf-actions', 'pdf-instructions', 'printed']) element(key).hidden = false;
    updatePrintedButton(id);
    message(previewText, 'プレビューを準備しています…');
    const viewer = await import('./viewer.js');
    const bytes = new Uint8Array(await job.file.arrayBuffer());
    if (pdfJob !== job) return;
    job.renderPreviewPage = viewer.renderPreviewPage;
    job.loader = viewer.openPreview(bytes);
    job.document = await job.loader.promise;
    if (pdfJob === job) await paintPage(job, 1);
  } catch (error) {
    if (pdfJob === job) {
      message(previewText, job.file ? '画面内のプレビューに失敗しました。「PDFを開く」で確認できます。' : errorText(error), true);
    }
  }
}

element('timeline').addEventListener('click', () => showPdf('timeline'));
element('preview-close').addEventListener('click', () => preview.close());
preview.addEventListener('close', () => {
  const job = pdfJob;
  pdfJob = null;
  job?.render?.cancel();
  job?.loader?.destroy().catch(() => {});
  if (job?.url) {
    // Give a newly opened PDF tab time to take ownership of the object URL.
    setTimeout(() => URL.revokeObjectURL(job.url), 30000);
  }
  for (const id of ['pdf-open', 'pdf-download']) element(id).removeAttribute('href');
  element('pdf-canvas').width = 1;
  element('pdf-canvas').height = 1;
});
element('previous').addEventListener('click', () => paintPage(pdfJob, pdfJob.page - 1));
element('next').addEventListener('click', () => paintPage(pdfJob, pdfJob.page + 1));
element('pdf-share').addEventListener('click', async () => {
  try {
    await navigator.share({ files: [pdfJob.file] });
  } catch (error) {
    if (error.name !== 'AbortError') message(previewText, '共有できませんでした。「PDFを保存」または「PDFを開く」を使ってください。', true);
  }
});
element('printed').addEventListener('click', async () => {
  const job = pdfJob;
  if (!job?.file) return;
  const printed = { ...state.snapshot.printed };
  if (Object.hasOwn(printed, job.id)) delete printed[job.id];
  else printed[job.id] = new Date().toISOString();
  element('printed').disabled = true;
  element('preview-close').disabled = true;
  try {
    state = await commitSnapshot({ ...state.snapshot, printed }, job.revision);
    job.revision = state.revision;
    drawRecords();
    updatePrintedButton(job.id);
    message(previewText, Object.hasOwn(printed, job.id) ? '印刷済みを記録しました。' : '未印刷に戻しました。');
  } catch (error) {
    message(previewText, errorText(error), true);
  } finally {
    element('printed').disabled = false;
    element('preview-close').disabled = false;
  }
});

function clearBackupFiles() {
  for (const link of element('backup-downloads').querySelectorAll('a[href]')) {
    const href = link.href;
    setTimeout(() => URL.revokeObjectURL(href), 30000);
  }
  element('backup-downloads').replaceChildren();
}

function openBackup(mode) {
  if (backupDialog.open || preview.open) return;
  backupMode = mode;
  const restore = mode === 'restore';
  element('backup-dialog-title').textContent = restore ? 'バックアップから戻す' : 'バックアップを保存';
  element('backup-instructions').textContent = restore
    ? '写真付きバックアップを選んで内容を確認します。確認後に復元すると、現在の記録が置き換わります。'
    : '12文字以上の推測されにくいパスフレーズを設定してください。パスフレーズが分からないと復元できません。';
  element('backup-form').reset();
  element('archive-label').hidden = !restore;
  element('archive-input').hidden = !restore;
  element('confirm-field').hidden = restore;
  element('backup-submit').textContent = restore ? '内容を確認する' : '暗号化ファイルを作る';
  clearBackupFiles();
  message(backupText);
  backupDialog.showModal();
}

function offerArchive(files) {
  const list = element('backup-downloads');
  if (navigator.canShare?.({ files })) {
    const share = document.createElement('button');
    share.type = 'button';
    share.className = 'primary';
    share.textContent = '保存先を選ぶ';
    share.addEventListener('click', async () => {
      try {
        await navigator.share({ files });
        message(backupText, '「ファイル」で保存先を開き、ファイルがあることを確認してください。');
      } catch (error) {
        if (error.name !== 'AbortError') message(backupText, '共有できませんでした。個別の保存ボタンを使ってください。', true);
      }
    });
    list.append(share);
  }
  for (const [index, file] of files.entries()) {
    const link = document.createElement('a');
    link.className = 'button';
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.textContent = files.length === 1 ? 'ファイルを保存' : `${index + 1} / ${files.length} を保存`;
    list.append(link);
  }
}

element('backup').addEventListener('click', () => openBackup('save'));
element('restore').addEventListener('click', () => openBackup('restore'));
element('backup-close').addEventListener('click', () => {
  backupJob?.abort();
  backupDialog.close();
});
backupDialog.addEventListener('close', () => {
  backupJob?.abort();
  backupJob = null;
  element('backup-form').reset();
  element('backup-submit').disabled = false;
  clearBackupFiles();
});
element('backup-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (backupJob) return;
  const password = element('password').value;
  if (backupMode === 'save' && password !== element('password-confirm').value) {
    message(backupText, 'パスフレーズが一致しません。', true);
    return;
  }
  const mode = backupMode;
  const revision = state.revision;
  const job = new AbortController();
  backupJob = job;
  const { signal } = job;
  element('backup-submit').disabled = true;
  element('password').value = '';
  element('password-confirm').value = '';
  clearBackupFiles();
  message(backupText, mode === 'restore' ? 'ファイルを検証しています…' : 'バックアップを暗号化しています…');
  try {
    if (mode === 'save') {
      const files = await exportArchive(state.snapshot, password, { signal });
      if (signal.aborted) return;
      message(backupText, files.length === 1 ? '暗号化ファイルができました。保存先を選んでください。' : `${files.length}個の暗号化ファイルができました。すべて保存してください。`);
      offerArchive(files);
    } else {
      const files = [...element('archive-input').files];
      const snapshot = await importArchive(files, password, { signal, onProgress: (done, total) => message(backupText, `ファイルを検証しています… ${done} / ${total}`) });
      if (signal.aborted) return;
      if (!confirm(`検証済みの記録 ${snapshot.records.length} 件で、現在の記録を置き換えますか？`)) {
        message(backupText, '復元を中止しました。現在の記録は変わりません。');
        return;
      }
      state = await commitSnapshot(snapshot, revision, signal);
      drawRecords();
      message(backupText, `${snapshot.records.length}件の記録と印刷状況を復元しました。`);
    }
  } catch (error) {
    if (!signal.aborted) message(backupText, errorText(error), true);
  } finally {
    if (backupJob === job) {
      backupJob = null;
      element('backup-submit').disabled = false;
    }
  }
});
window.addEventListener('online', updateOffline);
window.addEventListener('offline', updateOffline);
start();
