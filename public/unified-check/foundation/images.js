import { assertSourceDimensions, inspectImageSource } from './image-source.js';
import { normalizeJpeg } from './jpeg.js';

export const MAIN_BYTES = 4 * 1024 * 1024;
export const THUMB_BYTES = 512 * 1024;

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

async function decodeSource(file, mime) {
  const input = file.type === mime ? file : file.slice(0, file.size, mime);
  try {
    const bitmap = await createImageBitmap(input, { imageOrientation: 'from-image' });
    return { drawable: bitmap, close: () => bitmap.close() };
  } catch (error) {
    if (mime !== 'image/heic') throw error;
  }
  // Some WebKit configurations expose HEIC to HTMLImageElement but not ImageBitmap.
  const address = URL.createObjectURL(input);
  const element = new Image();
  try {
    element.src = address;
    await element.decode();
    return { drawable: element, close: () => URL.revokeObjectURL(address) };
  } catch {
    URL.revokeObjectURL(address);
    throw new Error('この端末ではHEICを読み込めません。互換モードで同じ写真を選び直してください。');
  }
}

export async function prepareImage(file, kind = 'photos') {
  if (!['photos', 'illustrations'].includes(kind) || !(file instanceof Blob) || !file.size || file.size > 24 * 1024 * 1024) {
    throw new Error('24 MiB以下のJPEG・PNG・WebP・HEICの静止画を選んでください。');
  }
  const mime = await inspectImageSource(file);
  const type = kind === 'photos' ? 'image/jpeg' : 'image/png';
  const { drawable, close } = await decodeSource(file, mime);
  try {
    assertSourceDimensions(drawable.width, drawable.height);
    const main = await rasterize(drawable, 2400, type);
    const thumb = await rasterize(drawable, 320, type);
    const asset = { image: main.blob, thumbnail: thumb.blob, width: main.width, height: main.height };
    if (kind === 'photos') return normalizePhoto(asset);
    await verifyImage(asset, kind);
    return asset;
  } finally { close(); }
}

function cleanPngDimensions(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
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
  throw new Error('画像の寸法を取得できません。');
}

function checkDimensions(asset, isThumb, width, height) {
  if (!width || !height || (isThumb ? Math.max(width, height) > 320 :
      width !== asset.width || height !== asset.height)) throw new Error('画像寸法が一致しません。');
}

// A normalized copy can be safely used for storage, backup, and PDF export.
export async function normalizePhoto(asset) {
  assertRaster(asset, 'photos');
  const clean = { ...asset };
  for (const field of ['image', 'thumbnail']) {
    const { blob, width, height } = await normalizeJpeg(asset[field]);
    checkDimensions(asset, field === 'thumbnail', width, height);
    clean[field] = blob;
  }
  return clean;
}

export async function verifyImage(asset, kind) {
  assertRaster(asset, kind);
  for (const [isThumb, blob] of [[false, asset.image], [true, asset.thumbnail]]) {
    let width, height;
    if (kind === 'photos') {
      const result = await normalizeJpeg(blob);
      if (result.blob !== blob) throw new Error('JPEGに未処理のメタデータがあります。');
      ({ width, height } = result);
    } else {
      [width, height] = cleanPngDimensions(new Uint8Array(await blob.arrayBuffer()));
    }
    checkDimensions(asset, isThumb, width, height);
    const bitmap = await createImageBitmap(blob);
    try {
      if (bitmap.width !== width || bitmap.height !== height) throw new Error('画像を復号したときの寸法が一致しません。');
    } finally { bitmap.close(); }
  }
}

export async function prepareExactIllustration(file){
 if(!(file instanceof Blob)||!file.size||file.size>MAIN_BYTES)throw Error('絵は4 MiB以下のPNGを選んでください。');
 const bytes=new Uint8Array(await file.arrayBuffer()),[width,height]=cleanPngDimensions(bytes);
 if(Math.max(width,height)>2400||width<1||height<1)throw Error('絵は縦横2400画素以内にしてください。原画は縮小しません。');
 const view=new DataView(bytes.buffer),allowed=new Set(['IHDR','PLTE','tRNS','IDAT','IEND','sRGB','gAMA','cHRM','pHYs']);
 for(let at=8;at+12<=bytes.length;){
  const len=view.getUint32(at),kind=String.fromCharCode(...bytes.subarray(at+4,at+8));
  if(!allowed.has(kind)||at+12+len>bytes.length)throw Error('加工せずに保存できないPNGです。別のPNGを選んでください。');
  at+=12+len;
 }
 const image=new Blob([bytes],{type:'image/png'}),bitmap=await createImageBitmap(image);
 try{
  if(bitmap.width!==width||bitmap.height!==height)throw Error('絵の寸法が一致しません。');
  const thumb=await rasterize(bitmap,320,'image/png');
  const asset={image,thumbnail:thumb.blob,width,height};
  await verifyImage(asset,'illustrations');return asset;
 }finally{bitmap.close();}
}
