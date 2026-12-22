// ---------------------------------------------------------------------------
// Shared types and limits for attachment extraction (email_extract, MCPE-35).
//
// Every extractor here is local and read-only: no network, no macros, no
// scripts, no OCR. Each one is bounded in output (characters), in work
// (bytes inflated, entries visited, pages read) and in nesting depth, so a
// hostile file (zip bomb, a sheet with a million rows, a PDF with ten thousand
// pages) costs a bounded amount of CPU and memory and comes back truncated
// with a note rather than killing the worker.
// ---------------------------------------------------------------------------

import { EXTRACT_MAX_BYTES } from "../file-limits.ts";

/**
 * What happened, as one countable word. Logged per call in
 * activity_log.error_details (phase "extract"), see outcomeAuditDetails.
 *
 *   ok           text (or an image) came back
 *   empty        the format is supported but held no text (a scanned PDF with
 *                no image we can pass on, an empty sheet)
 *   unsupported  a format we do not read (the result says which, and why)
 *   too_large    over the input cap, or a container whose content is over
 *                the inflation cap
 *   failed       a supported format that would not parse (corrupt, encrypted)
 */
export type ExtractOutcome = "ok" | "empty" | "unsupported" | "too_large" | "failed";

export interface ExtractedImage {
  /** image/png, image/jpeg, image/gif or image/webp: what a model can see. */
  mimeType: string;
  data: Uint8Array;
  /** Where it came from, e.g. "attachment" or "pdf page 1". */
  source: string;
  width?: number;
  height?: number;
}

export interface ExtractResult {
  outcome: ExtractOutcome;
  /** Short format name: pdf, docx, xlsx, pptx, odt, ods, odp, rtf, epub, eml, msg, doc, ics, vcf, zip, gzip, tar, html, text, csv, json, xml, image, ... */
  format: string;
  text: string;
  truncated: boolean;
  warnings: string[];
  images: ExtractedImage[];
  /** Pages (PDF), slides (pptx/odp) or sheets (xlsx/ods) read, when it applies. */
  units?: number;
}

export interface ExtractInput {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
}

/** Loads pdf.js (unpdf). Injected, so only callers that can afford it pull it in. */
export type PdfLoader = () => Promise<PdfLib>;

/** The slice of unpdf this module uses. */
export interface PdfLib {
  getDocumentProxy(data: Uint8Array, options?: Record<string, unknown>): Promise<PdfDocument>;
  extractImages?(pdf: PdfDocument, pageNumber: number): Promise<Array<{ data: Uint8ClampedArray; width: number; height: number; channels: number }>>;
}

export interface PdfDocument {
  numPages: number;
  getPage(n: number): Promise<{
    getTextContent(): Promise<{ items: Array<{ str?: string; hasEOL?: boolean }> }>;
    cleanup?(): void;
  }>;
  destroy?(): Promise<void>;
}

export interface ExtractOptions {
  loadPdf?: PdfLoader;
  /** Character budget for the whole result. */
  maxChars?: number;
  /** Nesting depth (zip in zip, eml in eml). 0 at the top. */
  depth?: number;
  /** Shared inflation budget across nested containers. */
  budget?: InflateBudget;
  /** Wall-clock deadline (performance.now() ms) after which long loops stop. */
  deadline?: number;
  /** Whether images may be returned (false inside containers). */
  allowImages?: boolean;
}

export interface InflateBudget {
  remaining: number;
}

export const LIMITS = {
  /** The extraction ceiling (file-limits.ts): larger attachments return too_large. */
  maxInputBytes: EXTRACT_MAX_BYTES,
  /** Characters of text returned per call. */
  maxChars: 120_000,
  /** Total bytes any container may inflate in one call, across every level. */
  maxInflatedTotal: 48 * 1024 * 1024,
  /** Bytes one zip entry may inflate to. */
  maxInflatedEntry: 24 * 1024 * 1024,
  /** Compression ratio past which an entry is treated as a bomb and skipped. */
  maxRatio: 200,
  /** Entries listed for a zip/tar. */
  maxListedEntries: 300,
  /** Inner files of a zip/eml/msg whose text is extracted. */
  maxInnerFiles: 25,
  /** zip in zip in zip: deeper levels are listed, not opened. */
  maxDepth: 3,
  /** Rows per sheet, and cells per row, printed. */
  maxSheetRows: 5_000,
  maxSheetCols: 200,
  /** PDF pages read for text. */
  maxPdfPages: 500,
  /** PDF pages whose images are returned when the PDF has no text. */
  maxPdfImagePages: 3,
  /** One image returned inline, raw bytes. */
  maxImageBytes: 3_500_000,
  /** All images returned in one call, raw bytes. */
  maxImageBytesTotal: 6_000_000,
  /** Longest side of an image we encode ourselves (PDF scans). */
  maxImageSide: 1_800,
  /** Wall-clock budget for one extraction. */
  timeBudgetMs: 8_000,
} as const;

export function emptyResult(format: string, outcome: ExtractOutcome, warning?: string): ExtractResult {
  return { outcome, format, text: "", truncated: false, warnings: warning ? [warning] : [], images: [] };
}

/** Bounded text accumulator: stops taking input once the cap is reached. */
export class TextSink {
  private parts: string[] = [];
  private length = 0;
  truncated = false;
  constructor(readonly cap: number) {}
  get full(): boolean {
    return this.length >= this.cap;
  }
  get size(): number {
    return this.length;
  }
  push(s: string): boolean {
    if (!s) return !this.full;
    if (this.length >= this.cap) {
      this.truncated = true;
      return false;
    }
    const room = this.cap - this.length;
    if (s.length > room) {
      this.parts.push(s.slice(0, room));
      this.length = this.cap;
      this.truncated = true;
      return false;
    }
    this.parts.push(s);
    this.length += s.length;
    return true;
  }
  toString(): string {
    return this.parts.join("");
  }
}

/**
 * Collapse runs of blank lines and trailing spaces; keep the text readable.
 *
 * The lookbehinds let a blank run match only from its first character. Without
 * them a long run that is NOT followed by a newline is rescanned from every
 * position in it, which is quadratic in text a sender controls.
 */
export function tidyText(s: string): string {
  return s
    .replace(/(?:(?<![ \t])|(?<=\| ))[ \t]+\| /g, " | ")
    .replace(/ \|[ \t]*\n/g, "\n")
    .replace(/(?<![ \t])[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
