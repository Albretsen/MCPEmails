// ---------------------------------------------------------------------------
// attachment-extract: reads one attachment's bytes and returns its text (and,
// for images and scanned PDFs, images), for mcp-server's email_extract.
//
// Why a function of its own: see mcp-server/extract/service.ts. In short, PDF
// parsing is heavy, and here its CPU cost cannot kill customer requests on a
// shared mcp-server worker.
//
// Only mcp-server calls this: the bearer must be this project's service-role
// key. Deploy with --no-verify-jwt like every function here. Nothing is
// stored and nothing is logged but counts: the bytes and the text exist only
// for the length of the request.
//
//   POST /functions/v1/attachment-extract
//   Authorization: Bearer <service role key>
//   X-Filename: <URI-encoded name>   X-Mime-Type: <URI-encoded type>
//   body: the attachment's raw bytes
//   -> 200 WireResult (mcp-server/extract/service.ts)
// ---------------------------------------------------------------------------

import { isServiceRoleBearer } from "../mcp-server/service-bearer.ts";
import { extractAttachment, LIMITS } from "../mcp-server/extract/extract.ts";
import { toWire } from "../mcp-server/extract/service.ts";
import type { PdfLib } from "../mcp-server/extract/types.ts";

// A literal specifier, so the bundler includes pdf.js; it is evaluated only
// when a PDF arrives, so other formats do not pay for loading it.
const loadPdf = async (): Promise<PdfLib> => (await import("npm:unpdf@2.2.2")) as unknown as PdfLib;

const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function header(req: Request, name: string): string {
  const v = req.headers.get(name) ?? "";
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

async function readBody(req: Request, cap: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > cap) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

export async function handle(req: Request): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const bearer = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!(await isServiceRoleBearer(bearer, { supabaseUrl, ownServiceKey: serviceKey }))) {
    return json(401, { error: "unauthorized" });
  }
  const filename = header(req, "X-Filename") || "attachment";
  const mimeType = header(req, "X-Mime-Type") || "application/octet-stream";
  const started = performance.now();
  const bytes = await readBody(req, LIMITS.maxInputBytes);
  if (bytes === null) {
    return json(200, {
      outcome: "too_large",
      format: "unknown",
      text: "",
      truncated: false,
      warnings: [`Extraction is limited to ${LIMITS.maxInputBytes} bytes per attachment.`],
      images: [],
      ms: 0,
    });
  }
  const result = await extractAttachment({ bytes, filename, mimeType }, { loadPdf });
  const ms = performance.now() - started;
  // Counts only: no filename, no text.
  console.info("[attachment-extract] done", {
    outcome: result.outcome,
    format: result.format,
    bytes: bytes.length,
    chars_out: result.text.length,
    images: result.images.length,
    units: result.units ?? null,
    ms: Math.round(ms),
  });
  return json(200, toWire(result, ms));
}
