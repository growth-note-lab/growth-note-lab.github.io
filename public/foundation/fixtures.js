import { checkAbort } from './model.js';

export async function generateSamples(database, megabytes, { signal, onProgress } = {}) {
  if (![100, 500].includes(megabytes)) throw new Error('見本の容量を選んでください。');
  const start = await database.capacityReport(signal);
  const target = megabytes * 1000 ** 2;
  const initial = start.find(area => area.type === 'active').bytes;
  if (initial >= target) return;
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 1200;
  const context = canvas.getContext('2d');
  const pixels = context.createImageData(canvas.width, canvas.height);
  let random = 0x5a23b51d;
  for (let i = 0; i < pixels.data.length; i += 4) {
    random ^= random << 13;
    random ^= random >>> 17;
    random ^= random << 5;
    pixels.data[i] = random;
    pixels.data[i + 1] = random >>> 8;
    pixels.data[i + 2] = random >>> 16;
    pixels.data[i + 3] = 255;
  }
  context.putImageData(pixels, 0, 0);
  const photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .94));
  canvas.width = canvas.height = 1;
  const active = await database.describe();
  let bytes = initial;
  while (bytes < target) {
    checkAbort(signal);
    const record = await database.saveRecord({ kind: 'daily', title: '大容量試験の架空記録', body: '色の点から生成した見本写真です。',
      occurred: { precision: 'unknown' } }, { dataset: active.set, photos: [photo, photo, photo, photo, photo], signal });
    for (const photoId of record.photoIds) {
      const image = await database.getImage('photos', photoId);
      const thumb = await database.getImage('photos', photoId, { thumbnail: true });
      if (!image || !thumb) throw new Error('試験データの保存先が切り替わりました。');
      bytes += image.size + thumb.size;
    }
    onProgress?.(bytes, target);
  }
}
