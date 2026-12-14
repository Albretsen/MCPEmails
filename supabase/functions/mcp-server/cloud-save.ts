// ---------------------------------------------------------------------------
// email_save_to_cloud (MCPE-33): save an attachment, or the whole .eml, into
// the caller's Google Drive or OneDrive, server side.
//
// Why it exists. Every other way to get a file out of a mailbox and into
// cloud storage routes the bytes through the AI host: email_attachment hands
// back base64, the model (or the host's own Drive connector) has to carry it
// on, and hosts differ in whether they can at all. Here the model names the
// file and the destination, the server moves it, and only a link comes back.
// It behaves the same in ChatGPT, Claude and every other client, and it NEVER
// falls back to returning the bytes: with no storage connected the answer is a
// clear error carrying the dashboard link.
//
// What lives here, and what stays in index.ts. This module owns everything
// that does not need the mail readers: the tool definition, argument parsing,
// choosing the connection, refreshing its token, and both uploaders (Drive
// resumable upload, Graph upload session). index.ts supplies the bytes through
// `CloudSaveDeps.readAttachment` / `readOriginal`, which wrap the existing
// two-pass attachment read (pass 1 metadata, pass 2 `select_only_index`) and
// `readOriginalMessage`. Keeping the provider I/O injectable is what lets the
// tests run the whole flow against fakes.
//
// Connections. `cloud_storage_connections` holds one row per (workspace,
// person, provider), written by the dashboard's connect flow
// (apps/web/src/lib/cloud-storage/). The person is the key's creator, else the
// workspace owner, so a teammate's key never writes into somebody else's Drive.
// ---------------------------------------------------------------------------

export const CLOUD_SAVE_TOOL_NAME = "email_save_to_cloud";

export type CloudProvider = "google_drive" | "onedrive";
export const CLOUD_PROVIDERS: readonly CloudProvider[] = ["google_drive", "onedrive"];

const PROVIDER_LABEL: Record<CloudProvider, string> = {
  google_drive: "Google Drive",
  onedrive: "OneDrive",
};

/**
 * Appended to the scope refusal for this tool. `manage:folders` reads as
 * "organize email", which says nothing about Drive, and the readOnly and
 * standard OAuth grants (and many dashboard keys) do not carry it.
 */
export const CLOUD_SAVE_SCOPE_HINT =
  "Nothing was saved. Cloud saves need manage:folders in MCPEmails, separate from drive consent. " +
  "Reconnect the app with Custom and enable Manage folders & labels if offered. Full access is broader. " +
  "Or use Edit access on this key and add manage:folders without changing inbox access. " +
  "Viewers cannot grant this. Resume the original save only after user confirmation. " +
  "Reuse its idempotency_key or set a unique one for the save.";

/** The Microsoft authority for OneDrive: `common` unless overridden. Mirrors apps/web/src/lib/cloud-storage/config.ts. */
export function cloudMicrosoftTenant(override: string | undefined | null): string {
  const t = override?.trim();
  return t ? t : "common";
}

/** The dashboard anchor the connect card lives under. */
export const CLOUD_STORAGE_SETTINGS_PATH = "/dashboard/settings#cloud-storage";

export function cloudStorageSettingsUrl(appUrl: string, provider?: CloudProvider | null): string {
  const url = new URL(CLOUD_STORAGE_SETTINGS_PATH, appUrl);
  url.searchParams.set("cloud_setup", provider ?? "choose");
  return url.toString();
}

// ── Tool definition ─────────────────────────────────────────────────────────

/**
 * The tool, built with index.ts's shared inbox properties so `inbox_id` /
 * `inbox` read exactly as on every other mail tool.
 */
export function buildCloudSaveTool(inboxIdProperty: unknown, inboxProperty: unknown) {
  return {
    name: CLOUD_SAVE_TOOL_NAME,
    title: "Save to Google Drive or OneDrive",
    description:
      "Save one attachment, or the whole email as .eml, into the user's Google Drive or OneDrive. " +
      "The server copies the file; only its link, id, size and sha256 come back. Up to 25 MB. " +
      "Show setup links to the user. Wait for confirmation before resuming the same save.",
    requiredScope: "manage:folders" as const,
    inputSchema: {
      type: "object",
      properties: {
        inbox_id: inboxIdProperty,
        inbox: inboxProperty,
        message_id: {
          type: "string",
          description: "Message id from email_read.",
        },
        attachment_index: {
          type: "integer",
          minimum: 0,
          description: "0-based index in email_read's attachments. Omit both selectors with one attachment.",
        },
        filename: {
          type: "string",
          description: "Attachment filename, if no attachment_index.",
        },
        whole_message: {
          type: "boolean",
          default: false,
          description: "true: save the whole message as .eml.",
        },
        destination: {
          type: "string",
          enum: ["google_drive", "onedrive"],
          description: "Optional when only one is connected.",
        },
        folder: {
          type: "string",
          description: "Folder path such as Invoices/2026, created if missing. Default: drive root.",
        },
        idempotency_key: {
          type: "string",
          description: "Unique per save. Reuse with identical arguments and credential on retries for 24h.",
        },
        save_as: {
          type: "string",
          description: "File name to save as. Default: the attachment's name, or the subject.",
        },
      },
      required: ["message_id"],
      additionalProperties: false,
    },
  };
}

/** Loose at the top level, per mcp-server/CLAUDE.md. */
export const CLOUD_SAVE_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: true,
  properties: {
    saved: { type: "boolean" },
    destination: { type: "string" },
    account_email: { type: ["string", "null"] },
    file_id: { type: "string" },
    web_url: { type: ["string", "null"] },
    name: { type: "string" },
    folder: { type: ["string", "null"] },
    size_bytes: { type: "integer" },
    sha256: { type: "string" },
    mime_type: { type: "string" },
    message_id: { type: "string" },
    inbox_id: { type: "string" },
    attachment_index: { type: ["integer", "null"] },
  },
};

// ── Arguments ───────────────────────────────────────────────────────────────

export interface CloudSaveArgs {
  messageId: string;
  wholeMessage: boolean;
  attachmentIndex: number | null;
  filename: string | null;
  destination: CloudProvider | null;
  folderSegments: string[];
  saveAs: string | null;
  idempotencyKey?: string;
}

export type ParsedCloudSaveArgs =
  | { ok: true; value: CloudSaveArgs }
  | { ok: false; message: string };

const FOLDER_MAX_SEGMENTS = 10;

export function parseCloudSaveArgs(raw: unknown): ParsedCloudSaveArgs {
  const fail = (message: string): ParsedCloudSaveArgs => ({ ok: false, message: `${CLOUD_SAVE_TOOL_NAME}: ${message}` });
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return fail("arguments must be an object with message_id and an inbox.");
  }
  const args = raw as Record<string, unknown>;
  const messageId = typeof args.message_id === "string" ? args.message_id.trim() : "";
  if (!messageId) return fail("message_id is required and must be a non-empty string.");

  let attachmentIndex: number | null = null;
  if (args.attachment_index !== undefined && args.attachment_index !== null) {
    const n = typeof args.attachment_index === "number" ? args.attachment_index : Number(args.attachment_index);
    if (!Number.isInteger(n) || n < 0) return fail("attachment_index must be a non-negative integer.");
    attachmentIndex = n;
  }
  const filename = typeof args.filename === "string" && args.filename.trim() ? args.filename.trim() : null;
  const wholeMessage = args.whole_message === true || args.whole_message === "true";

  let destination: CloudProvider | null = null;
  if (args.destination !== undefined && args.destination !== null && args.destination !== "") {
    const d = String(args.destination).trim().toLowerCase().replace(/[\s-]+/g, "_");
    const normalized = d === "drive" || d === "google" || d === "gdrive" ? "google_drive"
      : d === "one_drive" || d === "microsoft" ? "onedrive" : d;
    if (!CLOUD_PROVIDERS.includes(normalized as CloudProvider)) {
      return fail("destination must be google_drive or onedrive.");
    }
    destination = normalized as CloudProvider;
  }

  let folderSegments: string[] = [];
  if (typeof args.folder === "string" && args.folder.trim()) {
    const parsed = parseFolderPath(args.folder);
    if (!parsed.ok) return fail(parsed.message);
    folderSegments = parsed.segments;
  }

  let saveAs: string | null = null;
  if (typeof args.save_as === "string" && args.save_as.trim()) {
    saveAs = sanitizeFileName(args.save_as);
  }

  return {
    ok: true,
    value: {
      messageId, wholeMessage, attachmentIndex, filename, destination, folderSegments, saveAs,
      idempotencyKey: typeof args.idempotency_key === "string" ? args.idempotency_key : undefined,
    },
  };
}

/**
 * "Invoices/2026" -> ["Invoices", "2026"]. Leading, trailing and doubled
 * slashes are dropped; "." and ".." are refused rather than interpreted.
 */
export function parseFolderPath(folder: string): { ok: true; segments: string[] } | { ok: false; message: string } {
  const segments = folder.replace(/\\/g, "/").split("/").map((s) => s.trim()).filter(Boolean);
  if (segments.some((s) => s === "." || s === "..")) {
    return { ok: false, message: "folder may not contain '.' or '..' segments." };
  }
  if (segments.length > FOLDER_MAX_SEGMENTS) {
    return { ok: false, message: `folder may have at most ${FOLDER_MAX_SEGMENTS} levels.` };
  }
  const cleaned = segments.map((s) => sanitizeFileName(s, "folder"));
  return { ok: true, segments: cleaned };
}

/**
 * A name both Drive and OneDrive accept. OneDrive refuses " * : < > ? / \ |
 * and control characters, and trailing dots or spaces; Drive accepts anything,
 * so one rule serves both and a file keeps the same name wherever it lands.
 */
export function sanitizeFileName(name: string, fallback = "attachment"): string {
  // deno-lint-ignore no-control-regex
  let cleaned = name.replace(/[\u0000-\u001f\u007f"*:<>?/\\|]/g, "_").trim();
  cleaned = cleaned.replace(/[. ]+$/, "");
  if (cleaned.length > 200) {
    const dot = cleaned.lastIndexOf(".");
    const ext = dot > 0 && cleaned.length - dot <= 10 ? cleaned.slice(dot) : "";
    cleaned = cleaned.slice(0, 200 - ext.length) + ext;
  }
  return cleaned || fallback;
}

/** "Re: Invoice 42" -> "Re_ Invoice 42.eml". */
export function emlFileName(subject: string | null): string {
  const base = sanitizeFileName((subject ?? "").replace(/\s+/g, " ").slice(0, 120), "email");
  return /\.eml$/i.test(base) ? base : `${base}.eml`;
}

/** The raw Subject header of an RFC 822 message, unfolded, still encoded. */
export function rawSubjectOf(bytes: Uint8Array): string | null {
  // Headers end at the first blank line; 64 KB is far more than any header block.
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
  const end = head.search(/\r?\n\r?\n/);
  const block = end >= 0 ? head.slice(0, end) : head;
  const unfolded = block.replace(/\r?\n[ \t]+/g, " ");
  const match = /^subject:[ \t]*(.*)$/im.exec(unfolded);
  return match ? match[1].trim() || null : null;
}

// ── Connections ─────────────────────────────────────────────────────────────

export interface CloudConnectionRow {
  id: string;
  workspace_id: string;
  user_id: string;
  provider: CloudProvider;
  account_email: string | null;
  oauth_access_token: string;
  oauth_refresh_token: string;
  oauth_token_expires_at: string | null;
  status: string;
}

export const CLOUD_CONNECTION_COLUMNS =
  "id, workspace_id, user_id, provider, account_email, oauth_access_token, oauth_refresh_token, oauth_token_expires_at, status";

/** Only definitive setup refusals can release a claimed retry key. */
export function cloudSetupBlocked(code: string | null): boolean {
  return code === "cloud_storage_not_connected" || code === "cloud_storage_choose_destination" ||
    code === "cloud_auth_failed" || code === "cloud_storage_unavailable";
}

export type ConnectionChoice =
  | { ok: true; connection: CloudConnectionRow }
  | { ok: false; code: "cloud_storage_not_connected" | "cloud_storage_choose_destination"; message: string };

export function chooseConnection(
  connections: readonly CloudConnectionRow[],
  destination: CloudProvider | null,
  settingsUrl: string,
): ConnectionChoice {
  if (destination) {
    const match = connections.find((c) => c.provider === destination);
    if (match) return { ok: true, connection: match };
    const others = connections.filter((c) => c.status === "active").map((c) => PROVIDER_LABEL[c.provider]);
    return {
      ok: false,
      code: "cloud_storage_not_connected",
      message:
        `${PROVIDER_LABEL[destination]} is not connected for this account, so nothing was saved. ` +
        `The user can connect it in the MCPEmails dashboard: ${settingsUrl}` +
        (others.length ? ` (${others.join(" and ")} is connected. Do not switch destinations without permission.)` : ""),
    };
  }
  if (connections.length === 1) return { ok: true, connection: connections[0] };
  if (connections.length === 0) {
    return {
      ok: false,
      code: "cloud_storage_not_connected",
      message:
        "No Google Drive or OneDrive is connected for this account, so nothing was saved. " +
        `The user can connect one in the MCPEmails dashboard: ${settingsUrl}`,
    };
  }
  return {
    ok: false,
    code: "cloud_storage_choose_destination",
    message: "Nothing was saved. Ask the user which drive to use, then pass destination google_drive or onedrive.",
  };
}

// ── Tokens ──────────────────────────────────────────────────────────────────

export class CloudAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CloudAuthError";
  }
}

export class CloudUploadError extends Error {
  constructor(message: string, readonly status: number | null = null, readonly code = "cloud_upload_failed") {
    super(message);
    this.name = "CloudUploadError";
  }
}

export interface CloudOAuthClient {
  clientId: string | undefined;
  clientSecret: string | undefined;
  /** Microsoft only: the authority tenant ("common" by default). */
  tenant?: string;
}

export interface TokenDeps {
  fetch: typeof fetch;
  decrypt: (ciphertext: string) => Promise<string>;
  encrypt: (plaintext: string) => Promise<string>;
  persist: (id: string, patch: Record<string, unknown>) => Promise<void>;
  /** Mark the row so the dashboard asks for a reconnect. */
  markError: (id: string, message: string) => Promise<void>;
  google: CloudOAuthClient;
  microsoft: CloudOAuthClient;
  nowMs?: () => number;
}

const REFRESH_MARGIN_MS = 2 * 60 * 1000;

/** A usable access token, refreshing (and persisting) it when it is about to expire. */
export async function freshCloudAccessToken(conn: CloudConnectionRow, deps: TokenDeps): Promise<string> {
  const now = deps.nowMs?.() ?? Date.now();
  const expires = conn.oauth_token_expires_at ? Date.parse(conn.oauth_token_expires_at) : 0;
  if (Number.isFinite(expires) && expires > now + REFRESH_MARGIN_MS) {
    return await deps.decrypt(conn.oauth_access_token);
  }
  return await refreshCloudAccessToken(conn, deps);
}

export async function refreshCloudAccessToken(conn: CloudConnectionRow, deps: TokenDeps): Promise<string> {
  const refreshToken = await deps.decrypt(conn.oauth_refresh_token);
  const isGoogle = conn.provider === "google_drive";
  const client = isGoogle ? deps.google : deps.microsoft;
  if (!client.clientId || !client.clientSecret) {
    throw new Error(`${PROVIDER_LABEL[conn.provider]} OAuth client is not configured.`);
  }
  const endpoint = isGoogle
    ? "https://oauth2.googleapis.com/token"
    : `https://login.microsoftonline.com/${client.tenant || "common"}/oauth2/v2.0/token`;
  const body = new URLSearchParams({
    client_id: client.clientId,
    client_secret: client.clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });
  if (!isGoogle) body.set("scope", MICROSOFT_STORAGE_SCOPES.join(" "));
  const resp = await deps.fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const json = await resp.json().catch(() => ({})) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
  };
  if (!resp.ok || !json.access_token) {
    if (json.error === "invalid_grant" || json.error === "interaction_required" || json.error === "unauthorized_client") {
      const message = `${PROVIDER_LABEL[conn.provider]} access was revoked or expired. Reconnect it in the dashboard.`;
      await deps.markError(conn.id, message).catch(() => {});
      throw new CloudAuthError(message);
    }
    throw new Error(`${PROVIDER_LABEL[conn.provider]} token refresh failed: ${json.error ?? resp.status}`);
  }
  const now = deps.nowMs?.() ?? Date.now();
  const expiresAt = new Date(now + (json.expires_in ?? 3600) * 1000).toISOString();
  const patch: Record<string, unknown> = {
    oauth_access_token: await deps.encrypt(json.access_token),
    oauth_token_expires_at: expiresAt,
    status: "active",
    last_error: null,
  };
  // Microsoft rotates the refresh token on every refresh; keep the new one.
  if (json.refresh_token) patch.oauth_refresh_token = await deps.encrypt(json.refresh_token);
  // Awaited: losing a rotated Microsoft refresh token breaks the next call.
  await deps.persist(conn.id, patch);
  conn.oauth_access_token = patch.oauth_access_token as string;
  conn.oauth_token_expires_at = expiresAt;
  if (patch.oauth_refresh_token) conn.oauth_refresh_token = patch.oauth_refresh_token as string;
  return json.access_token;
}

/** Requested at connect time and on every Microsoft refresh. */
export const MICROSOFT_STORAGE_SCOPES = ["Files.ReadWrite", "User.Read", "offline_access"] as const;

// ── Uploads ─────────────────────────────────────────────────────────────────

export interface UploadInput {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  folderSegments: string[];
}

export interface UploadedFile {
  id: string;
  name: string;
  webUrl: string | null;
  sizeBytes: number;
}

/** Drive resumable chunk: a multiple of 256 KiB, as Drive requires. */
export const DRIVE_CHUNK_BYTES = 32 * 256 * 1024; // 8 MiB
/** Graph upload-session chunk: a multiple of 320 KiB, as Graph requires. */
export const GRAPH_CHUNK_BYTES = 16 * 320 * 1024; // 5 MiB
/** Graph's simple PUT accepts up to 4 MB; above that an upload session is required. */
export const GRAPH_SIMPLE_UPLOAD_MAX = 4 * 1024 * 1024;

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const GRAPH = "https://graph.microsoft.com/v1.0";
const DRIVE_FOLDER_MIME = "application/vnd.google-apps.folder";

async function errorText(resp: Response): Promise<string> {
  const text = await resp.text().catch(() => "");
  try {
    const json = JSON.parse(text) as { error?: { message?: string; code?: string } | string };
    if (typeof json.error === "string") return json.error;
    if (json.error?.message) return json.error.message;
  } catch { /* not JSON */ }
  return text.slice(0, 300) || resp.statusText || String(resp.status);
}

async function uploadFailure(resp: Response, label: string): Promise<CloudUploadError> {
  const detail = await errorText(resp);
  if (resp.status === 401) return new CloudUploadError(`${label} rejected the stored access (401).`, 401, "cloud_auth_failed");
  // A work account on a Microsoft 365 plan without SharePoint has no OneDrive.
  if (/does not have a SPO license|SPO license/i.test(detail)) {
    return new CloudUploadError(
      `${label} is not available for this Microsoft account (its Microsoft 365 plan includes no OneDrive). ` +
        "Connect a personal Microsoft account or one whose plan includes OneDrive.",
      resp.status,
      "cloud_storage_unavailable",
    );
  }
  if (resp.status === 507 || /quota|storage.*full|insufficientStorage/i.test(detail)) {
    return new CloudUploadError(`${label} is full: ${detail}`, resp.status, "cloud_storage_full");
  }
  return new CloudUploadError(`${label} upload failed (${resp.status}): ${detail}`, resp.status);
}

function driveQuote(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

/**
 * The id of `segments` under the drive root, creating what is missing.
 * With drive.file the app only sees folders it created itself, so a folder the
 * user made by hand with the same name is not found and a new one is made
 * beside it. That is the price of the non-sensitive scope.
 */
export async function ensureDriveFolder(fetchFn: typeof fetch, token: string, segments: string[]): Promise<string> {
  let parent = "root";
  for (const segment of segments) {
    const q = `mimeType='${DRIVE_FOLDER_MIME}' and name='${driveQuote(segment)}' and '${parent}' in parents and trashed=false`;
    const list = await fetchFn(`${DRIVE_API}/files?${new URLSearchParams({ q, fields: "files(id,name)", pageSize: "1", spaces: "drive" })}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!list.ok) throw await uploadFailure(list, "Google Drive");
    const found = (await list.json() as { files?: { id: string }[] }).files?.[0];
    if (found) {
      parent = found.id;
      continue;
    }
    const created = await fetchFn(`${DRIVE_API}/files?fields=id`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ name: segment, mimeType: DRIVE_FOLDER_MIME, parents: [parent] }),
    });
    if (!created.ok) throw await uploadFailure(created, "Google Drive");
    parent = (await created.json() as { id: string }).id;
  }
  return parent;
}

/**
 * Drive resumable upload: one session, then the bytes in 8 MiB chunks. A file
 * at or under one chunk is a single PUT. Each intermediate chunk answers 308.
 */
export async function uploadToDrive(fetchFn: typeof fetch, token: string, input: UploadInput): Promise<UploadedFile> {
  const parent = input.folderSegments.length ? await ensureDriveFolder(fetchFn, token, input.folderSegments) : null;
  const fields = "id,name,size,webViewLink";
  const start = await fetchFn(`${DRIVE_UPLOAD}?uploadType=resumable&fields=${fields}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": input.mimeType,
      "X-Upload-Content-Length": String(input.bytes.length),
    },
    body: JSON.stringify({ name: input.name, mimeType: input.mimeType, ...(parent ? { parents: [parent] } : {}) }),
  });
  if (!start.ok) throw await uploadFailure(start, "Google Drive");
  await start.body?.cancel().catch(() => {});
  const session = start.headers.get("location");
  if (!session) throw new CloudUploadError("Google Drive did not return an upload session.");

  const total = input.bytes.length;
  let offset = 0;
  // A zero-byte file is one empty PUT.
  do {
    const end = Math.min(offset + DRIVE_CHUNK_BYTES, total);
    const chunk = input.bytes.subarray(offset, end);
    const range = total === 0 ? "bytes */0" : `bytes ${offset}-${end - 1}/${total}`;
    const put = await fetchFn(session, {
      method: "PUT",
      headers: { "Content-Length": String(chunk.length), "Content-Range": range },
      body: chunk as unknown as BodyInit,
    });
    if (put.status === 308) {
      await put.body?.cancel().catch(() => {});
      // Drive says how much it holds; continue from there.
      const held = put.headers.get("range");
      const last = held ? Number(held.split("-")[1]) : end - 1;
      offset = Number.isFinite(last) ? last + 1 : end;
      continue;
    }
    if (!put.ok) throw await uploadFailure(put, "Google Drive");
    const file = await put.json() as { id: string; name: string; size?: string; webViewLink?: string };
    return {
      id: file.id,
      name: file.name,
      webUrl: file.webViewLink ?? `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`,
      sizeBytes: file.size !== undefined ? Number(file.size) : total,
    };
  } while (offset < total);
  throw new CloudUploadError("Google Drive did not confirm the upload.");
}

function graphItemPath(segments: string[], name: string): string {
  return [...segments, name].map(encodeURIComponent).join("/");
}

/**
 * OneDrive: a simple PUT up to 4 MB, an upload session above that (chunks of
 * 5 MiB, a multiple of the 320 KiB Graph requires). Missing folders on the
 * path are created by Graph itself. A name already taken gets Graph's own
 * " 1" suffix rather than overwriting anything.
 */
export async function uploadToOneDrive(fetchFn: typeof fetch, token: string, input: UploadInput): Promise<UploadedFile> {
  const path = graphItemPath(input.folderSegments, input.name);
  const total = input.bytes.length;
  type DriveItem = { id: string; name: string; size?: number; webUrl?: string };
  const toFile = (item: DriveItem): UploadedFile => ({
    id: item.id,
    name: item.name,
    webUrl: item.webUrl ?? null,
    sizeBytes: typeof item.size === "number" ? item.size : total,
  });

  if (total <= GRAPH_SIMPLE_UPLOAD_MAX) {
    const put = await fetchFn(`${GRAPH}/me/drive/root:/${path}:/content?@microsoft.graph.conflictBehavior=rename`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": input.mimeType },
      body: input.bytes as unknown as BodyInit,
    });
    if (!put.ok) throw await uploadFailure(put, "OneDrive");
    return toFile(await put.json() as DriveItem);
  }

  const created = await fetchFn(`${GRAPH}/me/drive/root:/${path}:/createUploadSession`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ item: { "@microsoft.graph.conflictBehavior": "rename" } }),
  });
  if (!created.ok) throw await uploadFailure(created, "OneDrive");
  const uploadUrl = (await created.json() as { uploadUrl?: string }).uploadUrl;
  if (!uploadUrl) throw new CloudUploadError("OneDrive did not return an upload session.");

  let offset = 0;
  while (offset < total) {
    const end = Math.min(offset + GRAPH_CHUNK_BYTES, total);
    const chunk = input.bytes.subarray(offset, end);
    // The upload URL is pre-authorised; Graph refuses a bearer token on it.
    const put = await fetchFn(uploadUrl, {
      method: "PUT",
      headers: { "Content-Length": String(chunk.length), "Content-Range": `bytes ${offset}-${end - 1}/${total}` },
      body: chunk as unknown as BodyInit,
    });
    if (put.status === 202) {
      const next = (await put.json().catch(() => ({})) as { nextExpectedRanges?: string[] }).nextExpectedRanges?.[0];
      const resume = next ? Number(next.split("-")[0]) : end;
      offset = Number.isFinite(resume) ? resume : end;
      continue;
    }
    if (!put.ok) {
      const failure = await uploadFailure(put, "OneDrive");
      await fetchFn(uploadUrl, { method: "DELETE" }).catch(() => {});
      throw failure;
    }
    return toFile(await put.json() as DriveItem);
  }
  throw new CloudUploadError("OneDrive did not confirm the upload.");
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as unknown as BufferSource);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ── The tool ────────────────────────────────────────────────────────────────

export interface SourceFile {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
  attachmentIndex: number | null;
}

/**
 * Raised by the deps' readers for an outcome that should reach the caller as
 * a tool error with this exact text and code (selector problems, too large,
 * message not found, the inbox's own auth failure).
 */
export class SourceReadError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "SourceReadError";
  }
}

export interface CloudSaveDeps extends TokenDeps {
  appUrl: string;
  /** The caller's connections (active ones; errored ones are reported separately). */
  loadConnections: () => Promise<CloudConnectionRow[]>;
  readAttachment: (messageId: string, selector: { attachment_index: number | null; filename: string | null }) => Promise<SourceFile>;
  readOriginal: (messageId: string) => Promise<SourceFile>;
  touch?: (id: string) => Promise<void>;
  inboxId: string;
}

export interface CloudSaveOutcome {
  result: { content: { type: string; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean; _meta?: Record<string, unknown> };
  logStatus: "success" | "error";
  logErrorCode: string | null;
}

function failure(text: string, code: string, meta: Record<string, unknown> = {}): CloudSaveOutcome {
  return {
    result: { content: [{ type: "text", text }], isError: true, _meta: { error_code: code, ...meta } },
    logStatus: "error",
    logErrorCode: code,
  };
}

/**
 * The whole call after the inbox is resolved: pick the connection (before any
 * mail is read, so a missing connection costs nothing), read the file, upload,
 * answer with the link. Never returns file bytes.
 */
export async function runCloudSave(args: CloudSaveArgs, deps: CloudSaveDeps): Promise<CloudSaveOutcome> {
  const all = await deps.loadConnections();
  const settingsUrl = cloudStorageSettingsUrl(deps.appUrl, args.destination);
  const choice = chooseConnection(all, args.destination, settingsUrl);
  // Setup links carry only a provider hint. The chat retains the original arguments.
  const resume = (message: string, code: string, url?: string) => {
    const key = args.idempotencyKey ?? crypto.randomUUID();
    const instruction = args.idempotencyKey ? "reuse the same idempotency_key" : `use idempotency_key "${key}"`;
    return failure(
      message + (url ? "\nShow the link to the user. Use the same MCPEmails account and workspace as this connection." : "") +
        "\nWait for the user to confirm the destination and save. Then repeat the original inbox, message, " +
        `attachment or whole message, folder and name with the confirmed destination and ${instruction}. Stop on success.`,
      code, { ...(url ? { connect_url: url } : {}), idempotency_key: key },
    );
  };
  if (!choice.ok) {
    return resume(choice.message, choice.code, choice.code === "cloud_storage_not_connected" ? settingsUrl : undefined);
  }
  const conn = choice.connection;
  const label = PROVIDER_LABEL[conn.provider];
  const connectUrl = cloudStorageSettingsUrl(deps.appUrl, conn.provider);
  const reconnect = () => resume(
    `Nothing was saved. Reconnect ${label} and allow file access here: ${connectUrl}`,
    "cloud_auth_failed", connectUrl,
  );
  if (conn.status === "error") return reconnect();

  let source: SourceFile;
  try {
    source = args.wholeMessage
      ? await deps.readOriginal(args.messageId)
      : await deps.readAttachment(args.messageId, { attachment_index: args.attachmentIndex, filename: args.filename });
  } catch (err) {
    if (err instanceof SourceReadError) return failure(err.message, err.code);
    throw err;
  }

  const name = args.saveAs ?? sanitizeFileName(source.filename);
  const input: UploadInput = { name, mimeType: source.mimeType || "application/octet-stream", bytes: source.bytes, folderSegments: args.folderSegments };
  const upload = conn.provider === "google_drive" ? uploadToDrive : uploadToOneDrive;

  let uploaded: UploadedFile;
  try {
    let token = await freshCloudAccessToken(conn, deps);
    try {
      uploaded = await upload(deps.fetch, token, input);
    } catch (err) {
      // One retry with a forced refresh: a token revoked or rotated since it
      // was stored answers 401 even though its expiry looks fine.
      if (!(err instanceof CloudUploadError) || err.status !== 401) throw err;
      token = await refreshCloudAccessToken(conn, deps);
      uploaded = await upload(deps.fetch, token, input);
    }
  } catch (err) {
    if (err instanceof CloudAuthError) {
      return reconnect();
    }
    if (err instanceof CloudUploadError) {
      if (err.code === "cloud_auth_failed") {
        await deps.markError(conn.id, `${label} refused the stored access. Reconnect it in the dashboard.`).catch(() => {});
        return reconnect();
      }
      if (err.code === "cloud_storage_unavailable") {
        // A Microsoft account without OneDrive needs the account picker again.
        await deps.markError(conn.id, err.message).catch(() => {});
        return resume(`Nothing was saved. ${err.message} Manage the connection here: ${connectUrl}`, err.code, connectUrl);
      }
      if (err.code === "cloud_storage_full") return failure(err.message, err.code);
    }
    return failure(`Could not verify the save. Check ${label} before attempting another copy. Do not retry automatically.`, "cloud_upload_failed");
  }

  if (uploaded.sizeBytes !== source.bytes.length) {
    return failure(
      `${label} stored ${uploaded.sizeBytes} bytes of a ${source.bytes.length}-byte file (file id ${uploaded.id}). ` +
        "The copy is incomplete. Check the file before attempting another save.",
      "cloud_upload_incomplete",
    );
  }

  await deps.touch?.(conn.id).catch(() => {});
  const folder = args.folderSegments.length ? args.folderSegments.join("/") : null;
  const structured = {
    saved: true,
    destination: conn.provider,
    account_email: conn.account_email,
    file_id: uploaded.id,
    web_url: uploaded.webUrl,
    name: uploaded.name,
    folder,
    size_bytes: uploaded.sizeBytes,
    sha256: await sha256Hex(source.bytes),
    mime_type: input.mimeType,
    message_id: args.messageId,
    inbox_id: deps.inboxId,
    attachment_index: source.attachmentIndex,
  };
  return {
    result: { content: [{ type: "text", text: JSON.stringify(structured) }], structuredContent: structured, isError: false },
    logStatus: "success",
    logErrorCode: null,
  };
}
