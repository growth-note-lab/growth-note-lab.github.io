import { validateJpeg, validateSnapshot } from './records.js';

const mm = value => value * 72 / 25.4;
const LEFT = mm(20), RIGHT = mm(15), TOP = mm(16), BOTTOM = mm(16);
const BODY = 11.5;
const prohibitedStart = /^[、。，．・：；？！‼⁇ー〜～）〕］｝〉》」』】〙〗〟’”｠»…‥ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶゝゞヽヾ々〻]/u;
const prohibitedEnd = /[（〔［｛〈《「『【〘〖〝‘“｟«]$/u;
const segmenter = new Intl.Segmenter('ja', { granularity: 'grapheme' });
let fontData;

export function wrapJapanese(text, measure, width) {
  const graphemes = Array.from(segmenter.segment(text.trim()), item => item.segment);
  const lines = [];
  let start = 0;
  while (start < graphemes.length) {
    let end = start, line = '';
    while (end < graphemes.length && measure(line + graphemes[end]) <= width) {
      line += graphemes[end++];
    }
    if (end < graphemes.length) {
      while (end > start && (prohibitedStart.test(graphemes[end]) || prohibitedEnd.test(graphemes[end - 1]))) end--;
      if (end === start) throw new Error('禁則文字が連続して行に収まりません。原文の改行位置を確認してください。');
    }
    lines.push(graphemes.slice(start, end).join('').trimEnd());
    start = end;
    while (graphemes[start] === ' ') start++;
  }
  return lines;
}

export function unsupportedCharacters(text, supported) {
  return [...new Set(Array.from(text).filter(char => {
    const value = char.codePointAt(0);
    if (char === '\n' || char === '\r') return false;
    const invisibleSequence = /[\p{Cf}\p{Cc}\p{Cs}\p{M}\p{Extended_Pictographic}]/u.test(char);
    return invisibleSequence || !supported.has(value);
  }))];
}

async function loadFont() {
  if (!fontData) {
    fontData = fetch(new URL('./vendor/noto-sans-jp.ttf', import.meta.url))
      .then(response => {
        if (!response.ok) throw new Error('日本語フォントを読み込めませんでした。');
        return response.arrayBuffer();
      })
      .catch(error => { fontData = undefined; throw error; });
  }
  return fontData;
}

export async function makePdf(snapshot, id) {
  validateSnapshot(snapshot);
  const inTimeline = id === 'timeline';
  const records = inTimeline ? [...snapshot.records].sort((a, b) => a.date.localeCompare(b.date)) : snapshot.records.filter(record => record.id === id);
  return renderPdf(records, inTimeline, `growth-${id}.pdf`);
}

// Foundation entries already have validated fields and formatted occurrence labels.
export function makeRecordPdf(entries, overview = undefined) {
  return renderPdf(entries.map(entry => ({ ...entry, text: entry.text, date: entry.dateLabel, kind: 'entry' })), !overview && entries.length > 1, overview?.graphOnly ? 'taitai-growth-overview.pdf' : 'taitai-records.pdf', overview);
}

async function renderPdf(records, inTimeline, filename, overview) {
  if (!records.length && !overview?.graphOnly) throw new Error('印刷する記録がありません。');
  const { PDFDocument, PageSizes, rgb } = globalThis.PDFLib;
  const artwork=overview?.artwork;
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(globalThis.fontkit);
  const heading=artwork?.heading?await pdf.embedPng(await artwork.heading.arrayBuffer()):null;
  const watermark=artwork?.watermark?await pdf.embedPng(await artwork.watermark.arrayBuffer()):null;
  const fit=(image,w,h)=>{const n=Math.min(w/image.width,h/image.height);return {width:image.width*n,height:image.height*n};};
  // The full-font PDF uses the font's character map for text extraction.
  // Avoid unmapped localized numerals and Latin ligatures in the growth report.
  const font = await pdf.embedFont(await loadFont(), overview
    ? { subset: false, features: { locl: false, liga: false } }
    : { subset: false });
  const charset = new Set(font.getCharacterSet());
  const invalid = unsupportedCharacters(records.map(record => record.title + '\n' + record.text + '\n' + (record.date || '')).join('\n'), charset);
  if (invalid.length) {
    const description = invalid.slice(0, 8).map(char => `「${char}」 U+${char.codePointAt(0).toString(16).toUpperCase()}`).join('、');
    throw new Error(`PDFに表示できない文字があります（${description}）。文字欠けを防ぐため生成を中止しました。`);
  }

  const ink = rgb(.14, .14, .14), gray = rgb(.35, .35, .35), rule = rgb(.70, .70, .70);
  const width = PageSizes.A4[0] - LEFT - RIGHT;
  let page, y, continuation;

  function line(text, x, baseline, size = BODY, color = ink) {
    const content = text;
    if (x < LEFT - .1 || x + font.widthOfTextAtSize(content, size) > PageSizes.A4[0] - RIGHT + .01 || baseline < mm(9) - .01) {
      throw new Error('印刷内容がA4の余白内に収まりません。');
    }
    page.drawText(content, { x, y: baseline, size, font, color });
  }

  function newPage(title, date) {
    if (pdf.getPageCount() >= 100) throw new Error('試作版のPDFは100ページまで生成できます。');
    page = pdf.addPage(PageSizes.A4);
    y = page.getHeight() - TOP;
    if(watermark){const d=fit(watermark,mm(95),mm(95));page.drawImage(watermark,{...d,x:LEFT+(width-d.width)/2,y:(page.getHeight()-d.height)/2,opacity:Math.min(.15,artwork.settings.opacity)});}
    if(heading){const d=fit(heading,width,mm(18));page.drawImage(heading,{...d,x:LEFT+(width-d.width)/2,y:y-d.height});y-=d.height+14;}
    if (inTimeline) {
      line('成長のあゆみ', LEFT, y, 10, gray);
      y -= 23;
    }
    for (const titleLine of wrapJapanese(title, text => font.widthOfTextAtSize(text, 19), width)) {
      line(titleLine, LEFT, y, 19);
      y -= 25;
    }
    if (date) {
      const label = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.replaceAll('-', '/') : date;
      for (const row of wrapJapanese(label, text => font.widthOfTextAtSize(text, 10), width)) {
        line(row, LEFT, y, 10, gray);
        y -= 16;
      }
      y -= 5;
    }
    page.drawLine({ start: { x: LEFT, y }, end: { x: LEFT + width, y }, color: rule, thickness: .55 });
    y -= 25;
  }

  function paragraph(text) {
    for (const block of text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n')) {
      if (!block.trim()) {
        y -= 8;
        continue;
      }
      const rows = wrapJapanese(block, value => font.widthOfTextAtSize(value, BODY), width);
      for (const [index, row] of rows.entries()) {
        if (y < BOTTOM + 6 || (index === 0 && rows.length > 1 && y < BOTTOM + 23)) newPage(continuation);
        line(row, LEFT, y);
        y -= 17;
      }
    }
    y -= 9;
  }

  function graph(title, unit, measurements, series) {
    const values = measurements.map(row => row[series]);
    const interval = series === 1 ? 2 : .5;
    const minimum = Math.floor(Math.min(...values) / interval) * interval - interval;
    const maximum = Math.ceil(Math.max(...values) / interval) * interval + interval;
    const x0 = LEFT + 37, span = width - 72, height = 86;
    const base = y - 113;
    line(`${title} (${unit})`, LEFT, y, 12);
    for (let tick = 0; tick <= 2; tick++) {
      const at = base + height * tick / 2;
      page.drawLine({ start: { x: x0, y: at }, end: { x: x0 + span, y: at }, color: rule, thickness: .55 });
      line(String(minimum + tick * (maximum - minimum) / 2), LEFT, at - 3, 9);
    }
    let prior;
    for (const [index, value] of values.entries()) {
      const point = { x: x0 + span * index / (values.length - 1), y: base + height * (value - minimum) / (maximum - minimum) };
      if (prior) page.drawLine({ start: prior, end: point, color: ink, thickness: 1.6 });
      page.drawCircle({ ...point, size: 2.6, color: ink });
      line(measurements[index][0], point.x - 5, base - 18, 9);
      prior = point;
    }
    y = base - 47;
  }

  async function photoGrid(photos, label) {
    const gap = mm(7), cell = (width - gap) / 2, frameHeight = mm(46), rowHeight = frameHeight + 34;
    for (const [index, photo] of photos.entries()) {
      const column = index % 2;
      if (column === 0 && y - rowHeight < BOTTOM) newPage(continuation);
      const photoBytes = photo instanceof Uint8Array ? photo : new Uint8Array(await photo.arrayBuffer());
      if (!validateJpeg(photoBytes)) throw new Error(`写真 ${index + 1} をPDFに表示できません。`);
      const image = await pdf.embedJpg(photoBytes);
      const scale = Math.min(cell / image.width, frameHeight / image.height);
      const photoWidth = image.width * scale, photoHeight = image.height * scale;
      const x = LEFT + column * (cell + gap);
      page.drawImage(image, { x: x + (cell - photoWidth) / 2, y: y - photoHeight, width: photoWidth, height: photoHeight });
      line(`${label} ${index + 1}`, x, y - frameHeight - 12, 9, gray);
      if (column === 1) y -= rowHeight;
    }
  }

  if (overview) {
    continuation = '身長・体重グラフ（続き）';
    newPage('身長・体重のあゆみ', overview.period);
    const accent = overview.mono ? ink : rgb(.1,.38,.30);
    for (const {title, unit, model} of overview.graphs) {
      if (y - 164 < BOTTOM) newPage(continuation);
      line(title + '（' + unit + '）' + (overview.graphOnly && model ? '  ' + model.points.length + '件' : ''), LEFT, y, 13);
      if (!model) { y -= 24; paragraph('この期間に測った日が分かる記録はありません。'); continue; }
      const x0=LEFT+42, x1=LEFT+width-14, base=y-116, h=88;
      const xy=p=>({x:x0+(x1-x0)*p.x,y:base+h*p.y});
      for (const tick of model.yTicks) {
        const at=base+h*tick.y;
        page.drawLine({start:{x:x0,y:at},end:{x:x1,y:at},color:rule,thickness:.6});
        line(tick.label,LEFT,at-3,9);
      }
      for (const [a,b] of model.segments) page.drawLine({start:xy(a),end:xy(b),color:accent,thickness:1.35});
      for (const point of model.points) page.drawCircle({...xy(point), size:model.points.length > 90 ? 1.55 : 2.7,color:accent});
      for (const tick of model.xTicks) {
        const w=font.widthOfTextAtSize(tick.label,9);
        line(tick.label,Math.min(x1-w,Math.max(x0,x0+(x1-x0)*tick.x-w/2)),base-17,9);
      }
      y=base-46;
    }
    paragraph('測った日が分からない記録はグラフに含めていません。');
  }

  for (const record of records) {
    continuation = record.title + '（続き）';
    newPage(record.title, record.date);
    paragraph(record.text);
    if (record.kind === 'growth') {
      if (y < BOTTOM + 360) newPage(continuation);
      graph('身長', 'cm', record.measurements, 1);
      graph('体重', 'kg', record.measurements, 2);
      paragraph(record.measurements.map(([month, height, weight]) => `${month}　身長 ${height} cm　体重 ${weight} kg`).join('\n'));
    }
    if (record.photos.length) await photoGrid(record.photos, record.kind === 'entry' ? '写真' : '見本写真');
  }

  const pages = pdf.getPages();
  for (const [index, sheet] of pages.entries()) {
    page = sheet;
    line(`${index + 1} / ${pages.length}`, LEFT + width / 2 - 10, mm(9), 9, gray);
  }
  pdf.setTitle(overview?.graphOnly ? '身長・体重のあゆみ' : inTimeline ? '成長のあゆみ' : records[0].title);
  const bytes = await pdf.save();
  return new File([bytes], filename, { type: 'application/pdf' });
}
