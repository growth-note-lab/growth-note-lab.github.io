import { STORES, checkAbort } from './model.js';
import { normalizePhoto } from './images.js';

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder('utf-8', { fatal: true });
const MAGIC = ENCODER.encode('TTROOT01');
const ITERATIONS = 600000;
const SUITE = 1;
const HEADER = 57;
const MAX_FRAMES_PER_PART = 8;
const FRAME_LIMIT = 5 * 1024 * 1024;
const TOTAL_LIMIT = 1000000;

function number(value) {
  const buffer = new Uint8Array(4);
  new DataView(buffer.buffer).setUint32(0, value);
  return buffer;
}

async function keyFor(password, salt) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) throw new Error('パスフレーズは12〜256文字です。');
  const bytes = ENCODER.encode(password);
  try {
    const master = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt }, master,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  } finally { bytes.fill(0); }
}

function headerFor(salt, prefix, part, parts, first, count, total) {
  const header = new Uint8Array(HEADER);
  const view = new DataView(header.buffer);
  header.set(MAGIC);
  header[8] = SUITE;
  view.setUint32(9, ITERATIONS);
  header.set(salt, 13);
  header.set(prefix, 29);
  [part, parts, first, count, total].forEach((value, index) => view.setUint32(37 + 4 * index, value));
  return header;
}

function cipherOptions(header, frame) {
  const iv = new Uint8Array(12);
  iv.set(header.subarray(29, 37));
  iv.set(number(frame), 8);
  const additionalData = new Uint8Array(HEADER + 4);
  additionalData.set(header);
  additionalData.set(number(frame), HEADER);
  return { name: 'AES-GCM', tagLength: 128, iv, additionalData };
}

function encodeFrame(kind, value) {
  const { image, thumbnail, ...row } = value;
  const lengths = image ? [image.size, thumbnail.size] : [];
  const json = ENCODER.encode(JSON.stringify({ kind, row, lengths }));
  return new Blob([number(json.length), json, ...(image ? [image, thumbnail] : [])]);
}

function decodeFrame(bytes) {
  if (bytes.length < 6) throw new Error('フレームが短すぎます。');
  const size = new DataView(bytes.buffer).getUint32(0);
  if (size < 2 || size > 256 * 1024 || 4 + size > bytes.length) throw new Error('フレームの目録が不正です。');
  const { kind, row, lengths } = JSON.parse(DECODER.decode(bytes.subarray(4, 4 + size)));
  if (!row || !Array.isArray(lengths) || lengths.length !== (['photos', 'illustrations'].includes(kind) ? 2 : 0)) {
    throw new Error('添付フレームが不正です。');
  }
  let offset = size + 4;
  const mime = kind === 'photos' ? 'image/jpeg' : 'image/png';
  const attachments = lengths.map(length => {
    if (!Number.isSafeInteger(length) || length < 1 || offset + length > bytes.length) throw new Error('添付サイズが不正です。');
    const blob = new Blob([bytes.subarray(offset, offset + length)], { type: mime });
    offset += length;
    return blob;
  });
  if (offset !== bytes.length) throw new Error('フレームに余分なデータがあります。');
  return { kind, row: attachments.length ? { ...row, image: attachments[0], thumbnail: attachments[1] } : row };
}

export async function* exportFoundation(database, password, { framesPerPart = 8, signal, expected, binding } = {}) {
  checkAbort(signal);
  const active = await database.describe();
  if (expected && (expected.set !== active.set || expected.revision !== active.revision)) throw new Error('書き出し中にデータが変更されました。');
  const total = 1 + STORES.reduce((sum, kind) => sum + active.counts[kind], 0);
  if (!Number.isInteger(framesPerPart) || framesPerPart < 1 || framesPerPart > MAX_FRAMES_PER_PART || total > TOTAL_LIMIT) throw new Error('分割設定が不正です。');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prefix = crypto.getRandomValues(new Uint8Array(8));
  const key = await keyFor(password, salt);
  const parts = Math.ceil(total / framesPerPart);
  const tag = Array.from(salt.subarray(0, 6), byte => byte.toString(16).padStart(2, '0')).join('');

  async function* frames() {
    yield encodeFrame('catalog', { format: 1, schema: 1, dataset: active.set, counts: active.counts, ...(binding ? {binding} : {}) });
    for (const kind of STORES) {
      let last;
      for (let i = 0; i < active.counts[kind]; i++) {
        checkAbort(signal);
        const row = await database.nextRow(kind, active.set, last, { revision: active.revision });
        if (!row) throw new Error('保存件数が目録と一致しません。');
        last = row.id;
        yield encodeFrame(kind, kind === 'photos' ? await normalizePhoto(row) : row);
      }
    }
  }

  const source = frames();
  let ordinal = 0;
  try {
    for (let part = 0; part < parts; part++) {
      checkAbort(signal);
      const count = Math.min(framesPerPart, total - ordinal);
      const header = headerFor(salt, prefix, part, parts, ordinal, count, total);
      const output = [header];
      for (let i = 0; i < count; i++) {
        checkAbort(signal);
        const frame = (await source.next()).value;
        if (!frame || frame.size > FRAME_LIMIT) throw new Error('記録がフレーム上限を超えています。');
        const clear = new Uint8Array(await frame.arrayBuffer());
        try {
          const sealed = await crypto.subtle.encrypt(cipherOptions(header, ordinal++), key, clear);
          output.push(number(sealed.byteLength), sealed);
        } finally { clear.fill(0); }
      }
      const now = await database.describe();
      if (now.set !== active.set || now.revision !== active.revision) throw new Error('書き出し中にデータが更新されました。分割ファイルを作り直してください。');
      checkAbort(signal);
      yield new File(output, `taitai-${tag}-${part + 1}of${parts}.growthbackup`, { type: 'application/octet-stream' });
    }
  } finally { await source.return(); }
}

async function parseHeader(file) {
  if (!(file instanceof Blob) || file.size < HEADER + 20 || file.size > HEADER + MAX_FRAMES_PER_PART * (FRAME_LIMIT + 20)) {
    throw new Error('バックアップファイルの長さが不正です。');
  }
  const bytes = new Uint8Array(await file.slice(0, HEADER).arrayBuffer());
  if (ENCODER.encode('GNBOOK01').every((byte, i) => byte === bytes[i])) throw new Error('試作バックアップは試作画面で復元してください。');
  const view = new DataView(bytes.buffer);
  if (!MAGIC.every((b, i) => b === bytes[i]) || bytes[8] !== SUITE || view.getUint32(9) !== ITERATIONS) throw new Error('バックアップの形式・暗号方式に対応していません。');
  return { file, bytes, part: view.getUint32(37), parts: view.getUint32(41), first: view.getUint32(45),
    count: view.getUint32(49), total: view.getUint32(53) };
}

export async function restoreFoundation(database, files, password, { signal, onProgress, unpack, expectedBinding, expected: sourceExpected, beforeActivate, verifyOnly=false } = {}) {
  checkAbort(signal);
  if (!Array.isArray(files) || !files.length || files.length > TOTAL_LIMIT) throw new Error('分割ファイル数が不正です。');
  const expected = sourceExpected ?? await database.describe();
  return database.runRestore(() => restoreLocked(database, files, password, expected, { signal, onProgress, unpack, expectedBinding, beforeActivate, verifyOnly }), signal);
}

async function restoreLocked(database, files, password, expected, { signal, onProgress, unpack, expectedBinding, beforeActivate, verifyOnly }) {
  const parts = [];
  for await (const file of unpack ? unpack(files, signal) : files) { checkAbort(signal); parts.push(await parseHeader(file)); }
  parts.sort((a, b) => a.part - b.part);
  const root = parts[0];
  let cursor = 0;
  for (const [index, part] of parts.entries()) {
    if (part.part !== index || part.parts !== parts.length || part.first !== cursor || part.total !== root.total ||
        part.count < 1 || part.count > MAX_FRAMES_PER_PART || !root.bytes.subarray(13, 37).every((b, i) => b === part.bytes[i + 13])) {
      throw new Error('分割の欠落・重複、または異なるバックアップの混在があります。');
    }
    cursor += part.count;
  }
  if (cursor !== root.total || cursor > TOTAL_LIMIT) throw new Error('バックアップのフレーム件数が一致しません。');
  const key = await keyFor(password, root.bytes.subarray(13, 29));
  checkAbort(signal);
  const session = await database.startRestore({ expected, signal });
  const seen = Object.fromEntries(STORES.map(kind => [kind, 0]));
  let counts;
  try {
    for (const part of parts) {
      let offset = HEADER;
      for (let index = part.first; index < part.first + part.count; index++) {
        checkAbort(signal);
        const lengthBytes = await part.file.slice(offset, offset + 4).arrayBuffer();
        if (lengthBytes.byteLength !== 4) throw new Error('暗号化フレームが欠けています。');
        const length = new DataView(lengthBytes).getUint32(0);
        offset += 4;
        if (length < 17 || length > FRAME_LIMIT + 16 || offset + length > part.file.size) throw new Error('暗号化フレームが破損しています。');
        let clear;
        try {
          clear = new Uint8Array(await crypto.subtle.decrypt(cipherOptions(part.bytes, index), key, await part.file.slice(offset, offset + length).arrayBuffer()));
        } catch { throw new Error('パスフレーズが違うかバックアップが破損しています。'); }
        offset += length;
        try {
          const { kind, row } = decodeFrame(clear);
          checkAbort(signal);
          if (index === 0) {
            counts = row.counts;
            if ((expectedBinding===null && Object.hasOwn(row,'binding')) || (expectedBinding!==null && expectedBinding!==undefined && row.binding!==expectedBinding)) throw new Error('既存の記録と成長記録が別のバックアップです。');
            if (kind !== 'catalog' || row.format !== 1 || row.schema !== 1 || typeof row.dataset !== 'string' ||
              !counts || Object.keys(counts).length !== STORES.length ||
              STORES.some(name => !Number.isSafeInteger(counts[name]) || counts[name] < 0 || counts[name] > TOTAL_LIMIT) ||
              STORES.reduce((sum, name) => sum + counts[name], 1) !== root.total) throw new Error('認証済み目録の形式・件数が不正です。');
          } else {
            if (!Object.hasOwn(seen, kind) || ++seen[kind] > counts[kind]) throw new Error('データ種別または件数が目録と一致しません。');
            const clean = kind === 'photos' ? await normalizePhoto(row) : row;
            await database.stageRow(session, kind, clean, signal);
          }
          onProgress?.(index + 1, root.total);
        } finally { clear.fill(0); }
      }
      if (offset !== part.file.size) throw new Error('分割ファイルに余分なデータがあります。');
    }
    await beforeActivate?.(counts,session);
    checkAbort(signal);
    await database.finishRestore(session, counts, signal,{verifyOnly});
    return { counts };
  } catch (error) {
    try { await database.discardRestore(session.id); } catch {
      // A later explicit discard can clear the recorded session after space is freed.
    }
    throw error;
  }
}
