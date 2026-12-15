// ---------------------------------------------------------------------------
// files-downloads.ts - the download half of the MCP files extension
// (`io.modelcontextprotocol/files`, MCPE-32, 2026-12-06).
//
// When a tools/call of revision 2026-07-28 declares the extension's `download`
// capability in `params._meta`, a file the tool returns does not travel inline.
// The bytes go to the private `attachment-downloads` bucket, and the result
// carries one target in `_meta["io.modelcontextprotocol/files"].downloads`:
// `{ name, mimeType, size, digest, url, credentials: "omit" }`. The host (Claude,
// for a connector added from the Directory) fetches the URL itself; neither the
// bytes nor the URL reach the model.
//
// Rules from https://claude.com/docs/connectors/building/files kept here:
//   * the URL carries its own authorization (a Supabase signed URL, one file,
//     about an hour) and `credentials` is "omit";
//   * `digest` is the SHA-256 of the whole file, base64url without padding;
//   * the URL is not repeated anywhere else in the result (download-content-
//     blocks.ts#deliverDownload writes it in the target only);
//   * the file is ready before it is listed and never changes while the URL
//     is valid: each download is a new object under a random name;
//   * Range (206), a strong ETag, no redirect and no compression are the
//     storage's to serve; checked against staging Storage 2026-12-06.
//
// Objects are removed opportunistically when the workspace issues its next
// download (anything older than DOWNLOAD_OBJECT_TTL_MS), like upload slots.
// ---------------------------------------------------------------------------

import type { FilesDownloadTarget } from "./download-content-blocks.ts";

/** The private bucket. Created by migration 20261206120000_attachment_downloads. */
export const DOWNLOAD_BUCKET = "attachment-downloads";

/** How long a signed download URL works: "about an hour". */
export const DOWNLOAD_URL_TTL_S = 60 * 60;

/** Objects outlive their URL by an hour, then go at the next purge. */
export const DOWNLOAD_OBJECT_TTL_MS = 2 * 60 * 60 * 1000;

export interface DownloadStore {
  put(path: string, bytes: Uint8Array, mimeType: string): Promise<void>;
  /** A signed GET URL (absolute https) for `path`, valid `ttlS` seconds. */
  sign(path: string, ttlS: number): Promise<string>;
  /** Object paths under `prefix` created before `before` (ISO), at most `limit`. */
  listOlderThan(prefix: string, before: string, limit: number): Promise<string[]>;
  remove(paths: string[]): Promise<void>;
}

export class DownloadTargetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DownloadTargetError";
  }
}

/** SHA-256 of `bytes`, base64url with no padding (the extension's digest format). */
export async function sha256Base64Url(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));
  let binary = "";
  for (const b of digest) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A file name with no folders and no control characters, as the target's `name`. */
export function downloadFileName(raw: string, fallback = "file"): string {
  const base = (raw.split(/[\\/]/).pop() ?? "")
    // deno-lint-ignore no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
  return (base === "" || base === "." || base === "..") ? fallback : base.slice(0, 255);
}

/**
 * Stores the bytes under a new random name and returns the target. Throws
 * DownloadTargetError when storage refuses; the caller then answers the way it
 * would without the extension.
 */
export async function issueDownloadTarget(
  store: DownloadStore,
  input: { workspaceId: string; filename: string; mimeType: string; bytes: Uint8Array; now?: Date },
): Promise<FilesDownloadTarget> {
  const now = input.now ?? new Date();
  const path = `${input.workspaceId}/${crypto.randomUUID()}`;
  // Best effort, never in the way of the download.
  try {
    const stale = await store.listOlderThan(
      `${input.workspaceId}`,
      new Date(now.getTime() - DOWNLOAD_OBJECT_TTL_MS).toISOString(),
      50,
    );
    if (stale.length > 0) await store.remove(stale);
  } catch {
    // ignored
  }
  const mimeType = input.mimeType || "application/octet-stream";
  await store.put(path, input.bytes, mimeType);
  const url = await store.sign(path, DOWNLOAD_URL_TTL_S);
  return {
    name: downloadFileName(input.filename),
    mimeType,
    size: input.bytes.length,
    digest: { algorithm: "sha-256", value: await sha256Base64Url(input.bytes) },
    url,
    credentials: "omit",
  };
}

// deno-lint-ignore no-explicit-any
type AnyClient = any;

export function supabaseDownloadStore(client: AnyClient, supabaseUrl: string, publish: (url: string, path: string) => string = url => url): DownloadStore {
  const bucket = () => client.storage.from(DOWNLOAD_BUCKET);
  const base = supabaseUrl.replace(/\/+$/, "");
  return {
    async put(path, bytes, mimeType) {
      const { error } = await bucket().upload(path, bytes, { contentType: mimeType, upsert: false });
      if (error) throw new DownloadTargetError("storage refused the file");
    },
    async sign(path, ttlS) {
      const { data, error } = await bucket().createSignedUrl(path, ttlS);
      if (error || typeof data?.signedUrl !== "string") throw new DownloadTargetError("storage could not sign the file");
      const signed: string = data.signedUrl;
      return publish(signed.startsWith("http") ? signed : `${base}/storage/v1${signed}`, "sign/attachment-downloads/" + path);
    },
    async listOlderThan(prefix, before, limit) {
      const { data, error } = await bucket().list(prefix, { limit, sortBy: { column: "created_at", order: "asc" } });
      if (error || !Array.isArray(data)) return [];
      return (data as { name: string; created_at?: string | null }[])
        .filter((o) => typeof o.created_at === "string" && o.created_at < before)
        .map((o) => `${prefix}/${o.name}`);
    },
    async remove(paths) {
      if (paths.length > 0) await bucket().remove(paths);
    },
  };
}
