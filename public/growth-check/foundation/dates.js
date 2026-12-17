const days = (y, m) => [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
const pad = n => String(n).padStart(2, '0');

export function occurrence(input) {
  const { precision, date, time, note } = input || {};
  const shape = { day: /^\d{4}-\d{2}-\d{2}$/, month: /^\d{4}-\d{2}$/, year: /^\d{4}$/ };
  if (precision === 'unknown') {
    if (date !== undefined || time !== undefined) throw new Error('不明な日時に確定値を指定できません。');
  } else {
    if (!Object.hasOwn(shape, precision) || typeof date !== 'string' || !shape[precision].test(date)) throw new Error('日付の精度と値が一致しません。');
    const [y, m, d] = date.split('-').map(Number);
    if (!y || (m !== undefined && (m < 1 || m > 12)) || (d !== undefined && (d < 1 || d > days(y, m)))) throw new Error('存在しない日付です。');
    if (time !== undefined && precision !== 'day') throw new Error('日付が確定しない時刻は注記に入力してください。');
  }
  const output = precision === 'unknown' ? { precision } : { precision, date };
  if (note !== undefined) {
    if (typeof note !== 'string' || note.length > 250) throw new Error('日時の注記が不正です。');
    output.note = note;
  }
  if (time !== undefined) {
    if (time?.kind === 'approximate' && typeof time.label === 'string' && time.label.trim() && time.label.length <= 80) {
      output.time = { kind: 'approximate', label: time.label };
    } else if (time?.kind === 'exact' && typeof time.value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time.value) &&
      (time.offset === undefined || /^(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(time.offset))) {
      output.time = { kind: 'exact', value: time.value };
      if (time.offset !== undefined) output.time.offset = time.offset;
    } else throw new Error('時刻の精度と値が一致しません。');
  }
  return output;
}

export function dateBounds(input) {
  const { precision, date } = occurrence(input);
  if (precision === 'unknown') return null;
  if (precision === 'day') return [date, date];
  if (precision === 'year') return [date + '-01-01', date + '-12-31'];
  const [year, month] = date.split('-').map(Number);
  return [date + '-01', date + '-' + pad(days(year, month))];
}

export function formatOccurrence(input) {
  const { date, time, note } = occurrence(input);
  let label = '日時不明';
  if (date) {
    const [y, m, d] = date.split('-');
    label = y + '年' + (m ? Number(m) + '月' : '') + (d ? Number(d) + '日' : '');
  }
  if (time?.kind === 'exact') label += ' ' + time.value + (time.offset ? ' ' + time.offset : '');
  if (time?.kind === 'approximate') label += ' ' + time.label + '（概時）';
  return note ? label + '（' + note + '）' : label;
}

function completedMonths(birth, date) {
  const [by, bm, bd] = birth.split('-').map(Number);
  const [y, m, d] = date.split('-').map(Number);
  return (y - by) * 12 + m - bm - Number(d < Math.min(bd, days(y, m)));
}

export function ageAt(birth, input) {
  occurrence({ precision: 'day', date: birth });
  const span = dateBounds(input);
  if (!span || span[0] < birth) return { kind: 'unknown' };
  const min = completedMonths(birth, span[0]);
  if (input.precision !== 'day') return { kind: 'approximate', minMonths: min, maxMonths: completedMonths(birth, span[1]) };
  return { kind: 'exact', years: Math.floor(min / 12), months: min % 12, totalMonths: min };
}

export function compareOccurrence(a, b) {
  const order = { year: 0, month: 1, day: 2, unknown: 3 };
  const left = a.occurred.date || '\uffff', right = b.occurred.date || '\uffff';
  return left.localeCompare(right) || order[a.occurred.precision] - order[b.occurred.precision] ||
    (a.occurred.time?.kind === 'exact' ? a.occurred.time.value : '\uffff').localeCompare(
      b.occurred.time?.kind === 'exact' ? b.occurred.time.value : '\uffff') ||
    a.enteredAt.localeCompare(b.enteredAt) || a.id.localeCompare(b.id);
}
