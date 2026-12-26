/**
 * The OAuth-only MCP endpoint at inbox.mcpemails.com, as constants and pure
 * functions shared by the web app and the edge functions. No runtime and no
 * secret dependencies, so both sides can import it.
 *
 * What makes it separate from https://mcpemails.com/api/mcp:
 *
 *   - Its own hostname, its own OAuth issuer and its own `resource`.
 *   - Its own edge function (`mcp-inbox`), which loads mcp-server/index.ts with
 *     the surface flag set. In the `mcp-server` function the flag is never set,
 *     so every branch on it is dead code there.
 *   - Its own credentials. Access tokens start with INBOX_TOKEN_PREFIX, and
 *     codes, refresh tokens and access tokens are all hashed with
 *     INBOX_HASH_DOMAIN in front. No other endpoint can look one up, and no
 *     other credential can be looked up here.
 *   - Only mailboxes that signed in on Microsoft's, Fastmail's or Zoho's own
 *     page (directoryInbox in directory-inbox.ts). The rule is on every token,
 *     whatever client asked for it.
 */

/** Set on globalThis by mcp-inbox/index.ts before it imports mcp-server. */
export const SURFACE_FLAG = "MCP_SURFACE";
export const INBOX_SURFACE = "inbox";

/** True only inside the mcp-inbox function's isolate (and its tests). */
export function onInboxSurface(): boolean {
  return (globalThis as Record<string, unknown>)[SURFACE_FLAG] === INBOX_SURFACE;
}

const ORIGINS: Readonly<Record<string, string>> = {
  "https://mcpemails.com": "https://inbox.mcpemails.com",
  "https://staging.mcpemails.com": "https://inbox-staging.mcpemails.com",
};

/** Local development and tests. Browsers resolve *.localhost to loopback. */
export const LOCAL_INBOX_ORIGIN = "http://inbox.localhost:3000";

/** The inbox origin that belongs to a deployment's main app URL. */
export function inboxOrigin(appUrl: string | null | undefined): string {
  return ORIGINS[(appUrl ?? "").replace(/\/+$/, "")] ?? LOCAL_INBOX_ORIGIN;
}

export const INBOX_MCP_PATH = "/mcp";

/** The one `resource` (RFC 8707) this issuer issues tokens for. */
export function inboxResource(appUrl: string | null | undefined): string {
  return inboxOrigin(appUrl) + INBOX_MCP_PATH;
}

/** RFC 9728 document for the resource, in the path-suffixed form. */
export function inboxResourceMetadataUrl(appUrl: string | null | undefined): string {
  return `${inboxOrigin(appUrl)}/.well-known/oauth-protected-resource${INBOX_MCP_PATH}`;
}

/** Where a person signs in to a mailbox again or adds one. */
export function inboxConnectUrl(appUrl: string | null | undefined): string {
  return `${inboxOrigin(appUrl)}/connect`;
}

/** Access token: this prefix plus 64 lowercase hex characters. */
export const INBOX_TOKEN_PREFIX = "mcpi_";
export const INBOX_REFRESH_PREFIX = "mcpir_";
export const INBOX_TOKEN_PATTERN = /^mcpi_[0-9a-f]{64}$/;

/**
 * Prepended to a credential before SHA-256, so a stored hash from this issuer
 * never equals the hash any other endpoint computes for the same string.
 */
export const INBOX_HASH_DOMAIN = "mcpemails-inbox:";

/**
 * Prefix of the `state` this host sends to Microsoft, Fastmail and Zoho. Their
 * registered callback is on mcpemails.com; a redirect rule there sends only
 * states with this prefix on to the inbox host.
 */
export const INBOX_STATE_PREFIX = "inbox-";

export const INBOX_SCOPES = [
  "read:email",
  "manage:drafts",
  "manage:folders",
  "send:email",
  "delete:email",
] as const;
export type InboxScope = typeof INBOX_SCOPES[number];

/**
 * Every tool the endpoint lists and accepts. One operation per tool. Anything
 * else is an unknown tool here, including names mcp-server accepts elsewhere.
 */
export const INBOX_TOOLS = [
  "inbox_list",
  "folder_list",
  "email_list",
  "email_search",
  "email_read",
  "email_read_batch",
  "email_thread",
  "email_attachment",
  "email_extract",
  "draft_list",
  "draft_read",
  "send_status",
  "draft_create",
  "draft_reply",
  "draft_update",
  "draft_delete",
  "draft_send",
  "email_send",
  "email_reply",
  "email_forward",
  "email_move",
  "email_move_batch",
  "email_copy",
  "email_flag",
  "email_archive",
  "email_delete",
  "email_delete_batch",
  "folder_create",
  "folder_rename",
  "folder_delete",
] as const;
export type InboxTool = typeof INBOX_TOOLS[number];

export function isInboxTool(name: unknown): name is InboxTool {
  return typeof name === "string" && (INBOX_TOOLS as readonly string[]).includes(name);
}
