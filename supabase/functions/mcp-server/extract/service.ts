// ---------------------------------------------------------------------------
// How mcp-server gets an attachment's text (MCPE-35).
//
// The extraction itself runs in its own edge function, `attachment-extract`,
// not in mcp-server. Edge workers have a CPU budget of about 2 s that is
// shared by every request a worker is serving, and a PDF parse is the single
// heaviest thing this product does: on 2026-12-03 the old in-process PDF code
// killed whole mcp-server workers (HTTP 546 for every customer request in
// flight on them). pdf.js is far more capable, and it costs tens to hundreds
// of milliseconds of CPU per document plus a ~2 MB module to load. In its own
// function that cost lands on workers that serve only extractions: an
// overshoot fails one extraction, never a customer's search or send, and
// mcp-server's bundle and cold start stay as they are. While mcp-server waits
// for the answer it spends wall-clock time, not CPU.
//
// What stays in-process: text of any kind and images (runsInProcess). They
// are a decode or a pass-through, they were always read in-process before
// MCPE-35, and keeping them here means they never wait on a network hop or
// depend on attachment-extract being up.
//
// Fallback: when the function is not deployed (404) or the URL is not set
// (self-host), the same extractor runs in-process. When it cannot be reached
// or answers with an error that is not a resource kill, a file that is not a
// PDF is read in-process too (without pdf.js: a PDF inside an archive is then
// listed as unreadable). A PDF, a timeout or a resource kill (546/504) is not
// retried here and returns outcome "failed", because a document heavy enough
// to fail there would be the one to hurt mcp-server.
// ---------------------------------------------------------------------------

import { extractAttachment, runsInProcess } from "./extract.ts";
import { isPdf } from "./pdf.ts";
import { type ExtractOutcome, type ExtractResult, LIMITS, type PdfLib } from "./types.ts";

/** What crosses the wire between attachment-extract and mcp-server. */
export interface WireImage {
  mime_type: string;
  /** Standard base64. */
  data: string;
  source: string;
  size_bytes: number;
  width?: number;
  height?: number;
}

export interface WireResult {
  outcome: ExtractOutcome;
  format: string;
  text: string;
  truncated: boolean;
  warnings: string[];
  images: WireImage[];
  units?: number;
  /** Milliseconds spent extracting (inside the extractor, excluding transport). */
  ms: number;
}

export interface ExtractionRun extends WireResult {
  /** remote: attachment-extract; local: in-process by design; local_fallback: in-process because the remote failed. */
  engine: "remote" | "local" | "local_fallback";
}

export function bytesToBase64(bytes: Uint8Array): string {
  const CHUNK = 8190; // multiple of 3, see index.ts#bytesToBase64
  let out = "";
  for (let i = 0; i < bytes.length; i += CHUNK) out += btoa(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
  return out;
}

export function toWire(r: ExtractResult, ms: number): WireResult {
  return {
    outcome: r.outcome,
    format: r.format,
    text: r.text,
    truncated: r.truncated,
    warnings: r.warnings,
    images: r.images.map((img) => ({
      mime_type: img.mimeType,
      data: bytesToBase64(img.data),
      source: img.source,
      size_bytes: img.data.length,
      ...(img.width ? { width: img.width } : {}),
      ...(img.height ? { height: img.height } : {}),
    })),
    ...(r.units !== undefined ? { units: r.units } : {}),
    ms: Math.round(ms),
  };
}

export interface ExtractionDeps {
  /** `${SUPABASE_URL}/functions/v1/attachment-extract`, or null to run locally. */
  url: string | null;
  serviceKey: string;
  region?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  /** pdf.js for the local path; omitted when the runtime cannot load it. */
  loadPdf?: () => Promise<PdfLib>;
}

const DEFAULT_TIMEOUT_MS = 30_000;

export async function runLocal(bytes: Uint8Array, filename: string, mimeType: string, loadPdf?: () => Promise<PdfLib>): Promise<ExtractionRun> {
  const t = performance.now();
  const r = await extractAttachment({ bytes, filename, mimeType }, { loadPdf });
  return { ...toWire(r, performance.now() - t), engine: "local" };
}

function failed(warning: string, format: string, ms: number): ExtractionRun {
  return { outcome: "failed", format, text: "", truncated: false, warnings: [warning], images: [], ms: Math.round(ms), engine: "remote" };
}

export async function runExtraction(
  bytes: Uint8Array,
  filename: string,
  mimeType: string,
  deps: ExtractionDeps,
): Promise<ExtractionRun> {
  // Over the cap: answer here rather than shipping the bytes to be refused.
  if (!deps.url || bytes.length > LIMITS.maxInputBytes) return await runLocal(bytes, filename, mimeType, deps.loadPdf);
  // Text and images: cheap, and read here as they always were.
  if (runsInProcess({ bytes, filename, mimeType })) return await runLocal(bytes, filename, mimeType);
  // Reader unreachable or erroring: anything but a PDF can still be read here.
  const fallback = async (warning: string, format: string, ms: number): Promise<ExtractionRun> => {
    if (isPdf(bytes)) return failed(warning, format, ms);
    const local = await runLocal(bytes, filename, mimeType);
    return { ...local, engine: "local_fallback" };
  };
  const doFetch = deps.fetch ?? fetch;
  const t = performance.now();
  const ext = filename.toLowerCase().match(/\.([a-z0-9]{1,8})$/)?.[1] ?? "unknown";
  let res: Response;
  try {
    res = await doFetch(deps.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${deps.serviceKey}`,
        apikey: deps.serviceKey,
        ...(deps.region ? { "x-region": deps.region } : {}),
        "Content-Type": "application/octet-stream",
        "X-Filename": encodeURIComponent(filename),
        "X-Mime-Type": encodeURIComponent(mimeType),
      },
      ...(deps.region ? { redirect: "error" as const } : {}),
      body: bytes as unknown as BodyInit,
      signal: AbortSignal.timeout(deps.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  } catch (err) {
    const timedOut = (err as Error)?.name === "TimeoutError";
    if (timedOut) {
      return failed("Reading this file took too long and was stopped. Very large or complex documents may not be readable.", ext, performance.now() - t);
    }
    return await fallback("The document reader could not be reached. Try again in a minute.", ext, performance.now() - t);
  }
  if (res.status === 404) {
    await res.body?.cancel().catch(() => {});
    return await runLocal(bytes, filename, mimeType, deps.loadPdf);
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    // 546 is the edge runtime's resource-limit kill (CPU or memory).
    const heavy = res.status === 546 || res.status === 504;
    if (heavy) return failed("This file was too heavy to read within the reader's CPU and memory limits.", ext, performance.now() - t);
    return await fallback(`The document reader returned an error (HTTP ${res.status}). Try again in a minute.`, ext, performance.now() - t);
  }
  try {
    const body = await res.json() as WireResult;
    if (!body || typeof body.outcome !== "string" || typeof body.text !== "string") throw new Error("bad shape");
    return { ...body, images: Array.isArray(body.images) ? body.images : [], warnings: Array.isArray(body.warnings) ? body.warnings : [], engine: "remote" };
  } catch {
    return await fallback("The document reader returned an unreadable answer. Try again in a minute.", ext, performance.now() - t);
  }
}

/**
 * activity_log.error_details for every email_extract call, success included,
 * so outcomes can be counted:
 *
 *   select error_details->>'outcome' as outcome, error_details->>'format' as format, count(*)
 *   from activity_log
 *   where tool_name = 'email_extract' and error_details->>'phase' = 'extract'
 *   group by 1, 2 order by 3 desc;
 *
 * Value-free: a format name, sizes and counts, never a filename or any text.
 */
export interface ExtractAuditDetails {
  phase: "extract";
  outcome: ExtractOutcome;
  format: string;
  bytes: number;
  chars_out: number;
  images: number;
  truncated: boolean;
  engine: ExtractionRun["engine"];
  /** Extraction time inside the extractor. */
  extract_ms: number;
  /** Wall time mcp-server waited, transport included. */
  wait_ms: number;
}

const FORMAT_SAFE = /^[a-z0-9][a-z0-9.+/_-]{0,39}$/;

export function extractAuditDetails(run: ExtractionRun, bytes: number, waitMs: number): ExtractAuditDetails {
  const format = run.format.toLowerCase();
  return {
    phase: "extract",
    outcome: run.outcome,
    // The format can come from a file extension; keep it to a short token.
    format: FORMAT_SAFE.test(format) ? format : "other",
    bytes,
    chars_out: run.text.length,
    images: run.images.length,
    truncated: run.truncated,
    engine: run.engine,
    extract_ms: run.ms,
    wait_ms: Math.round(waitMs),
  };
}

/**
 * For a host that does not pass image content from a tool to the model.
 * ChatGPT is one (tested on staging 2026-12-07: it saw the image's facts in
 * the JSON but not its pixels). Sending the images there costs bytes and the
 * "attached for you to view" note would be false, so the images are dropped,
 * the note says what is true, and the outcome is what the reader got: an image
 * alone is `unsupported` (what email_extract always answered for images
 * there), a scan with no text is `empty`.
 */
export function withoutImages(run: ExtractionRun): ExtractionRun {
  if (run.images.length === 0) return run;
  const note = "This app does not show images from tools to the assistant, so the image content cannot be read here. " +
    "email_attachment returns the file itself.";
  const warnings = run.warnings.filter((w) => !/attached (as image content|for you to read)/.test(w));
  const outcome = run.text.trim() ? run.outcome : run.format === "pdf" ? "empty" : "unsupported";
  return { ...run, outcome, images: [], warnings: [...warnings, note] };
}

/**
 * Whether a key is ChatGPT's: an OAuth key our token endpoint named after
 * ChatGPT's client registration (`OAuth: ChatGPT`, `OAuth: chatgpt.com`, with
 * an optional " (n)"), see security-schemes.ts#isOpenAiOAuthKeyName. Codex is
 * left out: it is a different client and was not tested. A pasted API key is
 * never treated as ChatGPT, because the same key can serve Claude too.
 */
export function isChatGptKeyName(name: string | null | undefined): boolean {
  return typeof name === "string" && /^OAuth: (chatgpt(\.com)?|openai)( \(\d+\))?$/i.test(name.trim());
}

/** The legacy `status` word older callers read, kept beside `outcome`. */
export function legacyStatus(outcome: ExtractOutcome): string {
  switch (outcome) {
    case "ok":
      return "success";
    case "empty":
      return "partial";
    case "unsupported":
      return "unsupported_format";
    case "too_large":
      return "limit_exceeded";
    default:
      return "failed";
  }
}
