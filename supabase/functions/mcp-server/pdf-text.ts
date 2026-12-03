// ---------------------------------------------------------------------------
// Text-layer extraction for PDF attachments (email_extract).
//
// This used to be two regexes in index.ts, run over the whole latin1-decoded
// file and then over every inflated stream:
//
//   /\(((?:\\\\.|[^\\\\)])*)\)\s*(?:Tj|'|\")/g
//   /\[([\s\S]*?)\]\s*TJ/g
//
// The second one is quadratic. Every `[` that is not followed by `] TJ` makes
// the lazy `[\s\S]*?` walk to the END of the input before the match fails, and
// a PDF's compressed streams are binary, so one byte in 256 is a `[`. Measured:
// 512 KB of stream bytes took 187 ms, and the cost quadruples with each
// doubling, so a 2 MB PDF burned about 3 s of CPU in one synchronous block.
// Edge workers have a 2 s CPU budget shared by every request the worker
// serves, so one such extraction killed the worker and every customer request
// in flight on it with HTTP 546 (2026-12-03: email_extract showed up 5.6 times
// more often in CPU-killed workers than in healthy ones).
//
// The scanner below visits each character a bounded number of times, whatever
// the input. It also fixes three correctness bugs of the old code:
//
//   - The regexes and the escape decoder matched TWO backslashes where PDF
//     escapes use one (a double-escaped regex literal), so any string with an
//     escape, `\(` included, was dropped rather than decoded.
//   - Before inflating a stream, every CR and LF byte was filtered out of the
//     compressed data. Those bytes are part of the deflate data, so almost
//     every real stream failed to inflate and its text was lost. Only the EOL
//     before `endstream` is framing.
//   - Inflation had no output cap, so a small stream could expand without
//     bound. It is now capped per stream and per file.
// ---------------------------------------------------------------------------

/** A literal string longer than this is treated as noise, not text. */
const MAX_LITERAL_CHARS = 16 * 1024;
/** How far past the first `)` a nested literal may still close (see readLiteral). */
const NESTED_LOOKAHEAD = 64;
/** Inflated bytes kept from any one stream. */
const MAX_INFLATED_BYTES_PER_STREAM = 4 * 1024 * 1024;
/** Inflated bytes across the whole file; streams past this are skipped. */
const MAX_INFLATED_BYTES_TOTAL = 8 * 1024 * 1024;

const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };

function isPdfWhitespace(code: number): boolean {
  // NUL, TAB, LF, FF, CR, SPACE (PDF 32000-1:2008, 7.2.2).
  return code === 0x20 || code === 0x0a || code === 0x0d || code === 0x09 || code === 0x0c || code === 0x00;
}

function skipWhitespace(source: string, from: number): number {
  let i = from;
  while (i < source.length && isPdfWhitespace(source.charCodeAt(i))) i++;
  return i;
}

/**
 * Reads a literal string whose `(` is at `open`. Balanced parentheses nest and
 * a backslash escapes the next character, as in the PDF spec.
 *
 * On success `end` is the index after the closing `)`. On failure (end of input
 * or MAX_LITERAL_CHARS reached) `end` is where reading stopped, and the caller
 * resumes there. Resuming past the failed span, rather than at `open + 1`, is
 * what keeps the whole scan linear: no character is read by two literals.
 */
function readLiteral(source: string, open: number): { ok: boolean; text: string; end: number } {
  let limit = Math.min(source.length, open + 1 + MAX_LITERAL_CHARS);
  let depth = 1;
  let out = "";
  let i = open + 1;
  // Where the literal would end if parentheses did not nest. Binary stream data
  // has unbalanced `(` everywhere, and a strictly nesting reader would let one
  // of them swallow the real text after it. So once the first `)` is passed
  // with the nesting still open, the balance has only NESTED_LOOKAHEAD more
  // characters to close; otherwise the literal ends at that first `)`. The
  // look past it is the only part of the input read twice, and it is short.
  let flatEnd = -1;
  let flatText = "";
  while (i < limit) {
    const ch = source[i];
    if (ch === "\\") {
      const next = source[i + 1];
      if (next === undefined) return { ok: false, text: "", end: source.length };
      if (next in ESCAPES) {
        out += ESCAPES[next];
        i += 2;
      } else if (next >= "0" && next <= "7") {
        let j = i + 1;
        let digits = "";
        while (j < source.length && digits.length < 3 && source[j] >= "0" && source[j] <= "7") digits += source[j++];
        out += String.fromCharCode(parseInt(digits, 8) & 0xff);
        i = j;
      } else if (next === "\r") {
        // Backslash-EOL is a line continuation: neither character is text.
        i += source[i + 2] === "\n" ? 3 : 2;
      } else if (next === "\n") {
        i += 2;
      } else {
        // `\(`, `\)`, `\\`, and an unknown escape, whose backslash is dropped.
        out += next;
        i += 2;
      }
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return { ok: true, text: out, end: i + 1 };
      if (flatEnd === -1) {
        flatEnd = i + 1;
        flatText = out;
        limit = Math.min(limit, i + 1 + NESTED_LOOKAHEAD);
      }
    }
    out += ch;
    i++;
  }
  if (flatEnd !== -1) return { ok: true, text: flatText, end: flatEnd };
  return { ok: false, text: "", end: i };
}

function isHexDigit(code: number): boolean {
  return (code >= 0x30 && code <= 0x39) || (code >= 0x41 && code <= 0x46) || (code >= 0x61 && code <= 0x66);
}

function startsNumber(ch: string): boolean {
  return (ch >= "0" && ch <= "9") || ch === "-" || ch === "+" || ch === ".";
}

function isNumberChar(ch: string): boolean {
  return (ch >= "0" && ch <= "9") || ch === ".";
}

/**
 * Collects the strings drawn by the text-showing operators in a content
 * stream: `(text) Tj`, `(text) '`, `aw ac (text) "` and `[(te) -20 (xt)] TJ`.
 * Hex strings are skipped, as before.
 */
export function extractPdfTextOperators(source: string): string[] {
  const snippets: string[] = [];
  const n = source.length;
  let i = 0;
  while (i < n) {
    const ch = source[i];

    if (ch === "(") {
      const lit = readLiteral(source, i);
      i = lit.end;
      if (!lit.ok) continue;
      const op = skipWhitespace(source, i);
      if (source.startsWith("Tj", op) || source[op] === "'" || source[op] === '"') snippets.push(lit.text);
      continue;
    }

    if (ch === "[") {
      // A TJ array holds only strings, numbers and whitespace. Anything else
      // ends the attempt where it was found, and the main loop carries on from
      // that character, so a failed array costs no rescanning either.
      const parts: string[] = [];
      let j = i + 1;
      let closed = false;
      while (j < n) {
        j = skipWhitespace(source, j);
        if (j >= n) break;
        const c = source[j];
        if (c === "]") {
          closed = true;
          j++;
          break;
        }
        if (c === "(") {
          const lit = readLiteral(source, j);
          j = lit.end;
          if (!lit.ok) break;
          parts.push(lit.text);
          continue;
        }
        if (c === "<" && source[j + 1] !== "<") {
          // Hex digits and whitespace only. Anything else ends the array, so
          // the look ahead stops at the first non-hex character rather than
          // running to the next `>`, which in binary noise may be far away.
          let k = j + 1;
          while (k < n && (isHexDigit(source.charCodeAt(k)) || isPdfWhitespace(source.charCodeAt(k)))) k++;
          if (source[k] !== ">") {
            j = k;
            break;
          }
          j = k + 1;
          continue;
        }
        if (startsNumber(c)) {
          j++;
          while (j < n && isNumberChar(source[j])) j++;
          continue;
        }
        break;
      }
      if (closed) {
        const op = skipWhitespace(source, j);
        if (source.startsWith("TJ", op)) snippets.push(...parts);
      }
      i = Math.max(j, i + 1);
      continue;
    }

    i++;
  }
  return snippets;
}

/**
 * Inflates one FlateDecode stream, keeping at most `maxBytes` of output.
 * Returns null when the data does not inflate.
 */
async function inflateCapped(bytes: Uint8Array, maxBytes: number): Promise<Uint8Array | null> {
  if (maxBytes <= 0) return null;
  const reader = new Blob([bytes as unknown as BlobPart]).stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done) break;
      const take = Math.min(value.length, maxBytes - total);
      chunks.push(take === value.length ? value : value.subarray(0, take));
      total += take;
    }
  } catch {
    // Corrupt or truncated deflate data. Whatever inflated before the error is
    // still text a reader could use, so keep it.
    if (total === 0) return null;
  } finally {
    reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/**
 * The `stream` keyword is followed by CRLF or LF, and `endstream` is usually
 * preceded by an EOL that is not part of the data. Only that framing comes off;
 * CR and LF bytes inside the data are data.
 */
function streamData(bytes: Uint8Array, start: number, end: number): Uint8Array {
  let stop = end;
  if (stop > start && bytes[stop - 1] === 0x0a) stop--;
  if (stop > start && bytes[stop - 1] === 0x0d) stop--;
  return bytes.subarray(start, stop);
}

/**
 * Every text snippet in a PDF: from uncompressed content in the file itself,
 * then from each FlateDecode stream, inflated under the caps above.
 */
export async function extractPdfSnippets(bytes: Uint8Array): Promise<string[]> {
  const raw = new TextDecoder("latin1", { fatal: false }).decode(bytes);
  const snippets = extractPdfTextOperators(raw);
  let inflatedTotal = 0;
  const streamPattern = /\/FlateDecode[\s\S]{0,400}?stream\r?\n/g;
  for (const match of raw.matchAll(streamPattern)) {
    if (inflatedTotal >= MAX_INFLATED_BYTES_TOTAL) break;
    const start = (match.index ?? 0) + match[0].length;
    const end = raw.indexOf("endstream", start);
    if (end === -1) continue;
    const budget = Math.min(MAX_INFLATED_BYTES_PER_STREAM, MAX_INFLATED_BYTES_TOTAL - inflatedTotal);
    const inflated = await inflateCapped(streamData(bytes, start, end), budget);
    if (!inflated) continue;
    inflatedTotal += inflated.length;
    snippets.push(...extractPdfTextOperators(new TextDecoder("latin1", { fatal: false }).decode(inflated)));
  }
  return snippets;
}
