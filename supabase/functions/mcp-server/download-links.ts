// ---------------------------------------------------------------------------
// download-links.ts - the one-hour link a host gets for a file too large to
// take inside a chat (MCPE-32).
//
// ChatGPT ends the conversation on a tool result much over 1 MB of file, and
// Claude has its own ceiling (download-content-blocks.ts#inlineMaxBytesFor).
// Above it the result carries a link the person (or an agent with a shell)
// can open instead of the bytes.
//
// The link stores no file. It is a short random id for a `download_links` row
// that names the file (key, inbox, message, attachment index / Content-ID or
// the original .eml, and the first half of the file's SHA-256).
// GET /mcp-server/download-link/<id> loads the row, checks the hour, re-checks
// the key, fetches the file live from the mailbox through the same executor the
// tool used, and streams it. So "email is fetched live and never stored" stays
// true, and a revoked key or a lost mailbox permission stops the link at once.
//
// WHY A SHORT ID AND NOT A SIGNED TOKEN. The model has to copy the link into
// its answer. On staging (2026-12-07) ChatGPT reprinted a 340-character signed
// token with one digit changed, and the link was dead. A 22-character id keeps
// the copy short; it is 128 random bits, so it cannot be guessed.
// ---------------------------------------------------------------------------

/** How long a link works: about an hour. */
export const DOWNLOAD_LINK_TTL_S = 60 * 60;

/** The path segment the route answers on (`/functions/v1/mcp-server/download-link/<id>`). */
export const DOWNLOAD_LINK_PATH = "download-link";

/** One row of public.download_links (migration 20261207120000_download_links). */
export interface DownloadLinkRow {
  id: string;
  workspace_id: string;
  api_key_id: string;
  inbox_id: string;
  message_id: string;
  /** Null for the original .eml (email_original) or a file picked by Content-ID. */
  attachment_index: number | null;
  content_id: string | null;
  /** First 32 hex characters of the file's SHA-256: the link serves this file or nothing. */
  sha_prefix: string;
  expires_at: string;
}

function b64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 128 random bits, base64url: 22 characters. */
export function newDownloadLinkId(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(16)));
}

const ID_RE = /^[A-Za-z0-9_-]{22}$/;

/**
 * The id in `/.../download-link/<id>`; null when the path is the route with a
 * malformed or missing id; undefined when the path is not the route at all.
 */
export function downloadLinkIdFromPath(pathname: string): string | null | undefined {
  const marker = `/${DOWNLOAD_LINK_PATH}`;
  const at = pathname.lastIndexOf(marker);
  if (at < 0) return undefined;
  const rest = pathname.slice(at + marker.length);
  if (rest === "" || rest === "/") return null;
  if (!rest.startsWith("/")) return undefined;
  const id = rest.slice(1).replace(/\/+$/, "");
  return ID_RE.test(id) ? id : null;
}

/** First 32 hex characters of SHA-256(bytes). */
export async function fileHashPrefix(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  return [...digest.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The absolute link for an id. `functionsBase` is `<SUPABASE_URL>/functions/v1/mcp-server`. */
export function downloadLinkUrl(functionsBase: string, id: string): string {
  return `${functionsBase.replace(/\/+$/, "")}/${DOWNLOAD_LINK_PATH}/${id}`;
}

/** The executor and arguments that fetch the file a row names. */
export function downloadLinkArgs(row: DownloadLinkRow): { dispatchName: string; args: Record<string, unknown> } {
  if (row.content_id) {
    return {
      dispatchName: "email_attachment",
      args: { inbox_id: row.inbox_id, message_id: row.message_id, content_id: row.content_id },
    };
  }
  if (row.attachment_index === null) {
    return { dispatchName: "email_original", args: { inbox_id: row.inbox_id, message_id: row.message_id } };
  }
  return {
    dispatchName: "email_attachment",
    args: { inbox_id: row.inbox_id, message_id: row.message_id, attachment_index: row.attachment_index },
  };
}

/** `attachment; filename="ascii"; filename*=UTF-8''encoded`, safe for any name. */
export function attachmentDisposition(filename: string): string {
  // deno-lint-ignore no-control-regex
  const clean = filename.replace(/[\u0000-\u001f\u007f"\\/]/g, "_").slice(0, 200) || "attachment";
  const ascii = clean.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7e]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}
