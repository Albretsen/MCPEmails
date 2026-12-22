// ---------------------------------------------------------------------------
// email_extract's format dispatcher (MCPE-35). Bytes in, bounded text (and,
// for images and scans, images) out. The format is decided by the file's own
// magic bytes first and the attachment's name and MIME type second, because
// mail clients label attachments loosely (application/octet-stream for
// everything, .pdf files sent as text/plain).
//
// Pure and local: no network, no storage, nothing executed. The PDF reader
// (pdf.js) is injected through `loadPdf` so this module graph stays light for
// callers that cannot afford it; see attachment-extract/index.ts.
// ---------------------------------------------------------------------------

import { decodeEncodedWords, getHeader, parseEmail } from "../mime.ts";
import { stripHtmlToText } from "../text-extract.ts";
import { Cfb, CfbError, cfbKind, docText, isCfb, parseMsg } from "./cfb.ts";
import { icsToText, vcfToText } from "./calendar.ts";
import { extractDocx, extractPptx, extractXlsx, ooxmlKind } from "./ooxml.ts";
import { extractEpub, extractOdf, odfKind } from "./odf.ts";
import { extractPdf, isPdf } from "./pdf.ts";
import { isRtf, rtfToText } from "./rtf.ts";
import {
  emptyResult,
  type ExtractInput,
  type ExtractOptions,
  type ExtractResult,
  LIMITS,
  TextSink,
  tidyText,
} from "./types.ts";
import { decompress, InflateLimitError, isZip, ZipArchive, ZipError } from "./zip.ts";

export type { ExtractInput, ExtractOptions, ExtractResult } from "./types.ts";
export { LIMITS } from "./types.ts";

function ext(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]{1,8})$/);
  return m ? m[1] : "";
}

const IMAGE_MAGIC: Array<[string, number[]]> = [
  ["image/png", [0x89, 0x50, 0x4e, 0x47]],
  ["image/jpeg", [0xff, 0xd8, 0xff]],
  ["image/gif", [0x47, 0x49, 0x46, 0x38]],
];

function startsWith(bytes: Uint8Array, sig: number[], at = 0): boolean {
  for (let i = 0; i < sig.length; i++) if (bytes[at + i] !== sig[i]) return false;
  return true;
}

function imageType(bytes: Uint8Array): string | null {
  for (const [mime, sig] of IMAGE_MAGIC) if (startsWith(bytes, sig)) return mime;
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/**
 * Pixel size of a PNG, GIF, JPEG or WebP from its header, or null when the
 * header cannot be read. Used to refuse images a host would reject: the
 * Claude API errors on an image over 8000 px on a side.
 */
export function imageDimensions(bytes: Uint8Array, mime: string): { width: number; height: number } | null {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (mime === "image/png" && bytes.length >= 24) return { width: dv.getUint32(16), height: dv.getUint32(20) };
    if (mime === "image/gif" && bytes.length >= 10) return { width: dv.getUint16(6, true), height: dv.getUint16(8, true) };
    if (mime === "image/webp" && bytes.length >= 30) {
      const chunk = new TextDecoder("latin1").decode(bytes.subarray(12, 16));
      if (chunk === "VP8X") return { width: 1 + (dv.getUint32(24, true) & 0xffffff), height: 1 + (dv.getUint32(27, true) & 0xffffff) };
      if (chunk === "VP8L") {
        const b = dv.getUint32(21, true);
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
      }
      if (chunk === "VP8 ") return { width: dv.getUint16(26, true) & 0x3fff, height: dv.getUint16(28, true) & 0x3fff };
      return null;
    }
    if (mime === "image/jpeg") {
      let off = 2;
      while (off + 9 < bytes.length) {
        if (bytes[off] !== 0xff) return null;
        const marker = bytes[off + 1];
        if (marker === 0xff) {
          off++;
          continue;
        }
        const len = dv.getUint16(off + 2);
        // SOF0..SOF15, except DHT (C4), JPG (C8) and DAC (CC).
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { width: dv.getUint16(off + 7), height: dv.getUint16(off + 5) };
        }
        off += 2 + len;
      }
    }
  } catch { /* short or odd header */ }
  return null;
}

/** Longest image side the hosts accept (the Claude API refuses more than 8000 px). */
export const MAX_IMAGE_SIDE_SHOWN = 8000;

/** Image formats a model cannot be shown directly. */
function otherImageType(bytes: Uint8Array, e: string, mime: string): string | null {
  if (startsWith(bytes, [0x42, 0x4d]) && (e === "bmp" || mime === "image/bmp")) return "bmp";
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a])) return "tiff";
  if (startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4) && /^hei[cf]|^mif1|^avif/.test(new TextDecoder("latin1").decode(bytes.subarray(8, 12)))) return "heic";
  if (mime.startsWith("image/") && mime !== "image/svg+xml") return mime.slice(6);
  return null;
}

const TEXT_EXTENSIONS = new Set([
  "txt", "text", "md", "markdown", "rst", "csv", "tsv", "json", "jsonl", "ndjson", "geojson", "xml", "yaml", "yml",
  "toml", "ini", "cfg", "conf", "log", "sql", "svg", "tex", "srt", "vtt", "sub", "properties", "env",
  "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "rb", "go", "rs", "java", "kt", "swift", "c", "h", "cpp", "hpp",
  "cs", "php", "sh", "bash", "zsh", "ps1", "bat", "pl", "r", "scala", "lua", "dart", "css", "scss", "less",
  "gpx", "kml", "xsd", "xsl", "plist", "diff", "patch", "nfo", "gitignore", "dockerfile", "makefile",
]);

const HTML_EXTENSIONS = new Set(["html", "htm", "xhtml", "mht", "mhtml"]);

/**
 * Named or typed as text. Such a file is read as text even when a byte check
 * says otherwise (a log with colour codes, a stray NUL), as email_extract
 * always did before MCPE-35.
 */
function declaredText(e: string, mime: string): boolean {
  return TEXT_EXTENSIONS.has(e) || HTML_EXTENSIONS.has(e) || e === "ics" || e === "vcf" ||
    mime.startsWith("text/") || mime === "application/json";
}

/** Terminal colour codes and NULs: noise to a reader, kept out of the text. */
function cleanText(s: string): string {
  return s.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "").replace(/\u0000/g, "");
}

/**
 * Whether a file is cheap enough to read inside mcp-server, so it never waits
 * on the attachment-extract function: text of any kind and images, which are
 * a decode or a pass-through. Everything that parses a structure (PDF, Office,
 * archives, mail that can hold a PDF) goes to attachment-extract.
 */
export function runsInProcess(input: ExtractInput): boolean {
  const { bytes } = input;
  if (bytes.length === 0) return true;
  if (isPdf(bytes) || isZip(bytes) || isCfb(bytes) || isRtf(bytes) || startsWith(bytes, [0x1f, 0x8b])) return false;
  if (bytes.length > 512 && new TextDecoder("latin1").decode(bytes.subarray(257, 262)) === "ustar") return false;
  if (imageType(bytes)) return true;
  const mime = input.mimeType.toLowerCase().split(";")[0].trim();
  const e = ext(input.filename);
  if (e === "eml" || mime === "message/rfc822" || mime === "message/global") return false;
  return looksLikeText(bytes) || declaredText(e, mime);
}

const KNOWN_UNSUPPORTED: Array<[RegExp, string, string]> = [
  [/^(mp3|wav|m4a|aac|ogg|oga|flac|opus|wma|amr)$/, "audio", "Audio files cannot be read as text."],
  [/^(mp4|mov|avi|mkv|webm|wmv|m4v|3gp)$/, "video", "Video files cannot be read as text."],
  [/^(exe|dll|msi|dmg|pkg|apk|ipa|app|bin|so|dylib|jar|class)$/, "executable", "Programs and binaries are never opened."],
  [/^(rar|7z|xz|bz2|zst|lz|cab|iso)$/, "archive", "Only .zip, .gz and .tar archives can be opened."],
  [/^(psd|ai|indd|sketch|fig|xd|dwg|dxf|eps)$/, "design", "Design and CAD files cannot be read as text."],
  [/^(pages|numbers|key)$/, "iwork", "Apple Pages, Numbers and Keynote files cannot be read; export them to PDF or Office format."],
  [/^(p7m|p7s|pfx|p12|gpg|pgp|asc|sig)$/, "signed_or_encrypted", "Signed or encrypted containers are not opened."],
];

/** Decode text with BOM detection, the declared charset, then UTF-8, then Windows-1252. */
export function decodeText(bytes: Uint8Array, mimeType = ""): string {
  if (startsWith(bytes, [0xef, 0xbb, 0xbf])) return new TextDecoder("utf-8").decode(bytes.subarray(3));
  if (startsWith(bytes, [0xff, 0xfe])) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (startsWith(bytes, [0xfe, 0xff])) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  const charset = mimeType.match(/charset="?([\w.:-]+)"?/i)?.[1];
  if (charset && !/^utf-?8$/i.test(charset)) {
    try {
      return new TextDecoder(charset).decode(bytes);
    } catch { /* unknown label: fall through */ }
  }
  // UTF-16 without a BOM: every other byte NUL.
  if (bytes.length >= 4 && bytes[1] === 0 && bytes[3] === 0 && bytes[0] !== 0) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Heuristic: mostly printable, no NUL bytes in the first 8 KB. */
export function looksLikeText(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 8192);
  if (n === 0) return true;
  if (startsWith(bytes, [0xff, 0xfe]) || startsWith(bytes, [0xfe, 0xff])) return true;
  let control = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i];
    if (b === 0) return false;
    if (b < 0x09 || (b > 0x0d && b < 0x20) || b === 0x7f) control++;
  }
  return control / n < 0.02;
}

function textResult(format: string, text: string, maxChars: number, warnings: string[] = []): ExtractResult {
  const truncated = text.length > maxChars;
  const out = truncated ? text.slice(0, maxChars) : text;
  return {
    outcome: out.trim() ? "ok" : "empty",
    format,
    text: out,
    truncated,
    warnings: truncated ? [...warnings, "Text was truncated to the size limit."] : warnings,
    images: [],
  };
}

function humanSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Extract text (or images) from one attachment. Never throws: a parser error
 * becomes outcome "failed" with the reason in `warnings`.
 */
export async function extractAttachment(input: ExtractInput, options: ExtractOptions = {}): Promise<ExtractResult> {
  const opts: ExtractOptions = {
    ...options,
    depth: options.depth ?? 0,
    budget: options.budget ?? { remaining: LIMITS.maxInflatedTotal },
    deadline: options.deadline ?? performance.now() + LIMITS.timeBudgetMs,
  };
  const maxChars = opts.maxChars ?? LIMITS.maxChars;
  const { bytes } = input;
  if (bytes.length > LIMITS.maxInputBytes) {
    return emptyResult(ext(input.filename) || "unknown", "too_large", `Extraction is limited to ${LIMITS.maxInputBytes} bytes per attachment; this one is ${bytes.length} bytes.`);
  }
  try {
    return await dispatch(input, opts, maxChars);
  } catch (err) {
    if (err instanceof InflateLimitError) {
      return emptyResult(ext(input.filename) || "archive", "too_large", `The file expands past the safety limit: ${err.message}`);
    }
    const format = ext(input.filename) || "unknown";
    const reason = err instanceof ZipError || err instanceof CfbError ? err.message : `${(err as Error)?.name ?? "Error"}: ${(err as Error)?.message ?? String(err)}`;
    return emptyResult(format, "failed", `The file could not be read (${reason.slice(0, 200)}). It may be damaged or in an unusual variant of the format.`);
  }
}

async function dispatch(input: ExtractInput, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const { bytes, filename } = input;
  const mime = input.mimeType.toLowerCase().split(";")[0].trim();
  const e = ext(filename);

  if (bytes.length === 0) return emptyResult(e || "unknown", "empty", "The attachment is empty (0 bytes).");

  // ── By content ──
  if (isPdf(bytes)) return await extractPdf(bytes, opts, maxChars);
  if (isZip(bytes)) return await extractZipFamily(input, opts, maxChars);
  if (isCfb(bytes)) return await extractCfb(input, opts, maxChars);
  if (isRtf(bytes)) {
    const r = rtfToText(bytes, maxChars);
    return { ...textResult("rtf", r.text, maxChars), truncated: r.truncated };
  }
  if (startsWith(bytes, [0x1f, 0x8b])) return await extractGzip(input, opts, maxChars);
  if (bytes.length > 512 && new TextDecoder("latin1").decode(bytes.subarray(257, 262)) === "ustar") {
    return extractTar(input, opts, maxChars);
  }
  const img = imageType(bytes);
  if (img) return imageResult(bytes, img, opts);
  const otherImg = otherImageType(bytes, e, mime);
  if (otherImg) {
    return emptyResult(otherImg, "unsupported", `${otherImg.toUpperCase()} images cannot be shown here; PNG, JPEG, GIF and WebP can.`);
  }

  // ── By name and type ──
  if (e === "eml" || mime === "message/rfc822" || mime === "message/global") return await extractEml(input, opts, maxChars);
  const textual = looksLikeText(bytes) || declaredText(e, mime);
  if (textual) {
    const text = cleanText(decodeText(bytes, input.mimeType));
    const head = text.slice(0, 200).trimStart().toUpperCase();
    if (e === "ics" || e === "ical" || mime === "text/calendar" || head.startsWith("BEGIN:VCALENDAR")) {
      const r = icsToText(text, maxChars);
      // Nothing recognised (a free/busy file, an odd variant): the raw file, as before.
      if (r.text) return { ...textResult("ics", r.text, maxChars), truncated: r.truncated, units: r.units };
      return textResult("ics", text, maxChars);
    }
    if (e === "vcf" || e === "vcard" || mime === "text/vcard" || mime === "text/x-vcard" || head.startsWith("BEGIN:VCARD")) {
      const r = vcfToText(text, maxChars);
      if (r.text.replace(/## Contact \d+/g, "").trim()) return { ...textResult("vcf", r.text, maxChars), truncated: r.truncated, units: r.units };
      return textResult("vcf", text, maxChars);
    }
    if (HTML_EXTENSIONS.has(e) || mime === "text/html" || mime === "application/xhtml+xml" || /^<!doctype html|^<html[\s>]/i.test(text.slice(0, 300).trimStart())) {
      return textResult("html", stripHtmlToText(text), maxChars);
    }
    const format = e === "csv" || mime === "text/csv" ? "csv"
      : e === "tsv" || mime === "text/tab-separated-values" ? "tsv"
      : e === "json" || mime === "application/json" ? "json"
      : e === "xml" || mime.endsWith("/xml") || mime.endsWith("+xml") ? "xml"
      : e === "md" || e === "markdown" || mime === "text/markdown" ? "markdown"
      : TEXT_EXTENSIONS.has(e) ? e
      : "text";
    return textResult(format, text, maxChars);
  }

  for (const [re, format, note] of KNOWN_UNSUPPORTED) {
    if (re.test(e)) return emptyResult(format, "unsupported", note);
  }
  if (mime.startsWith("audio/")) return emptyResult("audio", "unsupported", "Audio files cannot be read as text.");
  if (mime.startsWith("video/")) return emptyResult("video", "unsupported", "Video files cannot be read as text.");
  return emptyResult(e || mime || "unknown", "unsupported", "This file type is not one email_extract can read. It is not text and not a known document, spreadsheet, presentation, archive, mail or image format.");
}

function imageResult(bytes: Uint8Array, mimeType: string, opts: ExtractOptions): ExtractResult {
  const format = mimeType.slice(6);
  if (opts.allowImages === false) return emptyResult(format, "empty", "Image (not shown inside an archive or message).");
  if (bytes.length > LIMITS.maxImageBytes) {
    return emptyResult(format, "too_large", `The image is ${humanSize(bytes.length)}; images up to ${humanSize(LIMITS.maxImageBytes)} can be shown. Download it with email_attachment instead.`);
  }
  const dims = imageDimensions(bytes, mimeType);
  if (dims && Math.max(dims.width, dims.height) > MAX_IMAGE_SIDE_SHOWN) {
    return emptyResult(format, "too_large", `The image is ${dims.width} x ${dims.height} px; images up to ${MAX_IMAGE_SIDE_SHOWN} px on a side can be shown.`);
  }
  return {
    outcome: "ok",
    format,
    text: "",
    truncated: false,
    warnings: ["The image is attached as image content for you to view. Text in it is not extracted (no OCR)."],
    images: [{ mimeType, data: bytes, source: "attachment", ...(dims ? { width: dims.width, height: dims.height } : {}) }],
  };
}

// ── Containers ────────────────────────────────────────────────────────────

const OOXML_EXT = /^(docx|docm|dotx|dotm|xlsx|xlsm|xltx|xltm|pptx|pptm|ppsx|ppsm|potx|potm)$/;

async function extractZipFamily(input: ExtractInput, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const zip = new ZipArchive(input.bytes);
  const kind = ooxmlKind(zip);
  if (kind === "docx") return await extractDocx(zip, opts, maxChars);
  if (kind === "xlsx") return await extractXlsx(zip, opts, maxChars);
  if (kind === "pptx") return await extractPptx(zip, opts, maxChars);
  const odf = await odfKind(zip);
  if (odf === "epub") return await extractEpub(zip, opts, maxChars);
  if (odf) return await extractOdf(zip, odf, opts, maxChars);
  if (OOXML_EXT.test(ext(input.filename)) || zip.has("[Content_Types].xml")) {
    return emptyResult(ext(input.filename) || "ooxml", "unsupported", "This Office file uses a part layout that is not supported (for example Visio or an XPS document).");
  }
  return await extractZip(zip, opts, maxChars);
}

function skipEntry(name: string): boolean {
  return name.startsWith("__MACOSX/") || name.endsWith("/.DS_Store") || name === ".DS_Store" || name.endsWith("Thumbs.db");
}

async function extractZip(zip: ZipArchive, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const sink = new TextSink(maxChars);
  const warnings: string[] = [];
  const files = zip.entries.filter((en) => !en.isDirectory && !skipEntry(en.name));
  sink.push(`ZIP archive with ${files.length} file${files.length === 1 ? "" : "s"}:\n`);
  for (const en of files.slice(0, LIMITS.maxListedEntries)) {
    sink.push(`- ${en.name} (${humanSize(en.size)}${en.encrypted ? ", encrypted" : ""})\n`);
  }
  if (files.length > LIMITS.maxListedEntries) sink.push(`- ... and ${files.length - LIMITS.maxListedEntries} more\n`);
  sink.push("\n");
  const depth = opts.depth ?? 0;
  if (depth >= LIMITS.maxDepth) {
    warnings.push("Nested too deep: this archive's files are listed but not opened.");
    return containerResult("zip", sink, warnings, files.length);
  }
  let opened = 0;
  for (const en of files) {
    if (sink.full) break;
    if (opened >= LIMITS.maxInnerFiles) {
      warnings.push(`Only the first ${LIMITS.maxInnerFiles} files were opened.`);
      break;
    }
    if (opts.deadline && performance.now() > opts.deadline) {
      warnings.push("Stopped opening files at the time limit.");
      break;
    }
    if (en.encrypted) continue;
    opened++;
    let data: Uint8Array;
    try {
      data = await zip.read(en, opts.budget);
    } catch (err) {
      sink.push(`### ${en.name}\n[not opened: ${(err as Error).message}]\n\n`);
      continue;
    }
    await appendInner(sink, en.name, data, "", opts);
  }
  return containerResult("zip", sink, warnings, files.length);
}

/** Extract one file inside a container and append it under a heading. */
async function appendInner(sink: TextSink, name: string, data: Uint8Array, mimeType: string, opts: ExtractOptions): Promise<void> {
  const room = sink.cap - sink.size;
  if (room < 200) {
    sink.push("x".repeat(room + 1)); // marks truncation
    return;
  }
  const inner = await extractAttachment(
    { bytes: data, filename: name.split("/").pop() ?? name, mimeType },
    { ...opts, depth: (opts.depth ?? 0) + 1, maxChars: room - 100, allowImages: false },
  );
  const head = `### ${name} [${inner.format}]\n`;
  if (inner.outcome === "ok" && inner.text) {
    sink.push(head + inner.text + "\n\n");
  } else {
    sink.push(head + `[${inner.outcome}${inner.warnings[0] ? `: ${inner.warnings[0]}` : ""}]\n\n`);
  }
}

function containerResult(format: string, sink: TextSink, warnings: string[], units: number): ExtractResult {
  let text = tidyText(sink.toString());
  if (sink.truncated) {
    text = text.replace(/(?<!x)x+$/, "").trimEnd();
    warnings.push("Text was truncated to the size limit.");
  }
  return { outcome: text ? "ok" : "empty", format, text, truncated: sink.truncated, warnings, images: [], units };
}

async function extractGzip(input: ExtractInput, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const cap = Math.min(LIMITS.maxInflatedEntry, opts.budget?.remaining ?? LIMITS.maxInflatedEntry);
  const data = await decompress(input.bytes, "gzip", cap);
  if (opts.budget) opts.budget.remaining -= data.length;
  const innerName = input.filename.replace(/\.(gz|tgz)$/i, (_m, x: string) => (x.toLowerCase() === "tgz" ? ".tar" : "")) || "file";
  if ((opts.depth ?? 0) >= LIMITS.maxDepth) return emptyResult("gzip", "unsupported", "Nested too deep to open.");
  const inner = await extractAttachment({ bytes: data, filename: innerName, mimeType: "" }, { ...opts, depth: (opts.depth ?? 0) + 1, maxChars });
  return { ...inner, format: inner.format === "tar" ? "tar.gz" : `gzip/${inner.format}` };
}

function extractTar(input: ExtractInput, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const b = input.bytes;
  const latin1 = new TextDecoder("latin1");
  const files: Array<{ name: string; start: number; size: number }> = [];
  let off = 0;
  while (off + 512 <= b.length && files.length < 10_000) {
    if (b[off] === 0) break;
    const name = latin1.decode(b.subarray(off, off + 100)).replace(/\0.*$/s, "");
    const prefix = latin1.decode(b.subarray(off + 345, off + 500)).replace(/\0.*$/s, "");
    const size = parseInt(latin1.decode(b.subarray(off + 124, off + 136)).replace(/\0.*$/s, "").trim() || "0", 8) || 0;
    const type = String.fromCharCode(b[off + 156]);
    if (type === "0" || type === "\0") files.push({ name: prefix ? `${prefix}/${name}` : name, start: off + 512, size });
    off += 512 + Math.ceil(size / 512) * 512;
  }
  return (async () => {
    const sink = new TextSink(maxChars);
    const warnings: string[] = [];
    const shown = files.filter((f) => !skipEntry(f.name) && !f.name.split("/").pop()!.startsWith("._"));
    sink.push(`TAR archive with ${shown.length} file${shown.length === 1 ? "" : "s"}:\n`);
    for (const f of shown.slice(0, LIMITS.maxListedEntries)) sink.push(`- ${f.name} (${humanSize(f.size)})\n`);
    sink.push("\n");
    let opened = 0;
    if ((opts.depth ?? 0) < LIMITS.maxDepth) {
      for (const f of shown) {
        if (sink.full || opened >= LIMITS.maxInnerFiles) break;
        opened++;
        await appendInner(sink, f.name, b.subarray(f.start, Math.min(b.length, f.start + f.size)), "", opts);
      }
    }
    if (shown.length > opened && !sink.full && (opts.depth ?? 0) < LIMITS.maxDepth) warnings.push(`Only the first ${LIMITS.maxInnerFiles} files were opened.`);
    return containerResult("tar", sink, warnings, shown.length);
  })();
}

// ── Mail ──────────────────────────────────────────────────────────────────

async function extractEml(input: ExtractInput, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const raw = new TextDecoder("latin1").decode(input.bytes);
  const parsed = parseEmail(raw);
  const sink = new TextSink(maxChars);
  for (const h of ["From", "To", "Cc", "Date", "Subject"]) {
    const v = getHeader(parsed.headers, h);
    if (v) sink.push(`${h}: ${decodeEncodedWords(v).replace(/\s+/g, " ").trim()}\n`);
  }
  sink.push("\n");
  const body = parsed.text?.trim() ? parsed.text : parsed.html ? stripHtmlToText(parsed.html) : "";
  sink.push(body.trim() + "\n\n");
  return await mailAttachments(
    "eml",
    sink,
    parsed.attachments.map((a) => ({ filename: a.filename, mimeType: a.mimeType, data: a.content, embeddedMessage: false })),
    opts,
  );
}

async function mailAttachments(
  format: string,
  sink: TextSink,
  attachments: Array<{ filename: string; mimeType: string; data: Uint8Array | null; embeddedMessage: boolean }>,
  opts: ExtractOptions,
): Promise<ExtractResult> {
  const warnings: string[] = [];
  if (attachments.length) {
    sink.push(`Attachments (${attachments.length}):\n`);
    for (const a of attachments) {
      sink.push(`- ${a.filename} (${a.embeddedMessage ? "attached message" : `${a.mimeType}, ${humanSize(a.data?.length ?? 0)}`})\n`);
    }
    sink.push("\n");
    if ((opts.depth ?? 0) >= LIMITS.maxDepth) {
      warnings.push("Nested too deep: attachments are listed but not opened.");
    } else {
      let opened = 0;
      for (const a of attachments) {
        if (sink.full || !a.data) continue;
        if (opened >= LIMITS.maxInnerFiles) break;
        opened++;
        await appendInner(sink, a.filename, a.data, a.mimeType, opts);
      }
    }
  }
  return containerResult(format, sink, warnings, attachments.length);
}

async function extractCfb(input: ExtractInput, opts: ExtractOptions, maxChars: number): Promise<ExtractResult> {
  const cfb = new Cfb(input.bytes);
  const kind = cfbKind(cfb);
  if (kind === "msg") {
    const msg = parseMsg(cfb);
    const sink = new TextSink(maxChars);
    for (const [k, v] of msg.headers) sink.push(`${k}: ${v}\n`);
    sink.push("\n");
    const body = msg.body.trim() ? msg.body : msg.htmlBody ? stripHtmlToText(msg.htmlBody) : "";
    sink.push(body.trim() + "\n\n");
    return await mailAttachments("msg", sink, msg.attachments, opts);
  }
  if (kind === "doc") {
    const r = docText(cfb);
    if (r.encrypted) return emptyResult("doc", "failed", "This Word document is password-protected, so its text cannot be read.");
    return textResult("doc", tidyText(r.text), maxChars);
  }
  if (kind === "encrypted-office") return emptyResult(ext(input.filename) || "office", "failed", "This Office file is password-protected, so its text cannot be read.");
  if (kind === "xls") return emptyResult("xls", "unsupported", "Excel 97-2003 (.xls) workbooks cannot be read; .xlsx, .ods and .csv can.");
  if (kind === "ppt") return emptyResult("ppt", "unsupported", "PowerPoint 97-2003 (.ppt) files cannot be read; .pptx and .odp can.");
  return emptyResult(ext(input.filename) || "ole", "unsupported", "This is an OLE compound file of a kind that cannot be read.");
}
