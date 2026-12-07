const jfif = Uint8Array.of(255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0);
const adobe = Uint8Array.of(255, 238, 0, 14, 65, 100, 111, 98, 101, 0, 100, 0, 0, 0, 0, 0);
const frameMarkers = new Set([0xc0, 0xc1, 0xc2]);
const codingMarkers = new Set([...frameMarkers, 0xc4, 0xda, 0xdb, 0xdd]);
const invalid = () => new Error('JPEGの形式が不正です。');

export async function normalizeJpeg(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (bytes[0] !== 255 || bytes[1] !== 216) throw invalid();
  const view = new DataView(bytes.buffer);
  const output = [];
  let keep = 0, offset = 2, segments = 0, scanning = false, hadScan = false;
  let width, height, hadJfif = false, hadAdobe = false;
  while (offset < bytes.length) {
    if (scanning) {
      offset = bytes.indexOf(255, offset);
      if (offset < 0) break;
    }
    const start = offset;
    if (bytes[offset++] !== 255) throw invalid();
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    if (scanning && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    scanning = false;
    if (++segments > 4096) throw invalid();
    if (marker === 0xd9) {
      if (!hadScan || offset !== bytes.length) throw invalid();
      if (!keep) return { blob, bytes, width, height };
      output.push(bytes.subarray(keep));
      const normalized = new Uint8Array(output.reduce((size, chunk) => size + chunk.length, 0));
      let position = 0;
      for (const chunk of output) {
        normalized.set(chunk, position);
        position += chunk.length;
      }
      return { blob: new Blob([normalized], { type: 'image/jpeg' }), bytes: normalized, width, height };
    }
    if (offset + 2 > bytes.length) throw invalid();
    const size = view.getUint16(offset);
    const end = offset + size;
    if (size < 2 || end > bytes.length) throw invalid();
    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
      let replacement;
      // Regenerate only fixed coding identifiers. Never copy an APP/COM payload.
      if (marker === 0xe0 && !hadJfif && !hadScan && size >= 16 &&
          jfif.subarray(4, 9).every((value, i) => value === bytes[offset + 2 + i])) {
        hadJfif = true;
        replacement = jfif;
      }
      if (marker === 0xee && !hadAdobe && !hadScan && size === 14 && bytes[end - 1] <= 2 &&
          adobe.subarray(4, 9).every((value, i) => value === bytes[offset + 2 + i])) {
        hadAdobe = true;
        replacement = adobe.slice();
        replacement[15] = bytes[end - 1]; // Color transform, used by JPEG decoders.
      }
      if (!replacement || end - start !== replacement.length ||
          !replacement.every((value, i) => value === bytes[start + i])) {
        if (keep < start) output.push(bytes.subarray(keep, start));
        if (replacement) output.push(replacement);
        keep = end;
      }
    } else if (frameMarkers.has(marker)) {
      if (width !== undefined || size < 8) throw invalid();
      width = view.getUint16(offset + 5);
      height = view.getUint16(offset + 3);
    } else if (marker === 0xda) {
      if (!width || !height || size < 6) throw invalid();
      scanning = hadScan = true;
    } else if (!codingMarkers.has(marker)) {
      throw invalid();
    }
    offset = end;
  }
  throw invalid();
}
