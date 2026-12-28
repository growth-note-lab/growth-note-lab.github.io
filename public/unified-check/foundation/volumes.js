import { checkAbort } from './model.js';
import { exportFoundation } from './backup.js';

const magic = new TextEncoder().encode('TTVOL001');
const partLimit = 1000000;
const maxPart = 57 + 8 * (5 * 1024 ** 2 + 20);
const memoryLimit = 32 * 1024 ** 2;
export const volumeLimit = 256 * 1024 ** 2;
const matches = (bytes, signature) => signature.every((byte, i) => bytes[i] === byte);
const word = value => {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value);
  return bytes;
};

// The outer framing carries no trust. Every inner byte is passed to the existing authenticated reader.
export async function* volumeParts(files, signal) {
  let count = 0;
  for (const file of files) {
    checkAbort(signal);
    if (!(file instanceof Blob)) throw new Error('ファイルを選んでください。');
    const header = new Uint8Array(await file.slice(0, magic.length).arrayBuffer());
    if (!matches(header, magic)) {
      if (++count > partLimit) throw new Error('分割数が多すぎます。');
      yield file;
      continue;
    }
    let offset = magic.length;
    const first = offset;
    while (offset < file.size) {
      checkAbort(signal);
      const bytes = await file.slice(offset, offset + 4).arrayBuffer();
      if (bytes.byteLength !== 4) throw new Error('バックアップ容器の長さが不正です。');
      const length = new DataView(bytes).getUint32(0);
      offset += 4;
      if (length < 77 || length > maxPart || offset + length > file.size || ++count > partLimit) {
        throw new Error('バックアップ容器の分割範囲が不正です。');
      }
      yield file.slice(offset, offset + length);
      offset += length;
    }
    if (offset === first) throw new Error('バックアップ容器が空です。');
  }
}

export async function scratchDirectory() {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('taitai-unified-device-volume-scratch-v1', { create: true });
}

const scratchLock = 'taitai:unified-device-volume-scratch-v1';

export async function holdScratch() {
  if (!navigator.locks || !navigator.storage?.getDirectory) return undefined;
  let ready, fail, release;
  const opened = new Promise((resolve, reject) => { ready = resolve; fail = reject; });
  const held = new Promise(resolve => { release = resolve; });
  navigator.locks.request(scratchLock, { ifAvailable: true }, async lock => {
    if (!lock) throw new Error('別の画面でバックアップを扱っています。');
    ready({ directory: await scratchDirectory(), release });
    await held;
  }).catch(fail);
  return opened;
}

export async function discardScratch() {
  const lease = await holdScratch();
  if (!lease) throw new Error('この端末では一時ファイルの確認ができません。');
  try {
    let removed = 0;
    for await (const entry of lease.directory.values()) {
      if (entry.kind === 'file' && /^taitai-[0-9a-f-]{36}-[1-9][0-9]*\.taitai$/.test(entry.name)) {
        await lease.directory.removeEntry(entry.name);
        removed++;
      }
    }
    return removed;
  } finally { lease.release(); }
}

async function workerSink(handle) {
  const worker = new Worker(new URL('./volume-writer.js', import.meta.url));
  const send = (command, value) => new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => data.error ? reject(new DOMException(data.error, data.name)) : resolve();
    worker.onerror = () => reject(new Error('この端末では逐次書出しが利用できません。'));
    worker.postMessage({ command, value });
  });
  try { await send('open', handle); } catch (error) {
    worker.terminate();
    throw error;
  }
  return {
    write: blob => send('write', blob),
    finish: async () => {
      await send('close');
      worker.terminate();
      return handle.getFile();
    },
    abort: () => worker.terminate(),
  };
}

async function createSink(directory, name) {
  if (directory) {
    const handle = await directory.getFileHandle(name, { create: true });
    if (typeof handle.createWritable !== 'function') return workerSink(handle);
    const stream = await handle.createWritable();
    return {
      write: blob => stream.write(blob),
      finish: async () => { await stream.close(); return handle.getFile(); },
      abort: () => stream.abort(),
    };
  }
  const chunks = [];
  return {
    write: blob => chunks.push(blob),
    finish: () => new File(chunks, name, { type: 'application/octet-stream' }),
    abort: () => { chunks.length = 0; },
  };
}

export async function exportVolumes(database, password, {
  signal, limit = volumeLimit, directory, onProgress, binding,
} = {}) {
  if (!Number.isSafeInteger(limit) || limit < maxPart + 12 || limit > volumeLimit) throw new Error('容器サイズの設定が不正です。');
  const snapshot = await database.describe();
  const prefix = 'taitai-' + crypto.randomUUID();
  const names = [];
  const files = [];
  let sink, size, total = 0;
  const open = async () => {
    const name = prefix + '-' + (names.length + 1) + '.taitai';
    names.push(name);
    sink = await createSink(directory, name);
    await sink.write(magic);
    size = magic.length;
  };
  try {
    for await (const part of exportFoundation(database, password, { signal, binding, expected: snapshot, framesPerPart: directory ? 8 : 4 })) {
      checkAbort(signal);
      if (!directory && total + part.size + 12 > memoryLimit) {
        throw new Error('この端末では大容量の逐次書出しが使えません。小さい見本で試してください。');
      }
      if (sink && size + 4 + part.size > limit) {
        files.push(await sink.finish());
        sink = undefined;
      }
      if (!sink) await open();
      await sink.write(word(part.size));
      await sink.write(part);
      size += 4 + part.size;
      total += 4 + part.size;
      onProgress?.(total);
    }
    files.push(await sink.finish());
    sink = undefined;
    checkAbort(signal);
    const now = await database.describe();
    if (now.set !== snapshot.set || now.revision !== snapshot.revision) throw new Error('書き出し中にデータが変更されました。');
    return { files, names, snapshot };
  } catch (error) {
    await Promise.allSettled([Promise.resolve().then(() => sink?.abort())]);
    if (directory) await Promise.allSettled(names.map(name => directory.removeEntry(name)));
    throw error;
  }
}
