// ---------------------------------------------------------------------------
// inline-images.ts - pictures an HTML body shows through `cid:` (MCPE-36,
// 2026-12-06).
//
// Two jobs, one notion of "which part is this cid":
//
//   fetch      `email_attachment` (and `email_read` action 'attachment') take
//              `content_id`, the value an HTML body names in `src="cid:..."`,
//              and return that part's bytes. Most inline images have no
//              filename, so they are not in a message's `attachments` list and
//              could not be selected by index or name before.
//   rebuild    an IMAP or Gmail draft update builds the whole message again
//              from fields. A stored draft with an inline image used to be
//              refused there ("an inline image"), because the parts the HTML
//              showed would have been lost. The rebuild now carries every part
//              whose cid the NEW HTML still references, with its Content-ID
//              and bytes unchanged, in a multipart/related around the HTML
//              (mime-build.ts). A part the new HTML no longer references is
//              dropped with it: it would only show up as a stray file.
//
// Content-IDs compare case-insensitively, without angle brackets, and with any
// `cid:` prefix and URL escaping removed: `cid:Logo%401` names `<logo@1>`.
// ---------------------------------------------------------------------------

import { contentIdParts, type MimeAttachment } from "./mime.ts";

/** A Content-ID as written in a header or a `cid:` URL, in comparable form. */
export function normalizeContentId(raw: string): string {
  let id = raw.trim();
  if (/^cid:/i.test(id)) id = id.slice(4);
  try {
    id = decodeURIComponent(id);
  } catch {
    // Left as written.
  }
  return id.trim().replace(/^<|>$/g, "").trim().toLowerCase();
}

/** The `cid:` references an HTML body makes, normalised. */
export function referencedContentIds(html: string | null | undefined): Set<string> {
  const ids = new Set<string>();
  if (!html) return ids;
  for (const match of html.matchAll(/cid:([^"'\s>)]+)/gi)) {
    const id = normalizeContentId(match[1]);
    if (id) ids.add(id);
  }
  return ids;
}

/** The part a raw message (byte string) holds under `contentId`, or null. */
export function findContentIdPart(raw: string, contentId: string): MimeAttachment | null {
  const wanted = normalizeContentId(contentId);
  if (!wanted) return null;
  for (const part of contentIdParts(raw)) {
    if (part.contentId && normalizeContentId(part.contentId) === wanted) return part;
  }
  return null;
}

const EXTENSION_BY_TYPE: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
  "image/bmp": ".bmp",
};

/** The part's own filename, or one made from its cid and type. */
export function inlinePartFilename(part: { filename: string; mimeType: string; contentId?: string }): string {
  if (part.filename && part.filename !== "attachment") return part.filename;
  const stem = (part.contentId ?? "inline").split("@")[0].replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60) || "inline";
  return `${stem}${EXTENSION_BY_TYPE[part.mimeType.toLowerCase()] ?? ""}`;
}

/** One image part of a multipart/related body (mime-build.ts's shape). */
export interface CarriedInlineImage {
  /** Content-ID without angle brackets, exactly as the stored part had it. */
  cid: string;
  mimeType: string;
  /** Standard base64. */
  data: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * The inline parts of a stored message that `html` references, ready for the
 * MIME builder. Encoded on demand; a part named twice is written once.
 */
export function inlineImagesReferencedBy(
  parts: readonly MimeAttachment[],
  html: string | null | undefined,
): CarriedInlineImage[] {
  const referenced = referencedContentIds(html);
  if (referenced.size === 0) return [];
  const seen = new Set<string>();
  const images: CarriedInlineImage[] = [];
  for (const part of parts) {
    if (!part.contentId) continue;
    const id = normalizeContentId(part.contentId);
    if (!referenced.has(id) || seen.has(id)) continue;
    seen.add(id);
    images.push({ cid: part.contentId, mimeType: part.mimeType || "application/octet-stream", data: bytesToBase64(part.content) });
  }
  return images;
}

/**
 * The inline parts a builder writes: `own` (our signature images) first, then
 * `carried` ones the HTML references whose cid is not already there.
 */
export function mergeInlineImages<T extends { cid: string }>(
  own: readonly T[],
  carried: readonly T[] | undefined,
  html: string | null | undefined,
): T[] {
  if (!carried || carried.length === 0) return [...own];
  const referenced = referencedContentIds(html);
  const present = new Set(own.map((image) => normalizeContentId(image.cid)));
  const merged = [...own];
  for (const image of carried) {
    const id = normalizeContentId(image.cid);
    if (!referenced.has(id) || present.has(id)) continue;
    present.add(id);
    merged.push(image);
  }
  return merged;
}
