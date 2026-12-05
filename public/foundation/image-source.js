const PIXEL_LIMIT = 32_000_000;
const METADATA_LIMIT = 1024 * 1024;
const HEIC_BRANDS = new Set(['heic', 'heix']);
const ascii = (bytes, offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length));

export function assertSourceDimensions(width, height) {
  if (!width || !height || Math.max(width, height) > 16384 || !Number.isSafeInteger(width * height) || width * height > PIXEL_LIMIT) {
    throw new Error('画像の寸法が大きすぎるか不正です。');
  }
}

export function jpegDimensions(bytes, { sanitized = false } = {}) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let dimensions;
  for (let offset = 2; offset + 4 <= bytes.length;) {
    if (bytes[offset++] !== 255) break;
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (marker === 0xda && dimensions) return dimensions;
    if (offset + 2 > bytes.length) break;
    const size = view.getUint16(offset);
    if (size < 2 || offset + size > bytes.length) break;
    if (sanitized && ((marker >= 0xe1 && marker <= 0xef && marker !== 0xe2 && marker !== 0xee) || marker === 0xfe)) {
      throw new Error('JPEGに未処理のメタデータがあります。');
    }
    if ([0xc0, 0xc1, 0xc2].includes(marker) && size >= 8) {
      dimensions = [view.getUint16(offset + 5), view.getUint16(offset + 3)];
    }
    offset += size;
  }
  throw new Error('JPEGの寸法を取得できません。');
}

function box(bytes, limit) {
  if (bytes.length < 8) throw new Error('HEICの構造が不正です。');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const small = view.getUint32(0);
  const header = small === 1 ? 16 : 8;
  if (bytes.length < header) throw new Error('HEICの構造が不正です。');
  const size = small === 1 ? Number(view.getBigUint64(8)) : small || limit;
  if (!Number.isSafeInteger(size) || size < header || size > limit) throw new Error('HEICの構造が不正です。');
  return { type: ascii(bytes, 4, 4), size, header };
}

function imageProperties(bytes, metaHeader) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let found = false;
  function visit(start, end, parent) {
    for (let offset = start; offset < end;) {
      const item = box(bytes.subarray(offset, end), end - offset);
      const content = offset + item.header;
      if ((parent === 'meta' && item.type === 'iprp') || (parent === 'iprp' && item.type === 'ipco')) {
        visit(content, offset + item.size, item.type);
      } else if (parent === 'ipco' && item.type === 'ispe') {
        if (item.size !== item.header + 12) throw new Error('HEICの寸法情報が不正です。');
        assertSourceDimensions(view.getUint32(content + 4), view.getUint32(content + 8));
        found = true;
      }
      offset += item.size;
    }
  }
  visit(metaHeader + 4, bytes.length, 'meta');
  if (!found) throw new Error('対応するHEICの寸法情報がありません。');
}

async function checkHeic(file, prefix) {
  const ftyp = box(prefix, file.size);
  if (ftyp.header !== 8 || ftyp.size < 16 || ftyp.size > 1024 || ftyp.size % 4) throw new Error('HEICの形式が不正です。');
  const brands = new Uint8Array(await file.slice(0, ftyp.size).arrayBuffer());
  const primary = ascii(brands, 8, 4);
  const options = [];
  for (let offset = 16; offset + 4 <= brands.length; offset += 4) options.push(ascii(brands, offset, 4));
  if (!(HEIC_BRANDS.has(primary) || (primary === 'mif1' && options.some(brand => HEIC_BRANDS.has(brand)))) ||
      options.some(brand => ['msf1', 'hevc', 'hevx'].includes(brand))) throw new Error('このHEIF形式には対応していません。静止画を選んでください。');
  let offset = ftyp.size;
  for (let count = 0; offset < file.size && count < 64; count++) {
    const bytes = new Uint8Array(await file.slice(offset, offset + 16).arrayBuffer());
    const item = box(bytes, file.size - offset);
    if (item.type === 'meta') {
      if (item.size > METADATA_LIMIT) throw new Error('HEICのメタデータが大きすぎます。');
      imageProperties(new Uint8Array(await file.slice(offset, offset + item.size).arrayBuffer()), item.header);
      return;
    }
    offset += item.size;
  }
  throw new Error('対応するHEICの画像情報がありません。');
}

export async function inspectImageSource(file) {
  const bytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const view = new DataView(bytes.buffer);
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    const dimensions = jpegDimensions(new Uint8Array(await file.slice(0, METADATA_LIMIT).arrayBuffer()));
    assertSourceDimensions(...dimensions);
    return 'image/jpeg';
  }
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((byte, i) => byte === bytes[i])) {
    if (bytes.length < 24 || view.getUint32(8) !== 13 || ascii(bytes, 12, 4) !== 'IHDR') throw new Error('PNGの形式が不正です。');
    assertSourceDimensions(view.getUint32(16), view.getUint32(20));
    return 'image/png';
  }
  if (bytes.length >= 30 && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    const chunk = ascii(bytes, 12, 4);
    if (chunk === 'VP8X' && !(bytes[20] & 2)) {
      const int24 = i => bytes[i] + bytes[i + 1] * 256 + bytes[i + 2] * 65536;
      assertSourceDimensions(1 + int24(24), 1 + int24(27));
    } else if (chunk === 'VP8L' && bytes[20] === 47) {
      const packed = view.getUint32(21, true);
      assertSourceDimensions(1 + (packed & 0x3fff), 1 + ((packed >>> 14) & 0x3fff));
    } else if (chunk === 'VP8 ' && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 42) {
      assertSourceDimensions(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
    } else throw new Error('WebPの形式が不正か、動画が含まれています。');
    return 'image/webp';
  }
  if (ascii(bytes, 4, 4) === 'ftyp') {
    await checkHeic(file, bytes);
    return 'image/heic';
  }
  throw new Error('JPEG・PNG・WebP・HEICの静止画を選んでください。');
}
