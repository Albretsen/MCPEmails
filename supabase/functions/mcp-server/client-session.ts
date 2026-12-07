// ---------------------------------------------------------------------------
// client-session.ts - which client a request comes from, per MCP session
// (MCPE-37, 2026-12-07).
//
// Download delivery (download-content-blocks.ts) gives ChatGPT and Claude real
// files instead of base64. Until now the client was "whoever last ran
// `initialize` with this API key", so a script sharing a key with Claude Code
// could get a blob where it reads `data`, and break.
//
// Now the client is named per session. A successful `initialize` answers with
// an `Mcp-Session-Id` header, as Streamable HTTP allows; a client that speaks
// the transport sends it back on every later request. The id is self-contained
// and signed (no table): it carries the API key id and that session's own
// `clientInfo.name`. A request without a valid id for its own key is an
// unknown client, and an unknown client keeps base64.
//
// The id never authorizes anything: the bearer key still does. It only selects
// the shape of a download, and a forged or stale one is ignored.
// The signing key derives from SUPABASE_SERVICE_ROLE_KEY: no new secret.
// ---------------------------------------------------------------------------

export const SESSION_HEADER = "Mcp-Session-Id";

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
    encoder.encode(`mcpemails-mcp-session-v1:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
}

async function mac(secret: string, body: string): Promise<string> {
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(body)));
  return b64url(sig.slice(0, 16));
}

/** Visible ASCII only, as the transport requires: base64url parts joined by dots. */
export async function issueSessionId(
  input: { keyId: string; clientName: string | null | undefined; nowMs?: number },
  secret: string,
): Promise<string | null> {
  if (secret.length < 16) return null;
  const claims = {
    k: input.keyId,
    c: typeof input.clientName === "string" ? input.clientName.slice(0, 100) : "",
    t: Math.floor((input.nowMs ?? Date.now()) / 1000),
    n: b64url(crypto.getRandomValues(new Uint8Array(9))),
  };
  const body = `s1.${b64url(encoder.encode(JSON.stringify(claims)))}`;
  return `${body}.${await mac(secret, body)}`;
}

/**
 * The client name a session id carries, when the id is ours, unaltered and
 * issued to this same key. Null for anything else: no header, a header from
 * another server, a forged or truncated one, one minted for another key, or a
 * session that announced no name.
 */
export async function sessionClientName(
  header: string | null | undefined,
  keyId: string,
  secret: string,
): Promise<string | null> {
  if (typeof header !== "string" || header.length > 512 || secret.length < 16) return null;
  const parts = header.trim().split(".");
  if (parts.length !== 3 || parts[0] !== "s1") return null;
  const body = `${parts[0]}.${parts[1]}`;
  if ((await mac(secret, body)) !== parts[2]) return null;
  try {
    const claims = JSON.parse(new TextDecoder().decode(fromB64url(parts[1])));
    if (claims?.k !== keyId || typeof claims.c !== "string" || claims.c === "") return null;
    return claims.c;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Per-client allowlist (MCPE-37 docs research, 2026-12-07)
//
// A client gets real files (`resource.blob`) only when its docs or source
// confirm it turns one into a file (owner decision 2026-12-07), or when it
// already got them in production before this change and nothing shows that
// was wrong ("do not change a client either way without evidence"). Matched
// on the `clientInfo.name` of the request's own session, case-insensitively.
// Everyone else keeps base64 in `data`, exactly as before.
//
// MCP_FILE_CLIENTS (a JSON array of entries) adds entries without a deploy.
// ---------------------------------------------------------------------------

/** Which delivery a listed client gets: ChatGPT's, Claude's, or files with its own ceiling. */
export type ClientHost = "openai" | "claude" | "listed";

export interface FileClientEntry {
  name: string;
  match: "exact" | "prefix";
  host: ClientHost;
  /** For host "listed": the largest file sent inline; above it a link. */
  inlineMaxBytes?: number;
  /** Why this client is on the list. */
  evidence: string;
}

/** Claude's ceiling, for clients documented to store a blob the way Claude does. */
const CLAUDE_LIKE_INLINE_MAX_BYTES = 10_500_000;

export const FILE_CLIENT_ALLOWLIST: readonly FileClientEntry[] = [
  { name: "claude-code", match: "exact", host: "claude", evidence: "Claude Code saves a blob to disk; staging 2026-12-07, 10 MB byte exact" },
  { name: "Anthropic/ClaudeAI", match: "exact", host: "claude", evidence: "claude.ai remote connector; staging 2026-12-07, 10.5 MB ceiling measured" },
  // Kept exactly as production treated them since #677 (name prefix "claude"):
  // claude-ai, Claude, ... No evidence either way, so no change.
  { name: "claude", match: "prefix", host: "claude", evidence: "unchanged from production (#677 matched the claude prefix)" },
  { name: "openai-mcp", match: "exact", host: "openai", evidence: "ChatGPT materialises a blob as a file; staging 2026-12-06, 1 MB ceiling" },
  // openai-mcp (Codex), (Agent Builder), (ChatGPT): ChatGPT's shape in production
  // since #677 (prefix "openai-mcp"); not confirmed, not refuted, so unchanged.
  { name: "openai-mcp", match: "prefix", host: "openai", evidence: "unchanged from production (#677 matched the openai-mcp prefix)" },
  {
    name: "Visual Studio Code",
    match: "prefix",
    host: "listed",
    inlineMaxBytes: CLAUDE_LIKE_INLINE_MAX_BYTES,
    evidence: "VS Code Copilot stores a blob as a chat resource (mcpLanguageModelToolContribution.ts); no limit in source",
  },
  { name: "mcp-inspector", match: "exact", host: "listed", inlineMaxBytes: CLAUDE_LIKE_INLINE_MAX_BYTES, evidence: "MCP Inspector shows and saves resource blobs (debugging)" },
];

/**
 * Clients known to handle a `resource_link` content block without harm. Every
 * other base64 client gets the large-file link as JSON fields only: Continue
 * turns an unknown block into an error item, and Cursor's handling is unknown.
 */
export const RESOURCE_LINK_CLIENTS: readonly { name: string; match: "exact" | "prefix" }[] = [
  { name: "Visual Studio Code", match: "prefix" },
  { name: "mcp-inspector", match: "exact" },
  { name: "goose-app", match: "exact" },
  { name: "gemini-cli-mcp-client", match: "exact" },
  { name: "codex-mcp-client", match: "exact" },
];

function matches(clientName: string, entry: { name: string; match: "exact" | "prefix" }): boolean {
  const name = clientName.trim().toLowerCase();
  const want = entry.name.trim().toLowerCase();
  return want !== "" && (entry.match === "exact" ? name === want : name.startsWith(want));
}

function validEntry(value: unknown): value is FileClientEntry {
  const v = value as Record<string, unknown> | null;
  if (!v || typeof v.name !== "string" || v.name.trim() === "" || typeof v.evidence !== "string") return false;
  if (v.match !== "exact" && v.match !== "prefix") return false;
  if (v.host !== "openai" && v.host !== "claude" && v.host !== "listed") return false;
  return v.host !== "listed" || (Number.isInteger(v.inlineMaxBytes) && (v.inlineMaxBytes as number) > 0);
}

/** The allowlist plus any valid MCP_FILE_CLIENTS entries (listed first, so they win). */
export function fileClientEntries(envValue: string | undefined): FileClientEntry[] {
  const extra: FileClientEntry[] = [];
  if (envValue && envValue.trim() !== "") {
    try {
      const parsed = JSON.parse(envValue);
      if (Array.isArray(parsed)) for (const e of parsed) if (validEntry(e)) extra.push(e);
    } catch {
      // ignored: a malformed override adds nothing
    }
  }
  return [...extra, ...FILE_CLIENT_ALLOWLIST];
}

/** The first entry naming this client (exact entries before prefix ones), or null. */
export function fileClientFor(
  clientName: string | null | undefined,
  entries: readonly FileClientEntry[],
): FileClientEntry | null {
  if (typeof clientName !== "string" || clientName.trim() === "") return null;
  return entries.find((e) => e.match === "exact" && matches(clientName, e)) ??
    entries.find((e) => e.match === "prefix" && matches(clientName, e)) ?? null;
}

/** Whether a base64 client may also get a `resource_link` block. */
export function takesResourceLinks(clientName: string | null | undefined): boolean {
  return typeof clientName === "string" && RESOURCE_LINK_CLIENTS.some((e) => matches(clientName, e));
}
