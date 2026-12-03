const MiB = 1024 * 1024;
export const MAX_SNAPSHOT = 32 * MiB;
export const MAX_PHOTO = 2 * MiB;
export const MAX_RECORDS = 128;
const sampleMeasurements = [
  ['1月', 84, 11.0], ['2月', 85, 11.2], ['3月', 87, 11.7],
  ['4月', 88, 12.0], ['5月', 89, 12.1], ['6月', 91, 12.6],
];
const fixtures = [
  { id: 'illness', kind: 'illness', date: '2026-02-11', title: '発熱と嘔吐の経過', text: '架空の記録です。\n\n1日目 07:20　38.2度。発熱を記録。\n1日目 09:10　嘔吐を1回記録。\n1日目 15:30　37.8度。様子を記録。\n2日目 08:00　37.0度。経過を記録。', photos: [] },
  { id: 'growth', kind: 'growth', date: '2026-06-30', title: '身長・体重の記録', text: '架空の測定値を6回分まとめました。', measurements: sampleMeasurements, photos: [] },
  { id: 'photos', kind: 'photos', date: '2026-07-18', title: '写真で残す成長記録', text: '架空の夏の記録です。見本画像は検証用に描いたものです。', photos: [] },
  { id: 'letter', kind: 'letter', date: '2026-08-02', title: '娘への手紙', text: Array.from({ length: 43 }, (_, index) => `手紙 ${index + 1}。今日の小さな出来事を覚えていてほしい。いつかこの手紙を読んだとき、毎日の暮らしにあった温かさを思い出せますように。「また一緒に歩こうね。」`).join('\n\n') + '\n\n手紙の結び。', photos: [] },
];
export const labels = { growth: '計測', illness: '体調', photos: '写真', letter: '手紙' };
export async function seedSnapshot() {
  const photos = await Promise.all(Array.from({ length: 5 }, async (_, index) => {
    const response = await fetch(new URL(`./assets/sample-${index + 1}.jpg`, import.meta.url));
    if (!response.ok) throw new Error('見本画像を読み込めませんでした。');
    return response.blob();
  }));
  return { version: 1, records: fixtures.map(record => record.id === 'photos' ? { ...record, photos } : record), printed: {} };
}

function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
}

export function validateSnapshot(snapshot) {
  if (snapshot?.version !== 1 || !Array.isArray(snapshot.records) || snapshot.records.length < 1 || snapshot.records.length > MAX_RECORDS) {
    throw new Error('バックアップの記録形式に対応していません。');
  }
  if (!snapshot.printed || Object.getPrototypeOf(snapshot.printed) !== Object.prototype) {
    throw new Error('印刷状況の形式が正しくありません。');
  }
  const ids = new Set(['timeline']);
  let bytes = 0;
  for (const record of snapshot.records) {
    if (!record || Object.getPrototypeOf(record) !== Object.prototype) throw new Error('記録の形式が正しくありません。');
    const { id, kind, date, title, text, photos, measurements } = record;
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(id) || ids.has(id) || !Object.hasOwn(labels, kind) ||
        !validDate(date) || typeof title !== 'string' || title.length < 1 || title.length > 120 ||
        typeof text !== 'string' || text.length > 20000 || !Array.isArray(photos) || photos.length > 5 ||
        (kind !== 'photos' && photos.length !== 0)) {
      throw new Error('記録に対応していない項目、または重複したIDがあります。');
    }
    if (kind === 'growth') {
      if (!Array.isArray(measurements) || measurements.length < 2 || measurements.length > 12 ||
          measurements.some(row => !Array.isArray(row) || row.length !== 3 || typeof row[0] !== 'string' ||
            !/^([1-9]|1[012])月$/.test(row[0]) || !Number.isFinite(row[1]) || row[1] < 20 || row[1] > 250 ||
            !Number.isFinite(row[2]) || row[2] < 1 || row[2] > 200)) {
        throw new Error('身長・体重の測定値の形式が正しくありません。');
      }
    } else if (measurements !== undefined) {
      throw new Error('計測以外の記録に測定値が含まれています。');
    }
    ids.add(id);
    for (const photo of photos) {
      if (!(photo instanceof Blob) || photo.type !== 'image/jpeg' || !photo.size || photo.size > MAX_PHOTO) {
        throw new Error('対応していない写真形式またはサイズです。');
      }
      bytes += photo.size;
    }
    bytes += 4 * (id.length + kind.length + date.length + title.length + text.length) + 512;
    if (bytes > MAX_SNAPSHOT) throw new Error('試作版で扱えるバックアップ容量（32 MiB）を超えています。');
  }
  for (const [id, when] of Object.entries(snapshot.printed)) {
    if (!ids.has(id) || typeof when !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(when) || !Number.isFinite(Date.parse(when))) {
      throw new Error('印刷状況に対応していない項目があります。');
    }
  }
  return snapshot;
}

export function validateJpeg(bytes) {
  if (bytes.length < 12 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 2; offset + 4 <= bytes.length;) {
    if (bytes[offset++] !== 0xff) return false;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length || marker === 0xda) return false;
    const size = view.getUint16(offset);
    if (size < 2 || offset + size > bytes.length) return false;
    if ([0xc0, 0xc1, 0xc2].includes(marker) && size >= 8) {
      const height = view.getUint16(offset + 3);
      const width = view.getUint16(offset + 5);
      return width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= 8000000;
    }
    offset += size;
  }
  return false;
}
