// ---------------------------------------------------------------------------
// fast-base64.ts - base64 for whole attachments, within the CPU budget (MCPE-34).
//
// Measured 2026-12-06 on staging: one 25 MB attachment download was killed
// for "CPU Time exceeded" (HTTP 546), not for memory. The edge worker's CPU
// budget (about 2 s, shared by every request the worker serves) went mostly
// to base64: the old encoder spread 8 KB chunks into String.fromCharCode and
// btoa'd them (about 660 ms for 25 MB on a fast laptop), and the MIME decoder
// ran a regex over the whole body, then atob, then a charCodeAt copy loop
// (about 170 ms). A single typed-array pass does each in a fraction of that.
//
// Where the runtime has the TC39 `Uint8Array.prototype.toBase64` /
// `Uint8Array.fromBase64` (V8 14+), those native versions are used; the edge
// runtime may be older, so the JS paths below are the ones that must be fast.
// ---------------------------------------------------------------------------

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const ENC = new Uint8Array(64);
for (let i = 0; i < 64; i++) ENC[i] = ALPHABET.charCodeAt(i);

/** char code -> sextet; 64 = "=", 255 = not base64 (skipped). */
const DEC = new Uint8Array(256).fill(255);
for (let i = 0; i < 64; i++) DEC[ALPHABET.charCodeAt(i)] = i;
DEC[61] = 64;

const ASCII = new TextDecoder("ascii");

type NativeEncode = (this: Uint8Array) => string;
const nativeToBase64 = (Uint8Array.prototype as unknown as { toBase64?: NativeEncode }).toBase64;
type NativeDecode = (text: string, options: { lastChunkHandling: "strict" }) => Uint8Array;
const nativeFromBase64 = (Uint8Array as unknown as { fromBase64?: NativeDecode }).fromBase64?.bind(Uint8Array);

/** Whether this runtime has the native base64 methods (logged for MCPE-34). */
export const NATIVE_BASE64 = typeof nativeToBase64 === "function" && typeof nativeFromBase64 === "function";

/** Standard, padded base64 of `bytes`. */
export function encodeBase64(bytes: Uint8Array): string {
  if (typeof nativeToBase64 === "function") return nativeToBase64.call(bytes);
  if (bytes.length <= ENCODE_CHUNK_BYTES) return encodeBase64Js(bytes);
  // Large input: encode in slices and concatenate, so the only full-size
  // allocation is the result itself (a full-size output byte buffer plus its
  // decoded string were two, 2.7x the file between them).
  let out = "";
  for (let i = 0; i < bytes.length; i += ENCODE_CHUNK_BYTES) {
    out += encodeBase64Js(bytes.subarray(i, i + ENCODE_CHUNK_BYTES));
  }
  return out;
}

/** Slice size for a large encode. A multiple of 3, so no padding mid-stream. */
const ENCODE_CHUNK_BYTES = 3 * 256 * 1024;

type NativeEncodeOpts = (this: Uint8Array, o: { alphabet: "base64url"; omitPadding: true }) => string;

/** Unpadded base64url (Gmail's `raw`), one pass. */
export function encodeBase64Url(bytes: Uint8Array): string {
  if (typeof nativeToBase64 === "function") {
    return (nativeToBase64 as unknown as NativeEncodeOpts).call(bytes, { alphabet: "base64url", omitPadding: true });
  }
  return toUrlAlphabet(encodeBase64Js(bytes));
}

/** "+/" to "-_" and no padding, without three regex passes over the string. */
function toUrlAlphabet(b64: string): string {
  let end = b64.length;
  while (end > 0 && b64.charCodeAt(end - 1) === 61) end--;
  const out = new Uint8Array(end);
  for (let i = 0; i < end; i++) {
    const c = b64.charCodeAt(i);
    out[i] = c === 43 ? 45 : c === 47 ? 95 : c;
  }
  return ASCII.decode(out);
}

/** The JS encoder, exported so tests cover it where the native one exists. */
export function encodeBase64Js(bytes: Uint8Array): string {
  const n = bytes.length;
  const out = new Uint8Array(Math.ceil(n / 3) * 4);
  let o = 0;
  let i = 0;
  const whole = n - (n % 3);
  for (; i < whole; i += 3) {
    const v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out[o++] = ENC[v >>> 18];
    out[o++] = ENC[(v >>> 12) & 63];
    out[o++] = ENC[(v >>> 6) & 63];
    out[o++] = ENC[v & 63];
  }
  if (n - whole === 1) {
    const v = bytes[i] << 16;
    out[o++] = ENC[v >>> 18];
    out[o++] = ENC[(v >>> 12) & 63];
    out[o++] = 61;
    out[o++] = 61;
  } else if (n - whole === 2) {
    const v = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out[o++] = ENC[v >>> 18];
    out[o++] = ENC[(v >>> 12) & 63];
    out[o++] = ENC[(v >>> 6) & 63];
    out[o++] = 61;
  }
  // ASCII only, so TextDecoder's "ascii" (windows-1252) maps it 1:1.
  return ASCII.decode(out);
}

/**
 * Decode base64 text that may carry line breaks or other non-alphabet
 * characters (they are skipped, as a MIME body's CRLFs are). Returns null when
 * the text is not plain padded base64: a "=" before the end, more than two of
 * them, or a length that is not whole quanta. The caller then takes its old,
 * lenient path, so behaviour on odd input is unchanged.
 */
export function decodeBase64Lenient(text: string): Uint8Array | null {
  if (typeof nativeFromBase64 === "function") {
    // Skips ASCII whitespace (a MIME body's CRLFs); "strict" throws on a
    // partial last quantum instead of guessing, so odd input falls through.
    try {
      return nativeFromBase64(text, { lastChunkHandling: "strict" });
    } catch { /* not plain base64: the JS pass below decides */ }
  }
  return decodeBase64LenientJs(text);
}

/** The JS decoder, exported so tests cover it where the native one exists. */
export function decodeBase64LenientJs(text: string): Uint8Array | null {
  const len = text.length;
  // Upper bound; trimmed with subarray at the end.
  const out = new Uint8Array(Math.floor((len * 3) / 4) + 3);
  let o = 0;
  let acc = 0;
  let k = 0; // sextets in acc
  let pads = 0;
  for (let i = 0; i < len; i++) {
    const c = text.charCodeAt(i);
    const d = c < 256 ? DEC[c] : 255;
    if (d === 255) continue;
    if (d === 64) {
      pads++;
      continue;
    }
    if (pads > 0) return null; // data after padding
    acc = (acc << 6) | d;
    if (++k === 4) {
      out[o++] = acc >>> 16;
      out[o++] = (acc >>> 8) & 255;
      out[o++] = acc & 255;
      acc = 0;
      k = 0;
    }
  }
  if (pads > 2 || (k + pads) % 4 !== 0) return null;
  if (k === 2) {
    out[o++] = (acc >>> 4) & 255;
  } else if (k === 3) {
    out[o++] = (acc >>> 10) & 255;
    out[o++] = (acc >>> 2) & 255;
  } else if (k === 1) {
    return null;
  }
  return out.subarray(0, o);
}
