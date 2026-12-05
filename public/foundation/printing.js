import { ageAt, formatOccurrence } from './dates.js';
import { makeRecordPdf } from '../print.js';

export async function preparePrint(database, recordIds) {
  const capture = await database.capturePrint(recordIds);
  const entries = capture.entries.map(record => {
    const age = capture.birthDate ? ageAt(capture.birthDate, record.occurred) : { kind: 'unknown' };
    const ageLabel = age.kind === 'exact' ? `${age.years}歳${age.months}か月` :
      age.kind === 'approximate' ? `月齢 ${age.minMonths}〜${age.maxMonths}か月（概算）` : '年齢・月齢不明';
    const measurements = [
      record.heightCm === undefined ? '' : `身長 ${record.heightCm} cm`,
      record.weightKg === undefined ? '' : `体重 ${record.weightKg} kg`,
    ].filter(Boolean).join('　');
    const events = record.events.map(event => `${formatOccurrence(event.occurred)}　${event.kind} ${event.value ?? ''}${event.unit ?? ''} ${event.text}`);
    return { title: record.title, dateLabel: formatOccurrence(record.occurred), photos: record.photos,
      text: [ageLabel, measurements, record.body, ...events].filter(Boolean).join('\n') };
  });
  const file = await makeRecordPdf(entries);
  return { file, confirmPrinted: options => database.confirmPrint(capture, options) };
}
