// One document per worker. No shared adaptive state, external downloads, model
// cache or temporary files. FS below is Emscripten's in-memory file system.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';
import { gunzipSync } from 'node:zlib';

const load = createRequire(import.meta.url);
globalThis.fetch = undefined;
const { bytes, pdf, codes } = workerData;

// Decode only after the image header passes Leptonica's own size check.
function readImage(core, api) {
  const ptr = core._malloc(bytes.length + 24);
  if (!ptr) return '';
  try {
    core.HEAPU8.set(bytes, ptr + 24);
    // pixReadHeaderMem returns format, width, height, bit depth, samples and colormap.
    const invalid = core._pixReadHeaderMem(ptr + 24, bytes.length, ptr, ptr + 4, ptr + 8, ptr + 12, ptr + 16, ptr + 20);
    const width = core.HEAP32[ptr / 4 + 1];
    const height = core.HEAP32[ptr / 4 + 2];
    if (invalid || width < 80 || height < 80 || width > 8192 || height > 8192 || width * height > 13_000_000) return '';
  } finally {
    core._free(ptr);
  }
  core.FS.writeFile('/input', bytes);
  if (api.SetImageFile(1, 0) !== 0) return '';
  return api.GetUTF8Text();
}

async function readScan(core, api) {
  const { PDFiumLibrary } = load('@hyzyla/pdfium');
  const library = await PDFiumLibrary.init({ wasmBinary: readFileSync(load.resolve('@hyzyla/pdfium/pdfium.wasm')) });
  const document = await library.loadDocument(bytes);
  const results = [];
  try {
    // The first two pages normally contain the header and total. Output is a
    // review suggestion, never evidence for automatic forwarding.
    for (let i = 0; i < Math.min(document.getPageCount(), 2); i++) {
      const page = document.getPage(i);
      try {
        const { originalWidth: w, originalHeight: h } = page.getOriginalSize();
        if (![w, h].every(n => Number.isFinite(n) && n >= 32 && n <= 16384)) return '';
        const scale = Math.min(3, 2200 / Math.max(w, h));
        const { data, width, height } = await page.render({
          scale, colorSpace: 'Gray', render: 'bitmap', renderFormFields: false,
        });
        if (data.length !== width * height) return '';
        const ptr = core._malloc(data.length);
        if (!ptr) return '';
        try {
          core.HEAPU8.set(data, ptr);
          api.SetImage(ptr, width, height, 1, width);
          results.push(api.GetUTF8Text());
          api.Clear();
        } finally {
          core._free(ptr);
        }
      } finally {
        page.close();
      }
    }
  } finally {
    document.destroy();
    library.destroy();
  }
  return results.join('\n');
}

async function recognize() {
  const core = await load('tesseract.js-core/tesseract-core-simd-lstm.wasm.js')({
    print() {}, printErr() {},
  });
  for (const code of codes) {
    const model = readFileSync(load.resolve(`@tesseract.js-data/${code}/4.0.0_best_int/${code}.traineddata.gz`));
    core.FS.writeFile('/' + code + '.traineddata', gunzipSync(model));
  }
  const api = new core.TessBaseAPI();
  if (api.Init('/', codes.join('+'), core.OEM_LSTM_ONLY) !== 0) return '';
  try {
    return pdf ? await readScan(core, api) : readImage(core, api);
  } finally {
    api.End();
    core.destroy(api);
  }
}

try {
  parentPort.postMessage((await recognize()).slice(0, 60000));
} catch {
  // Never expose a parser exception, filename, or document text in a log.
  parentPort.postMessage('');
}
