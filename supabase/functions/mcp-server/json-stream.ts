// ---------------------------------------------------------------------------
// json-stream.ts - send a large JSON-RPC response without building it twice
// (MCPE-34).
//
// A download's result carries the file's base64 twice (structuredContent and
// the text mirror; see download-content-blocks.ts). `new Response(JSON.stringify
// (body))` then built ONE more string holding both copies, and the runtime
// encoded that string into ONE more byte buffer of the same size. For a 25 MB
// file that is about 67 MB + 67 MB on top of the result itself, at the very end
// of the call, which is where staging's 40 MB downloads died with "Memory limit
// exceeded" (2026-12-06).
//
// Here the body is written as a stream: the object is walked once, small
// values are stringified as usual, and any long string is escaped and encoded
// in slices. Peak extra memory is one slice. The bytes are identical to
// JSON.stringify's output (same key order, same escapes: a slice boundary
// inside a surrogate pair produces two \u escapes, which a JSON reader joins
// back into the same character).
// ---------------------------------------------------------------------------

/** Responses whose long strings add up to less than this are stringified as before. */
export const STREAM_THRESHOLD_CHARS = 2 * 1024 * 1024;

/** A string longer than this is written in slices. */
const LONG_STRING_CHARS = 64 * 1024;

/** Characters per slice of a long string. */
const SLICE_CHARS = 256 * 1024;

/** Total length of the strings in `value` that are longer than LONG_STRING_CHARS. */
export function longStringChars(value: unknown, depth = 0): number {
  if (typeof value === "string") return value.length > LONG_STRING_CHARS ? value.length : 0;
  if (value === null || typeof value !== "object" || depth > 64) return 0;
  let total = 0;
  if (Array.isArray(value)) {
    for (const v of value) total += longStringChars(v, depth + 1);
  } else {
    for (const v of Object.values(value)) total += longStringChars(v, depth + 1);
  }
  return total;
}

/**
 * The pieces of JSON.stringify(value), in order. Long strings come out as
 * several pieces; everything else is as JSON.stringify writes it.
 */
export function* jsonPieces(value: unknown, depth = 0): Generator<string> {
  if (typeof value === "string") {
    if (value.length <= LONG_STRING_CHARS) {
      yield JSON.stringify(value);
      return;
    }
    yield '"';
    for (let i = 0; i < value.length; i += SLICE_CHARS) {
      const s = JSON.stringify(value.slice(i, i + SLICE_CHARS));
      yield s.slice(1, -1);
    }
    yield '"';
    return;
  }
  if (value === null || typeof value !== "object" || depth > 256) {
    // Numbers, booleans, null; undefined and functions are dropped by the caller
    // for object members, and become null in arrays, as JSON.stringify does.
    const s = JSON.stringify(value);
    yield s === undefined ? "null" : s;
    return;
  }
  const withToJson = value as { toJSON?: () => unknown };
  if (typeof withToJson.toJSON === "function") {
    yield* jsonPieces(withToJson.toJSON(), depth + 1);
    return;
  }
  if (Array.isArray(value)) {
    yield "[";
    for (let i = 0; i < value.length; i++) {
      if (i > 0) yield ",";
      const v = value[i];
      if (v === undefined || typeof v === "function" || typeof v === "symbol") yield "null";
      else yield* jsonPieces(v, depth + 1);
    }
    yield "]";
    return;
  }
  yield "{";
  let first = true;
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined || typeof v === "function" || typeof v === "symbol") continue;
    yield (first ? "" : ",") + JSON.stringify(k) + ":";
    first = false;
    yield* jsonPieces(v, depth + 1);
  }
  yield "}";
}

/**
 * A Response body for `value`: the usual string when it is small, otherwise a
 * byte stream of the same JSON. `onDone` runs once the stream has been read to
 * the end or cancelled (never for a string body: the caller is done already).
 */
export function jsonBody(value: unknown, onDone?: () => void): { body: BodyInit; streamed: boolean } {
  if (longStringChars(value) < STREAM_THRESHOLD_CHARS) {
    return { body: JSON.stringify(value), streamed: false };
  }
  const encoder = new TextEncoder();
  const pieces = jsonPieces(value);
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    onDone?.();
  };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      // About one slice per pull, so the consumer sets the pace.
      let batch = "";
      while (batch.length < SLICE_CHARS) {
        const next = pieces.next();
        if (next.done) {
          if (batch) controller.enqueue(encoder.encode(batch));
          controller.close();
          finish();
          return;
        }
        batch += next.value;
      }
      controller.enqueue(encoder.encode(batch));
    },
    cancel() {
      finish();
    },
  });
  return { body: stream, streamed: true };
}
