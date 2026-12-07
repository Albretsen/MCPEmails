// ---------------------------------------------------------------------------
// PDF text through pdf.js (unpdf's serverless build), which handles what the
// hand-written scanner it replaced (pdf-text.ts, removed) never could: hex strings, CID fonts and
// ToUnicode CMaps, object streams, cross-reference streams, Type3 fonts,
// encrypted-with-empty-password files. pdf.js runs with eval off and no font
// loading; it is given a copy of the bytes because it detaches its input.
//
// Work is bounded: pages are read one by one and reading stops at the
// character cap, the page cap or the deadline, whichever comes first.
//
// A PDF with no text layer (a scan) comes back as images the model can see:
// JPEG page images are passed through byte for byte (no decoding at all), and
// otherwise pdf.js decodes the largest image of each of the first pages and it
// is re-encoded as a downscaled PNG. There is no OCR and no page rendering:
// vector-only pages without text return a note instead.
// ---------------------------------------------------------------------------

import { type ExtractedImage, type ExtractOptions, type ExtractResult, LIMITS, type PdfLib, TextSink, tidyText } from "./types.ts";
import { downscale, encodePng, isGrey, toGrey } from "./png.ts";

export function isPdf(bytes: Uint8Array): boolean {
  // The header may follow a little junk; the spec allows 1024 bytes.
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  return head.includes("%PDF-");
}

/** Compatibility forms some CJK and Latin fonts map to: Kangxi radicals, compatibility ideographs, ligatures. */
function normalizeCompat(s: string): string {
  return s.replace(/[⼀-⿟豈-﫿ﬀ-ﭏ]/g, (c) => c.normalize("NFKC"));
}

export async function extractPdf(bytes: Uint8Array, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  if (!opts.loadPdf) {
    return { outcome: "failed", format: "pdf", text: "", truncated: false, warnings: ["The PDF reader is not available on this server."], images: [] };
  }
  const lib: PdfLib = await opts.loadPdf();
  let doc;
  try {
    doc = await lib.getDocumentProxy(bytes.slice(), {
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      verbosity: 0,
    });
  } catch (err) {
    const name = (err as { name?: string })?.name ?? "";
    if (name === "PasswordException") {
      return { outcome: "failed", format: "pdf", text: "", truncated: false, warnings: ["This PDF is password-protected, so its text cannot be read."], images: [] };
    }
    return { outcome: "failed", format: "pdf", text: "", truncated: false, warnings: [`The PDF could not be parsed: ${(err as Error)?.message ?? String(err)}`.slice(0, 300)], images: [] };
  }
  const warnings: string[] = [];
  const sink = new TextSink(maxChars);
  const total = doc.numPages;
  const limit = Math.min(total, LIMITS.maxPdfPages);
  let pagesRead = 0;
  let stoppedByTime = false;
  try {
    for (let n = 1; n <= limit; n++) {
      if (sink.full) break;
      if (opts.deadline && performance.now() > opts.deadline) {
        stoppedByTime = true;
        break;
      }
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let pageText = "";
      for (const item of content.items) {
        if (typeof item.str === "string") pageText += item.str;
        if (item.hasEOL) pageText += "\n";
      }
      page.cleanup?.();
      pagesRead++;
      pageText = normalizeCompat(pageText).trim();
      if (total > 1) sink.push(`--- Page ${n} ---\n`);
      sink.push(pageText ? pageText + "\n\n" : "\n");
    }
  } catch (err) {
    warnings.push(`Reading stopped at page ${pagesRead + 1}: ${(err as Error)?.message ?? String(err)}`.slice(0, 300));
  }
  if (sink.truncated) warnings.push("Text was truncated to the size limit.");
  if (stoppedByTime) warnings.push(`Read ${pagesRead} of ${total} pages within the time limit.`);
  else if (total > limit && !sink.full) warnings.push(`Only the first ${limit} of ${total} pages were read.`);

  let text = tidyText(sink.toString());
  const letters = text.replace(/--- Page \d+ ---|\s/g, "").length;
  const images: ExtractedImage[] = [];
  if (letters < 10 * Math.max(1, Math.min(pagesRead, 3))) {
    // No text layer worth the name: a scan, or a vector drawing.
    if (letters === 0) text = "";
    if (opts.allowImages !== false) {
      images.push(...jpegPageImages(bytes));
      if (images.length === 0 && lib.extractImages) {
        for (let n = 1; n <= Math.min(total, LIMITS.maxPdfImagePages); n++) {
          if (opts.deadline && performance.now() > opts.deadline) break;
          try {
            const found = await lib.extractImages(doc, n);
            const best = found.sort((a, b) => b.width * b.height - a.width * a.height)[0];
            if (!best || best.width < 200 || best.height < 200) continue;
            const ch = Math.round(best.data.length / (best.width * best.height));
            if (![1, 3, 4].includes(ch)) continue;
            const small = downscale(best.data, best.width, best.height, ch, LIMITS.maxImageSide);
            const grey = isGrey(small.data, ch) && ch !== 4;
            const png = await encodePng(grey ? toGrey(small.data, ch) : small.data, small.width, small.height, grey ? 1 : ch);
            images.push({ mimeType: "image/png", data: png, source: `pdf page ${n}`, width: small.width, height: small.height });
          } catch {
            // An image codec pdf.js cannot decode here; skip that page.
          }
        }
      }
    }
    const kept = capImages(images);
    images.length = 0;
    images.push(...kept);
    if (images.length > 0) {
      warnings.push(`This PDF has no text layer (probably a scan). ${images.length === 1 ? "Its page image is" : `${images.length} page images are`} attached for you to read; there is no OCR.`);
    } else {
      warnings.push("This PDF has no selectable text (probably a scan or a drawing), and no page image could be passed on. OCR is not available.");
    }
  }
  await doc.destroy?.().catch(() => {});
  return {
    outcome: text || images.length ? "ok" : "empty",
    format: "pdf",
    text,
    truncated: sink.truncated || stoppedByTime || total > limit,
    warnings,
    images,
    units: pagesRead,
  };
}

/** Keep images within the per-image and per-call byte caps. */
export function capImages(images: ExtractedImage[]): ExtractedImage[] {
  const out: ExtractedImage[] = [];
  let total = 0;
  for (const img of images) {
    if (img.data.length > LIMITS.maxImageBytes) continue;
    if (total + img.data.length > LIMITS.maxImageBytesTotal) break;
    out.push(img);
    total += img.data.length;
  }
  return out;
}

/**
 * Baseline JPEG image XObjects, found by a linear scan of the file and passed
 * through untouched. Only RGB or grey images of page size (300 px or more on
 * each side), at most maxPdfImagePages of them. Images inside compressed
 * object streams cannot be streams, so a raw scan sees every image.
 */
export function jpegPageImages(bytes: Uint8Array): ExtractedImage[] {
  const src = new TextDecoder("latin1").decode(bytes);
  const out: ExtractedImage[] = [];
  let from = 0;
  while (out.length < LIMITS.maxPdfImagePages) {
    const at = src.indexOf("/DCTDecode", from);
    if (at < 0) break;
    from = at + 10;
    const dictStart = src.lastIndexOf(" obj", at);
    const streamAt = src.indexOf("stream", at);
    if (dictStart < 0 || streamAt < 0 || streamAt - at > 4096 || at - dictStart > 4096) continue;
    const dict = src.slice(dictStart, streamAt);
    if (!/\/Subtype\s*\/Image/.test(dict) || /DeviceCMYK|\/Decode\s*\[/.test(dict)) continue;
    // A filter chain (e.g. [/FlateDecode /DCTDecode]) is not plain JPEG data.
    if (/\/Filter\s*\[[^\]]*\/\w+\s+\/\w+/.test(dict)) continue;
    const w = Number(dict.match(/\/Width\s+(\d+)/)?.[1] ?? 0);
    const h = Number(dict.match(/\/Height\s+(\d+)/)?.[1] ?? 0);
    if (w < 300 || h < 300) continue;
    let dataStart = streamAt + 6;
    if (src[dataStart] === "\r") dataStart++;
    if (src[dataStart] === "\n") dataStart++;
    const end = src.indexOf("endstream", dataStart);
    if (end < 0) continue;
    let dataEnd = end;
    while (dataEnd > dataStart && (src[dataEnd - 1] === "\n" || src[dataEnd - 1] === "\r")) dataEnd--;
    if (bytes[dataStart] !== 0xff || bytes[dataStart + 1] !== 0xd8) continue;
    out.push({ mimeType: "image/jpeg", data: bytes.slice(dataStart, dataEnd), source: `pdf image ${out.length + 1}`, width: w, height: h });
    from = end;
  }
  return out;
}
