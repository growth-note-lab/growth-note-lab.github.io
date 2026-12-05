export const MAIN_BYTES = 4 * 1024 * 1024;
export const THUMB_BYTES = 512 * 1024;
const ACCEPTED = new Set(['image/jpeg', 'image/png', 'image/webp']);

function canvasBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (!blob || blob.type !== type) reject(new Error('画像の変換に失敗しました。'));
    else resolve(blob);
  }, type, quality));
}

export function assertRaster(asset, kind) {
  const mime = kind === 'photos' ? 'image/jpeg' : 'image/png';
  if (!(asset.image instanceof Blob) || asset.image.type !== mime || !asset.image.size || asset.image.size > MAIN_BYTES ||
      !Number.isInteger(asset.width) || !Number.isInteger(asset.height) || asset.width < 1 || asset.height < 1 ||
      Math.max(asset.width, asset.height) > 2400 ||
      !(asset.thumbnail instanceof Blob) || asset.thumbnail.type !== mime || !asset.thumbnail.size || asset.thumbnail.size > THUMB_BYTES) {
    throw new Error('画像の形式・寸法・容量が規定外です。');
  }
}

async function rasterize(bitmap, max, type) {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d', { alpha: type === 'image/png' });
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await canvasBlob(canvas, type, 0.9);
  const result = { blob, width: canvas.width, height: canvas.height };
  canvas.width = canvas.height = 1;
  return result;
}

export async function prepareImage(file, kind = 'photos') {
  if (!['photos', 'illustrations'].includes(kind) || !(file instanceof Blob) || !ACCEPTED.has(file.type) || !file.size || file.size > 24 * 1024 * 1024) {
    throw new Error('24 MiB以下のJPEG・PNG・WebPを選んでください。');
  }
  const type = kind === 'photos' ? 'image/jpeg' : 'image/png';
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 32_000_000) throw new Error('画像の寸法が大きすぎます。');
    const main = await rasterize(bitmap, 2400, type);
    const thumb = await rasterize(bitmap, 320, type);
    const asset = { image: main.blob, thumbnail: thumb.blob, width: main.width, height: main.height };
    assertRaster(asset, kind);
    return asset;
  } finally {
    bitmap.close();
  }
}

function cleanRasterDimensions(bytes, kind) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (kind === 'photos') {
    if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw new Error('JPEGの形式が不正です。');
    let dimensions;
    for (let offset = 2; offset + 4 <= bytes.length;) {
      if (bytes[offset++] !== 255) break;
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda && dimensions) return dimensions;
      if (offset + 2 > bytes.length) break;
      const size = view.getUint16(offset);
      if (size < 2 || offset + size > bytes.length) break;
      if ((marker >= 0xe1 && marker <= 0xef && marker !== 0xe2 && marker !== 0xee) || marker === 0xfe) {
        throw new Error('JPEGに未処理のメタデータがあります。');
      }
      if ([0xc0, 0xc1, 0xc2].includes(marker) && size >= 8) {
        dimensions = [view.getUint16(offset + 5), view.getUint16(offset + 3)];
      }
      offset += size;
    }
  } else {
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (!signature.every((value, i) => bytes[i] === value)) throw new Error('PNGの形式が不正です。');
    let dimensions;
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = view.getUint32(offset);
      const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
      if (offset + length + 12 > bytes.length) break;
      if (type === 'IHDR' && length === 13 && offset === 8) dimensions = [view.getUint32(offset + 8), view.getUint32(offset + 12)];
      if (['eXIf', 'tEXt', 'zTXt', 'iTXt', 'acTL'].includes(type)) throw new Error('PNGに未処理のメタデータまたは動画が含まれます。');
      offset += length + 12;
      if (type === 'IEND' && offset === bytes.length && dimensions) return dimensions;
    }
  }
  throw new Error('画像の寸法を取得できません。');
}

export async function verifyImage(asset, kind) {
  assertRaster(asset, kind);
  for (const [isThumb, blob] of [[false, asset.image], [true, asset.thumbnail]]) {
    const [width, height] = cleanRasterDimensions(new Uint8Array(await blob.arrayBuffer()), kind);
    if (!width || !height || (isThumb ? Math.max(width, height) > 320 :
        width !== asset.width || height !== asset.height)) throw new Error('画像寸法が一致しません。');
    const bitmap = await createImageBitmap(blob);
    try {
      if (bitmap.width !== width || bitmap.height !== height) throw new Error('画像を復号したときの寸法が一致しません。');
    } finally { bitmap.close(); }
  }
}
