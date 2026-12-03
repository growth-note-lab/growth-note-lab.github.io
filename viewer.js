import { getDocument, GlobalWorkerOptions } from './vendor/pdf.min.mjs';

GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;

export function openPreview(data) {
  return getDocument({ data, isEvalSupported: false, useWasm: false, useSystemFonts: false, disableFontFace: true });
}
