// ---------------------------------------------------------------------------
// gmail-base64url-stream.ts - decode one base64url field of a Gmail JSON body
// while it streams in (MCPE-34).
//
// Gmail hands an attachment as {"size": n, "data": "<base64url>"} and a whole
// message as {..., "raw": "<base64url>"}. Reading that with response.json()
// (or .text()) holds the body's bytes, the body as a string (often UTF-16,
// twice its size) and then the decoded file, all at once. On staging
// (2026-12-07) a 15 MB Gmail attachment peaked at 235 MB of a 256 MB worker
// and 20-24 MB ones died of memory, where the same files over IMAP peaked
// near 100 MB.
//
// Here the body is read chunk by chunk: the bytes before the field are kept
// only until the field's opening quote is found, and the field itself is
// decoded natively (node:buffer) in 4-character-aligned pieces straight into
// one output array. Peak extra memory is the decoded file plus one chunk.
//
// Anything unexpected (the field not found near the start, a character that
// is not base64url) falls back to buffering the rest and parsing the JSON, so
// an unusual body is read exactly as before, only without the savings.
// ---------------------------------------------------------------------------

import { Buffer } from "node:buffer";

/** How far into the body the field's opening quote may be before falling back. */
const HEAD_LIMIT_BYTES = 256 * 1024;

const QUOTE = 0x22;
const BASE64URL_OK = (() => {
  const t = new Uint8Array(256);
  for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_=") t[c.charCodeAt(0)] = 1;
  return t;
})();

const LATIN1 = new TextDecoder("latin1");

function concat(parts: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/**
 * The decoded bytes of `field` in the JSON body `stream`, or null when the
 * body has no such string field. `expectedBytes` sizes the output (it grows
 * if the estimate is short).
 */
export async function decodeGmailBase64UrlField(
  stream: ReadableStream<Uint8Array> | null,
  field: string,
  expectedBytes = 0,
): Promise<Uint8Array | null> {
  if (!stream) return null;
  const reader = stream.getReader();
  const key = `"${field}"`;

  // ── Phase 1: find the field's opening quote ─────────────────────────────
  const headParts: Uint8Array[] = [];
  let headLen = 0;
  let head = "";
  let valueStart = -1; // index into the concatenated head bytes
  while (valueStart === -1) {
    const { done, value } = await reader.read();
    if (done) break;
    headParts.push(value);
    headLen += value.length;
    head += LATIN1.decode(value);
    const k = head.indexOf(key);
    if (k !== -1) {
      const m = /^\s*:\s*"/.exec(head.slice(k + key.length, k + key.length + 64));
      if (m) valueStart = k + key.length + m[0].length;
      else if (head.length - (k + key.length) > 64) return await fallback(reader, headParts, headLen, field);
    }
    if (valueStart === -1 && headLen > HEAD_LIMIT_BYTES) return await fallback(reader, headParts, headLen, field);
  }
  if (valueStart === -1) return parseField(concat(headParts, headLen), field);

  // ── Phase 2: decode the value as it arrives ─────────────────────────────
  let out = new Uint8Array(Math.max(1024, Math.ceil(expectedBytes * 1.01) + 16));
  let outLen = 0;
  let carry = "";
  const write = (b64: string) => {
    if (!b64) return;
    const bytes = Buffer.from(b64, "base64url");
    if (outLen + bytes.length > out.length) {
      const grown = new Uint8Array(Math.max(out.length * 2, outLen + bytes.length));
      grown.set(out.subarray(0, outLen));
      out = grown;
    }
    out.set(bytes, outLen);
    outLen += bytes.length;
  };
  // Returns true at the closing quote.
  const feed = (chunk: Uint8Array): boolean | "bad" => {
    let end = chunk.indexOf(QUOTE);
    const closed = end !== -1;
    if (!closed) end = chunk.length;
    for (let i = 0; i < end; i++) if (!BASE64URL_OK[chunk[i]]) return "bad";
    const text = carry + LATIN1.decode(chunk.subarray(0, end));
    const aligned = closed ? text.length : text.length - (text.length % 4);
    write(text.slice(0, aligned));
    carry = text.slice(aligned);
    return closed;
  };

  const all = concat(headParts, headLen);
  let state = feed(all.subarray(valueStart));
  if (state === "bad") return await fallback(reader, [all], all.length, field);
  while (state === false) {
    const { done, value } = await reader.read();
    // A body that ends inside the value, or a non-base64url character inside
    // it, is not something Gmail sends; the chunks already decoded were not
    // kept, so this fails as unreadable rather than guessing.
    if (done) throw new Error("gmail_body_unreadable");
    state = feed(value);
    if (state === "bad") {
      await reader.cancel().catch(() => {});
      throw new Error("gmail_body_unreadable");
    }
  }
  await reader.cancel().catch(() => {});
  return outLen === 0 ? null : out.subarray(0, outLen);
}

/** The old way: the whole body as JSON. Used only for an unexpected shape. */
async function fallback(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  parts: Uint8Array[],
  len: number,
  field: string,
): Promise<Uint8Array | null> {
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    len += value.length;
  }
  return parseField(concat(parts, len), field);
}

function parseField(body: Uint8Array, field: string): Uint8Array | null {
  const parsed = JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>;
  const v = parsed[field];
  if (typeof v !== "string" || !v) return null;
  const buf = Buffer.from(v, "base64url");
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
}
