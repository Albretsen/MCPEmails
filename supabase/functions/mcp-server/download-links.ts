// ---------------------------------------------------------------------------
// download-links.ts - the one-hour link a host gets for a file too large to
// take inside a chat (MCPE-32).
//
// ChatGPT ends the conversation on a tool result much over 1 MB of file, and
// Claude has its own ceiling (download-content-blocks.ts#inlineMaxBytesFor).
// Above it the result carries a link the person (or an agent with a shell)
// can open instead of the bytes.
//
// The link stores nothing. It is a signed token naming the file (key, inbox,
// message, attachment index or the original .eml, and the first half of the
// file's SHA-256); GET /mcp-server/download-link?t=<token> checks the
// signature and the hour, re-checks the key, fetches the file live from the
// mailbox through the same executor the tool used, and streams it. So "email
// is fetched live and never stored" stays true for these downloads, and a
// revoked key or a lost mailbox permission stops the link at once.
//
// The signing key is derived from SUPABASE_SERVICE_ROLE_KEY, which every
// deployment (and self-host) already has: no new secret to configure.
// ---------------------------------------------------------------------------

/** How long a link works: about an hour. */
export const DOWNLOAD_LINK_TTL_S = 60 * 60;

/** The path segment the route answers on (`/functions/v1/mcp-server/download-link`). */
export const DOWNLOAD_LINK_PATH = "download-link";

export interface DownloadLinkClaims {
  /** api_keys.id the file was downloaded with. */
  k: string;
  /** workspace_id of that key. */
  w: string;
  /** inbox id. */
  i: string;
  /** provider message id. */
  m: string;
  /** attachment index, or null for the original .eml (email_original). */
  a: number | null;
  /** Content-ID of an inline part, when the file was picked by content_id instead of index. */
  c?: string;
  /** First 32 hex characters of the file's SHA-256: the link serves this file or nothing. */
  h: string;
  /** Expiry, Unix seconds. */
  e: number;
}

const encoder = new TextEncoder();

function b64url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Uint8Array {
  const padded = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw",
    encoder.encode(`mcpemails-download-link-v1:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

/** First 32 hex characters of SHA-256(bytes). */
export async function fileHashPrefix(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  return [...digest.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** `v1.<claims>.<signature>`, URL-safe. */
export async function signDownloadLink(claims: DownloadLinkClaims, secret: string): Promise<string> {
  if (secret.length < 16) throw new Error("download link secret missing");
  const body = b64url(encoder.encode(JSON.stringify(claims)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(`v1.${body}`)));
  return `v1.${body}.${b64url(sig)}`;
}

export type VerifiedLink =
  | { ok: true; claims: DownloadLinkClaims }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" };

export async function verifyDownloadLink(
  token: string | null,
  secret: string,
  nowS: number = Math.floor(Date.now() / 1000),
): Promise<VerifiedLink> {
  if (!token || secret.length < 16) return { ok: false, reason: "malformed" };
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return { ok: false, reason: "malformed" };
  let sig: Uint8Array;
  try {
    sig = fromB64url(parts[2]);
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(secret),
    sig as Uint8Array<ArrayBuffer>,
    encoder.encode(`v1.${parts[1]}`),
  );
  if (!valid) return { ok: false, reason: "bad_signature" };
  let claims: DownloadLinkClaims;
  try {
    claims = JSON.parse(new TextDecoder().decode(fromB64url(parts[1])));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (
    typeof claims?.k !== "string" || typeof claims.w !== "string" || typeof claims.i !== "string" ||
    typeof claims.m !== "string" || !(claims.a === null || Number.isInteger(claims.a)) ||
    typeof claims.h !== "string" || typeof claims.e !== "number" ||
    !(claims.c === undefined || typeof claims.c === "string")
  ) {
    return { ok: false, reason: "malformed" };
  }
  if (claims.e <= nowS) return { ok: false, reason: "expired" };
  return { ok: true, claims };
}

/** The absolute link for a token. `functionsBase` is `<SUPABASE_URL>/functions/v1/mcp-server`. */
export function downloadLinkUrl(functionsBase: string, token: string): string {
  return `${functionsBase.replace(/\/+$/, "")}/${DOWNLOAD_LINK_PATH}?t=${token}`;
}

/** `attachment; filename="ascii"; filename*=UTF-8''encoded`, safe for any name. */
export function attachmentDisposition(filename: string): string {
  // deno-lint-ignore no-control-regex
  const clean = filename.replace(/[\u0000-\u001f\u007f"\\/]/g, "_").slice(0, 200) || "attachment";
  const ascii = clean.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}
