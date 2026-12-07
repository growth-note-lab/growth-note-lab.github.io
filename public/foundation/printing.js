import { ageAt, formatOccurrence } from './dates.js';
import { normalizeJpeg } from './jpeg.js';
import { makeRecordPdf } from '../print.js';

export async function preparePrint(database, recordIds) {
  const capture = await database.capturePrint(recordIds);
  const entries = [];
  for (const [recordIndex, record] of capture.entries.entries()) {
    const age = capture.birthDate ? ageAt(capture.birthDate, record.occurred) : { kind: 'unknown' };
    const ageLabel = age.kind === 'exact' ? `${age.years}歳${age.months}か月` :
      age.kind === 'approximate' ? `月齢 ${age.minMonths}〜${age.maxMonths}か月（概算）` : '年齢・月齢不明';
    const measurements = [
      record.heightCm === undefined ? '' : `身長 ${record.heightCm} cm`,
      record.weightKg === undefined ? '' : `体重 ${record.weightKg} kg`,
    ].filter(Boolean).join('　');
    const events = record.events.map(event => `${formatOccurrence(event.occurred)}　${event.kind} ${event.value ?? ''}${event.unit ?? ''} ${event.text}`);
    const photos = [];
    for (const [photoIndex, photo] of record.photos.entries()) {
      try {
        photos.push((await normalizeJpeg(photo)).bytes);
      } catch (error) {
        throw new Error(`記録 ${recordIndex + 1} の写真 ${photoIndex + 1} の印刷用JPEGを確認できません。 ${error.message}`);
      }
    }
    entries.push({ title: record.title, dateLabel: formatOccurrence(record.occurred), photos,
      text: [ageLabel, measurements, record.body, ...events].filter(Boolean).join('\n') });
  }
  const file = await makeRecordPdf(entries);
  return { file, confirmPrinted: options => database.confirmPrint(capture, options) };
}
