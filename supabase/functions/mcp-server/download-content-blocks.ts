// ---------------------------------------------------------------------------
// Content blocks for the dedicated-download paths (email_attachment,
// email_original).
//
// An EmbeddedResource carrying `blob` does not survive the trip to the model.
// Verified in production on a single message holding both a .txt and a .pdf,
// each downloaded by filename: the `text` resource arrived intact, while the
// `blob` resource reached the client with `text` undefined, `blob` undefined and
// `_meta` materialised as null. That shape matches no branch of the content
// union, so the client rejected the WHOLE tool result with -32602, and a
// successful download surfaced to the agent as a malformed-arguments error.
//
// Both layers we own were excluded by elimination: the Vercel proxy is a
// byte-transparent `await upstream.text()` passthrough, and this server's text
// and blob branches were structurally identical apart from the field name. The
// re-serialisation that knows `uri`/`name`/`mimeType`/`text` but not `blob` is
// above us, and we cannot fix it.
//
// So we stop depending on a blob resource surviving. `image` and `audio` are
// first-class members of the content union and are unaffected. `text/*` is
// proven working in production. Everything else now ships its bytes ONLY in the
// JSON payload (structuredContent plus the text block mirroring it), which is
// where email_attachment has ALWAYS also put them, so on that path this deletes
// a duplicate rather than the data. email_original carried no such mirror, so
// one is added there.
//
// The single rule this module exists to enforce: no block it returns ever
// carries a `blob` key. Building every download's blocks here, rather than at
// each handler, is what makes that rule checkable in one place.
// ---------------------------------------------------------------------------

/** Decode standard base64 to a UTF-8 string, replacing undecodable bytes. */
export function base64ToUtf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

export interface DownloadPayload {
  /** Synthetic identifier for the file. Every component of it is also a field of `meta`. */
  uri: string;
  filename: string;
  mimeType: string;
  /** Standard base64 of the file's bytes. Must also be present on `meta` as `data`. */
  data: string;
  /** The URI path without scheme or file name (`inbox/<id>/message/<id>/attachment/1`), for openAiFileUri. */
  uriPath?: string;
}

/**
 * Build the `content` array for a dedicated download.
 *
 * `meta` is the same object the caller returns as `structuredContent`; it is
 * mirrored into a text block because many MCP clients expose only `content` and
 * `structuredContent`, and a metadata-only result makes a download unusable.
 * `meta.data` is what actually carries the bytes for binary files, so callers
 * MUST put the base64 there.
 */
export function downloadContentBlocks(
  payload: DownloadPayload,
  meta: Record<string, unknown>,
): Record<string, unknown>[] {
  // Mirrors structuredContent. For binary payloads this is the whole result.
  const mirror: Record<string, unknown> = { type: "text", text: JSON.stringify(meta) };
  const mt = payload.mimeType.toLowerCase();

  if (mt.startsWith("image/")) {
    return [{ type: "image", data: payload.data, mimeType: payload.mimeType }, mirror];
  }
  if (mt.startsWith("audio/")) {
    return [{ type: "audio", data: payload.data, mimeType: payload.mimeType }, mirror];
  }
  if (mt.startsWith("text/")) {
    return [
      {
        type: "resource",
        resource: {
          uri: payload.uri,
          name: payload.filename,
          mimeType: payload.mimeType,
          text: base64ToUtf8(payload.data),
        },
      },
      mirror,
    ];
  }

  // Binary (application/*, message/rfc822, font/*, video/*, and so on).
  // Deliberately no resource block: a `blob` one is dropped in transit and takes
  // the entire result down with it, and there is nothing to put in a `text` one
  // that would not corrupt the bytes. `meta.data` holds the same base64 the blob
  // would have, so the mirror block is a complete, self-sufficient result.
  return [mirror];
}

/**
 * True when a payload this large must not be inlined as base64 into the JSON
 * result. The comparison is exclusive at the boundary: a payload of exactly
 * `maxBytes` is still returned, matching how every other size ceiling in the
 * download paths is applied.
 */
export function exceedsInlineBudget(sizeBytes: number, maxBytes: number): boolean {
  return sizeBytes > maxBytes;
}

// ---------------------------------------------------------------------------
// Per-host delivery (MCPE-32, 2026-12-06)
//
// `downloadContentBlocks` above is the legacy shape, and it stays exactly what
// the web client (client-api) and any caller outside an MCP tools/call gets:
// they read `structuredContent.data`. On the MCP path the handler passes a
// `FileDelivery` instead, which picks one copy of the bytes per host:
//
//   files download  The call declared `io.modelcontextprotocol/files`
//                   download (Claude, through a Directory listing): the bytes
//                   go to private storage and the result carries a signed
//                   target in `_meta`, never inline. See files-downloads.ts.
//   blob            Hosts proven to turn a `resource.blob` into a real file
//                   (ChatGPT: "Allow file materialization", byte exact).
//                   The base64 lives ONLY in the blob: a model that retyped
//                   base64 from the JSON corrupted it (188 of 193 bytes,
//                   2026-12-06).
//   image / audio   First-class content blocks every host reads. For the blob
//                   hosts the block is the one copy (JSON metadata only);
//                   every other client keeps `data` in the JSON as before.
//   otherwise       As before: base64 in `data` (structuredContent + mirror).
//                   Claude's connector layer once dropped `blob` and failed
//                   the whole result with -32602 (2026-08-30); a staging
//                   re-test on 2026-12-06 got the blob through, so Claude is a
//                   blob host now. Unverified clients stay on this shape.
//
// The rule at the top of this file still holds for every host that is not in
// the blob set: no block built for it carries a `blob` key.
// ---------------------------------------------------------------------------

/** Which client family a download is answered for. */
/** "listed": a client on the per-client allowlist (client-session.ts#FILE_CLIENT_ALLOWLIST). */
export type DownloadHost = "openai" | "claude" | "listed" | "other";

export interface FileDelivery {
  host: DownloadHost;
  /** Binary files travel as `resource.blob`, base64 nowhere else. */
  blob: boolean;
  /** Experiment switch: also keep `data` in the JSON when a typed block carries the bytes. */
  keepJsonData?: boolean;
  /** A listed client's own inline ceiling (client-session.ts); other hosts use inlineMaxBytesFor. */
  inlineMaxBytes?: number;
  /**
   * The request speaks 2025-06-18 or later, where `resource_link` is a content
   * block type. Only then does a base64 client also get a link block for a large file.
   */
  resourceLinks?: boolean;
}

/** One `io.modelcontextprotocol/files` download target (files-downloads.ts). */
export interface FilesDownloadTarget {
  name: string;
  mimeType: string;
  size: number;
  digest: { algorithm: "sha-256"; value: string };
  url: string;
  credentials: "omit";
}

export const FILES_META_KEY = "io.modelcontextprotocol/files";

/** A signed link for the person, for a file too large to inline for its host. */
export interface DownloadLink {
  url: string;
  expiresAt: string;
  size: number;
  limit: number;
}

/**
 * The largest file ChatGPT takes inline (2026-12-06, staging): a 999,837-byte
 * PDF as a blob materialised byte exact; a 1,998,839-byte one ended the chat
 * with "You've reached the maximum length for this conversation", as a
 * 4,500,840-byte one did. Base64 in the JSON would hit the same wall, so above
 * this an OpenAI client gets a link instead. MCP_OPENAI_INLINE_MAX_BYTES
 * overrides it.
 */
export const OPENAI_INLINE_MAX_BYTES = 1_000_000;

export function openAiInlineMaxBytes(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : OPENAI_INLINE_MAX_BYTES;
}

/**
 * Claude's inline ceiling, measured on staging. claude.ai saves a blob to its
 * sandbox as a file ("Binary content ... saved to /tmp/claude-tool-results"),
 * so no base64 enters the conversation: 1,998,839 and 4,500,840 bytes
 * (2026-12-07, owner) and 10,485,739 bytes (2026-12-07, sha256 3d76e1bf...)
 * arrived byte exact, in claude.ai and in Claude Code alike. Above the largest
 * size proven, Claude gets a link (claude.ai can fetch it only once Anthropic
 * approves the file host; Claude Code fetches it with curl).
 * MCP_CLAUDE_INLINE_MAX_BYTES overrides it.
 */
export const CLAUDE_INLINE_MAX_BYTES = 10_500_000;

/** The inline ceiling for a host, or null when the host has none (legacy clients). */
export function inlineMaxBytesFor(
  host: DownloadHost,
  env: { get(name: string): string | undefined },
): number | null {
  const read = (name: string, fallback: number) => {
    const n = Number(env.get(name));
    return Number.isInteger(n) && n > 0 ? n : fallback;
  };
  if (host === "openai") return read("MCP_OPENAI_INLINE_MAX_BYTES", OPENAI_INLINE_MAX_BYTES);
  if (host === "claude") return read("MCP_CLAUDE_INLINE_MAX_BYTES", CLAUDE_INLINE_MAX_BYTES);
  return null;
}

/**
 * Both hosts proven to take a blob: ChatGPT materialises it as a file, and
 * Claude received one intact on staging on 2026-12-06 (owner re-test), so the
 * 2026-08-30 stripping is gone.
 */
export const DEFAULT_BLOB_HOSTS: readonly DownloadHost[] = ["openai", "claude", "listed"];

/**
 * The last path segment of a download's resource URI. ChatGPT names the file it
 * materialises after this segment, verbatim: `encodeURIComponent` gave it
 * `T7%20test%20invoice.pdf` (2026-12-06). So the segment is the filename
 * itself, with only what would break the path or the URI removed: `/` and `\`
 * (folders), `?` and `#` (query, fragment), `%` (an escape) and control
 * characters. Spaces and non-ASCII letters stay. MCP_DOWNLOAD_URI_NAME=encoded
 * restores the old encoding.
 */
export function downloadUriName(filename: string, style: string | undefined = undefined): string {
  if (style !== "plain" && style !== "neutral") return encodeURIComponent(filename);
  if (style === "neutral") {
    // Experiment: a segment that carries no name, to tell whether a host names
    // the file after the URI or after `name`.
    const ext = /\.([A-Za-z0-9]{1,8})$/.exec(filename)?.[1];
    return ext ? `attachment.${ext}` : "attachment";
  }
  // deno-lint-ignore no-control-regex
  const cleaned = filename.replace(/[\u0000-\u001f\u007f/\\?#%]/g, "_").trim();
  return cleaned === "" || cleaned === "." || cleaned === ".." ? "file" : cleaned;
}

const ASCII_FOLDS: Record<string, string> = {
  "Æ": "AE", "æ": "ae", "Ø": "O", "ø": "o", "Œ": "OE", "œ": "oe", "ß": "ss", "Þ": "Th", "þ": "th",
  "Ð": "D", "ð": "d", "Ł": "L", "ł": "l", "Đ": "D", "đ": "d", "ı": "i",
  "–": "-", "—": "-", "‐": "-", "‑": "-", "‘": "'", "’": "'", "“": "'", "”": "'", "…": "...",
};

/**
 * The file name as ChatGPT will write it. ChatGPT names a materialised file
 * after the last segment of the resource URI as its URL parser leaves it, and
 * ignores `name` and `title` (2026-12-06: a URI ending in `attachment.pdf`
 * gave `attachment.pdf` for a file named `Fakturå mars 2026 – Ærø.pdf`). A
 * hierarchical URI percent-encodes spaces and non-ASCII and ChatGPT keeps the
 * escapes (`T7%20test%20invoice.pdf`), so the name is folded to printable
 * ASCII (å to a, Æ to AE, an en dash to -) and the URI is opaque
 * (`mcpemails:inbox/...`), whose path keeps spaces.
 */
export function asciiFileName(filename: string): string {
  const folded = [...filename.normalize("NFKD")]
    .map((ch) => ASCII_FOLDS[ch] ?? ch)
    .join("")
    .replace(/[̀-ͯ]/g, "")
    // deno-lint-ignore no-control-regex
    .replace(/[^\x20-\x7e]/g, "_")
    .replace(/[/\\?#%]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return folded === "" || folded === "." || folded === ".." ? "file" : folded;
}

/** The resource URI handed to ChatGPT: opaque, ending in the folded file name. */
export function openAiFileUri(uriPath: string, filename: string): string {
  return `mcpemails:${uriPath.replace(/^\/+/, "")}/${asciiFileName(filename)}`;
}

/**
 * The hosts that get binary files as `resource.blob`, from
 * MCP_DOWNLOAD_BLOB_HOSTS (comma-separated `openai`, `claude`, `other`).
 * Unset or empty means DEFAULT_BLOB_HOSTS; `none` turns blobs off everywhere.
 */
export function blobHostsFromEnv(raw: string | undefined): ReadonlySet<DownloadHost> {
  if (raw === undefined || raw.trim() === "") return new Set<DownloadHost>(DEFAULT_BLOB_HOSTS);
  const out = new Set<DownloadHost>();
  for (const part of raw.split(",")) {
    const v = part.trim().toLowerCase();
    if (v === "openai" || v === "claude" || v === "listed" || v === "other") out.add(v);
  }
  return out;
}

/**
 * The client family for a download, from whether the key is an OpenAI one, the
 * client name it announced (initialize clientInfo, or the 2026-07-28 `_meta`
 * clientInfo) and the key's own name (`OAuth: Claude` from our issuer).
 */
export function downloadHostFor(
  input: { clientHost: "openai" | "claude" | "listed" | null; keyName: string | null | undefined },
): DownloadHost {
  // The request's own client, from the allowlist (client-session.ts).
  if (input.clientHost) return input.clientHost;
  // An OAuth grant our token endpoint issued to ChatGPT or Claude: that token
  // is the connector's own, so its name names the host even without a session.
  const keyName = (input.keyName ?? "").trim();
  if (/^OAuth: chatgpt(\.com)?( \(\d+\))?$/i.test(keyName)) return "openai";
  if (/^OAuth: (claude(\.ai)?|anthropic)( \(\d+\))?$/i.test(keyName)) return "claude";
  return "other";
}

function isValidUtf8(b64: string): boolean {
  try {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export interface DeliveredDownload {
  content: Record<string, unknown>[];
  structuredContent: Record<string, unknown>;
  _meta?: Record<string, unknown>;
}

/**
 * The result body of a download for one host. `meta` holds the base64 as
 * `data` (the legacy contract); it is removed wherever another block carries
 * the bytes, and a `delivery` field says where they went, so a model does not
 * go looking for base64 that is not there.
 */
export function deliverDownload(
  payload: DownloadPayload,
  meta: Record<string, unknown>,
  delivery: FileDelivery,
  target: FilesDownloadTarget | null = null,
  link: DownloadLink | null = null,
  /**
   * For a client that keeps base64: a live link to the same file, appended as
   * a `resource_link` block. The JSON and every other block stay as they were.
   */
  resourceLink: DownloadLink | null = null,
): DeliveredDownload {
  // A client that keeps base64 (MCPE-37): a large file's live link is added as
  // JSON fields every client tolerates, `download_url` and `download_expires_at`,
  // beside the unchanged ones (the text mirror is rewritten to match). A
  // `resource_link` block is added only for clients known to take one.
  const withLink = (out: DeliveredDownload): DeliveredDownload => {
    if (!resourceLink || delivery.blob) return out;
    const oldMirror = JSON.stringify(out.structuredContent);
    const body = { ...out.structuredContent, download_url: resourceLink.url, download_expires_at: resourceLink.expiresAt };
    const content = out.content.map((b) =>
      b["type"] === "text" && b["text"] === oldMirror ? { type: "text", text: JSON.stringify(body) } : b
    );
    if (delivery.resourceLinks === true) {
      content.push({
        type: "resource_link",
        uri: resourceLink.url,
        name: payload.filename,
        mimeType: payload.mimeType,
        size: resourceLink.size,
        description: `A download link for this file, valid until ${resourceLink.expiresAt}.`,
      });
    }
    return { ...out, content, structuredContent: body };
  };
  const { data: _data, ...withoutData } = meta;
  const mt = payload.mimeType.toLowerCase();
  const keepAlways = delivery.keepJsonData === true;
  const json = (how: string, keepData: boolean) => {
    const body = keepData ? { ...meta, delivery: how } : { ...withoutData, delivery: how };
    return { body, mirror: { type: "text", text: JSON.stringify(body) } as Record<string, unknown> };
  };

  if (link && !target) {
    // Too large for the host to take in a chat: a link for the person, no bytes inline.
    const body = { ...withoutData, delivery: "link", download_url: link.url, download_expires_at: link.expiresAt };
    return {
      content: [
        {
          type: "text",
          text: `${payload.filename} is ${link.size} bytes, more than this app can hand over inside a chat ` +
            `(${link.limit} bytes). The person can download it here until ${link.expiresAt}: ${link.url}`,
        },
        { type: "text", text: JSON.stringify(body) },
      ],
      structuredContent: body,
    };
  }

  if (target) {
    // The signed URL appears in the target and nowhere else: the files
    // extension drops a result that repeats it.
    const { body, mirror } = json("download", false);
    const note: Record<string, unknown> = {
      type: "text",
      text: `Offering ${payload.filename} (${target.size} bytes, ${payload.mimeType}) for download as a file.`,
    };
    const content: Record<string, unknown>[] = mt.startsWith("image/")
      ? [{ type: "image", data: payload.data, mimeType: payload.mimeType }, note, mirror]
      : [note, mirror];
    return { content, structuredContent: body, _meta: { [FILES_META_KEY]: { downloads: [target] } } };
  }

  if (mt.startsWith("image/") || mt.startsWith("audio/")) {
    const kind = mt.startsWith("image/") ? "image" : "audio";
    // The block is the one copy for ChatGPT and Claude. Any other client keeps
    // `data` in the JSON as before: scripts and agents read it there.
    const { body, mirror } = json(kind, keepAlways || !delivery.blob);
    return withLink({ content: [{ type: kind, data: payload.data, mimeType: payload.mimeType }, mirror], structuredContent: body });
  }

  const resource = (field: "text" | "blob", value: string): Record<string, unknown> => ({
    type: "resource",
    resource: {
      uri: delivery.host === "openai" && payload.uriPath ? openAiFileUri(payload.uriPath, payload.filename) : payload.uri,
      name: payload.filename,
      title: payload.filename,
      mimeType: payload.mimeType,
      [field]: value,
    },
  });

  if (mt.startsWith("text/")) {
    if (delivery.blob && !isValidUtf8(payload.data)) {
      // Decoding would replace bytes; the blob keeps the file exact.
      const { body, mirror } = json("file", keepAlways);
      return { content: [resource("blob", payload.data), mirror], structuredContent: body };
    }
    // The decoded text is the model's copy. A host outside the blob set keeps
    // `data` as before: for text that is not UTF-8 it is the only exact copy.
    const { body, mirror } = json("text", keepAlways || !delivery.blob);
    return withLink({ content: [resource("text", base64ToUtf8(payload.data)), mirror], structuredContent: body });
  }

  if (delivery.blob) {
    const { body, mirror } = json("file", keepAlways);
    return { content: [resource("blob", payload.data), mirror], structuredContent: body };
  }
  const { body, mirror } = json("inline_base64", true);
  return withLink({ content: [mirror], structuredContent: body });
}
