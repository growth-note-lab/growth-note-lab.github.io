import { MAX_SNAPSHOT, MAX_RECORDS, MAX_PHOTO, validateJpeg, validateSnapshot } from './records.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const MAGIC = encoder.encode('GNBOOK01');
const HEADER = 37;
const ITERATIONS = 600000;
const PART_LIMIT = 8 * 1024 * 1024;
const FRAME_LIMIT = 12 * 1024 * 1024;
const MAX_PARTS = 16;
const check = signal => {
  if (signal?.aborted) throw new DOMException('処理を中止しました。', 'AbortError');
};

async function derive(password, salt) {
  const raw = encoder.encode(password);
  try {
    const material = await crypto.subtle.importKey('raw', raw, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
      material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
  } finally {
    raw.fill(0);
  }
}

function config(header, index) {
  const iv = new Uint8Array(12);
  iv.set(header.subarray(24, 32));
  new DataView(iv.buffer).setUint32(8, index);
  const additionalData = new Uint8Array(HEADER + 4);
  additionalData.set(header);
  new DataView(additionalData.buffer).setUint32(HEADER, index);
  return { name: 'AES-GCM', iv, additionalData, tagLength: 128 };
}

function u32(value) {
  const data = new Uint8Array(4);
  new DataView(data.buffer).setUint32(0, value);
  return data;
}

function recordBlob({ photos, ...record }) {
  const json = encoder.encode(JSON.stringify({ record, sizes: photos.map(photo => photo.size) }));
  return new Blob([u32(json.length), json, ...photos]);
}

export async function exportArchive(snapshot, password, { signal, partLimit = PART_LIMIT } = {}) {
  validateSnapshot(snapshot);
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) {
    throw new Error('パスフレーズは12文字以上256文字以内で入力してください。');
  }
  const frames = [new Blob([encoder.encode(JSON.stringify({ version: 1, count: snapshot.records.length, printed: snapshot.printed }))]), ...snapshot.records.map(recordBlob)];
  const groups = [];
  let group = [];
  let size = HEADER;
  for (const frame of frames) {
    const cost = frame.size + 20;
    if (group.length && size + cost > partLimit) {
      groups.push(group);
      group = [];
      size = HEADER;
    }
    group.push(frame);
    size += cost;
  }
  groups.push(group);
  if (groups.length > MAX_PARTS) throw new Error('バックアップの分割数が上限を超えています。');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const nonce = crypto.getRandomValues(new Uint8Array(8));
  check(signal);
  const key = await derive(password, salt);
  const id = Array.from(salt.subarray(0, 6), byte => byte.toString(16).padStart(2, '0')).join('');
  const files = [];
  let index = 0;
  for (const [part, entries] of groups.entries()) {
    const header = new Uint8Array(HEADER);
    header.set(MAGIC);
    header.set(salt, 8);
    header.set(nonce, 24);
    header.set([part, groups.length, index, entries.length, frames.length], 32);
    const output = [header];
    for (const frame of entries) {
      check(signal);
      const original = new Uint8Array(await frame.arrayBuffer());
      try {
        const sealed = await crypto.subtle.encrypt(config(header, index++), key, original);
        output.push(u32(sealed.byteLength), sealed);
      } finally {
        original.fill(0);
      }
    }
    const suffix = groups.length === 1 ? '' : `-${String(part + 1).padStart(2, '0')}of${groups.length}`;
    files.push(new File(output, `growth-${id}${suffix}.growthbackup`, { type: 'application/octet-stream' }));
  }
  check(signal);
  return files;
}

async function readHeader(file) {
  if (!(file instanceof Blob) || file.size < HEADER + 20 || file.size > FRAME_LIMIT + PART_LIMIT) {
    throw new Error('バックアップファイルの大きさが正しくありません。');
  }
  const header = new Uint8Array(await file.slice(0, HEADER).arrayBuffer());
  if (!MAGIC.every((byte, index) => byte === header[index])) throw new Error('このバックアップ形式には対応していません。');
  return { file, header, part: header[32], total: header[33], first: header[34], count: header[35], frames: header[36] };
}

function decodeRecord(plaintext) {
  if (plaintext.length < 4) throw new Error('記録の形式が正しくありません。');
  const length = new DataView(plaintext.buffer).getUint32(0);
  if (length < 2 || length > 100000 || length + 4 > plaintext.length) throw new Error('記録の長さが正しくありません。');
  const { record, sizes } = JSON.parse(decoder.decode(plaintext.subarray(4, length + 4)));
  if (!record || !Array.isArray(sizes) || sizes.length > 5) throw new Error('写真の形式が正しくありません。');
  let offset = length + 4;
  const photos = sizes.map(size => {
    if (!Number.isInteger(size) || size < 1 || size > MAX_PHOTO || offset + size > plaintext.length) {
      throw new Error('写真の長さが正しくありません。');
    }
    const bytes = plaintext.subarray(offset, offset += size);
    if (!validateJpeg(bytes)) throw new Error('バックアップ内に表示できないJPEGがあります。');
    return new Blob([bytes], { type: 'image/jpeg' });
  });
  if (offset !== plaintext.length) throw new Error('記録に余分なデータがあります。');
  return { ...record, photos };
}

export async function importArchive(files, password, { signal, onProgress } = {}) {
  check(signal);
  if (!files.length || files.length > MAX_PARTS ||
      files.reduce((sum, file) => sum + file.size, 0) > MAX_SNAPSHOT + 256 * 1024) {
    throw new Error('ファイル数またはサイズが試作版の上限を超えているか、ファイルが選ばれていません。');
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 256) throw new Error('作成時のパスフレーズを入力してください。');
  const parts = (await Promise.all(files.map(readHeader))).sort((left, right) => left.part - right.part);
  const root = parts[0];
  let position = 0;
  for (const [index, part] of parts.entries()) {
    if (part.total !== parts.length || part.part !== index || part.first !== position || !part.count ||
        part.frames !== root.frames || !root.header.subarray(8, 32).every((byte, i) => byte === part.header[i + 8])) {
      throw new Error('分割ファイルに欠落・重複があるか、別のバックアップが混ざっています。');
    }
    position += part.count;
  }
  if (position !== root.frames || position < 2 || position > MAX_RECORDS + 1) throw new Error('バックアップの記録数が正しくありません。');
  const key = await derive(password, root.header.subarray(8, 24));
  let metadata;
  const records = [];
  for (const { file, header, first, count } of parts) {
    let offset = HEADER;
    for (let index = first; index < first + count; index++) {
      check(signal);
      const size = await file.slice(offset, offset + 4).arrayBuffer();
      if (size.byteLength !== 4) throw new Error('バックアップが途中で終わっています。');
      const length = new DataView(size).getUint32(0);
      offset += 4;
      if (length < 17 || length > FRAME_LIMIT || offset + length > file.size) throw new Error('バックアップの一部が壊れています。');
      const sealed = await file.slice(offset, offset + length).arrayBuffer();
      offset += length;
      let plaintext;
      try {
        plaintext = new Uint8Array(await crypto.subtle.decrypt(config(header, index), key, sealed));
      } catch {
        throw new Error('パスフレーズが違うか、バックアップが壊れています。');
      }
      try {
        check(signal);
        if (index === 0) metadata = JSON.parse(decoder.decode(plaintext));
        else {
          const record = decodeRecord(plaintext);
          for (const photo of record.photos) {
            check(signal);
            const image = await createImageBitmap(photo);
            image.close();
          }
          records.push(record);
        }
        onProgress?.(index + 1, position);
      } finally {
        plaintext.fill(0);
      }
    }
    if (offset !== file.size) throw new Error('バックアップに余分なデータがあります。');
  }
  check(signal);
  if (metadata?.count !== records.length) throw new Error('バックアップの記録件数が一致しません。');
  return validateSnapshot({ version: metadata?.version, records, printed: metadata?.printed });
}
