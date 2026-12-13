// ---------------------------------------------------------------------------
// attachment-bytes.ts - hand a downloaded attachment's BYTES to a caller that
// wants bytes, without the base64 round trip (MCPE-34).
//
// The readers (readImapMessage, readOutlookMessage) hold an attachment as a
// Uint8Array and base64-encode it for the tool result. email_extract wants the
// bytes, so it used to receive the base64 and decode it straight back: two
// full passes over the file and two extra copies of it, for nothing, inside a
// worker whose CPU budget is shared by every request it serves. A caller that
// opens a sink gets the bytes instead; the reader returns "" as the `data`
// placeholder (non-null: the file WAS retrieved). Without a sink, nothing
// changes. Gmail hands out base64url, so on Gmail the caller still decodes.
// ---------------------------------------------------------------------------

import { AsyncLocalStorage } from "node:async_hooks";

export interface AttachmentBytesSink {
  bytes: Uint8Array | null;
}

const sinkStore = new AsyncLocalStorage<AttachmentBytesSink>();

export function withAttachmentBytesSink<T>(sink: AttachmentBytesSink, fn: () => Promise<T>): Promise<T> {
  return sinkStore.run(sink, fn);
}

/**
 * The `data` a reader returns for one retrieved attachment: its base64, or,
 * when the current call opened a sink, "" with the bytes left in the sink.
 */
export function attachmentData(bytes: Uint8Array, toBase64: (b: Uint8Array) => string): string {
  const sink = sinkStore.getStore();
  if (!sink) return toBase64(bytes);
  sink.bytes = bytes;
  return "";
}

/**
 * As attachmentData, for a MIME part that may already hold its base64: a
 * download hands that on as it is (no decode, no encode), and only a sink, or
 * a part that is not plain base64, decodes.
 */
export function partData(
  part: { readonly content: Uint8Array; readonly base64?: string | null },
  toBase64: (b: Uint8Array) => string,
): string {
  if (!sinkStore.getStore()) {
    const ready = part.base64;
    if (typeof ready === "string") return ready;
  }
  return attachmentData(part.content, toBase64);
}
