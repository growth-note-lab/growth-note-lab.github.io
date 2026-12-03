import { AnnotationMode, getDocument, GlobalWorkerOptions } from './vendor/pdf.min.mjs';

GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;

// The only caller supplies bytes from makePdf. No URL, viewer scripting manager,
// sandbox bundle, interactive annotation layer or document actions are used.
export function openPreview(data) {
  if (!(data instanceof Uint8Array)) throw new TypeError('PDFのバイト列が必要です。');
  return getDocument({
    data,
    isEvalSupported: false,
    useWasm: false,
    useSystemFonts: false,
    useWorkerFetch: false,
    disableFontFace: true,
    enableXfa: false,
  });
}

export function renderPreviewPage(page, canvas, viewport) {
  return page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE });
}
