/**
 * zoho-oauth.ts — Zoho Mail inboxes connected with "Sign in with Zoho".
 *
 * Design (see the PR that added it, and apps/web/src/lib/email-providers/zoho-oauth.ts):
 *
 *  - The row is an ordinary IMAP inbox: provider 'imap', service 'zoho', the
 *    data center's imap.zoho.<tld> host, and NO imap_password. The OAuth
 *    tokens sit in oauth_access_token / oauth_refresh_token, AES-GCM encrypted
 *    exactly like Outlook's.
 *  - Reading and organising mail is the existing IMAP code, signed in with
 *    SASL XOAUTH2 (imap-xoauth2.ts). Zoho's IMAP servers advertise
 *    AUTH=XOAUTH2 in every data center (probed 2026-12-02).
 *  - Sending cannot use SMTP: smtp.zoho.<tld> and smtppro.zoho.<tld> advertise
 *    only AUTH LOGIN PLAIN, and answer `AUTH XOAUTH2` with
 *    "501 5.5.4 Could not do Unknown Authentication" (probed 2026-12-02). The
 *    message this server already built is therefore handed to the Zoho Mail
 *    REST API (POST /api/accounts/{accountId}/messages), which also files the
 *    Sent copy itself. A reply goes to the reply endpoint instead (see
 *    zohoRestSend), and the Message-ID Zoho stamps is read back, because Zoho
 *    replaces the one in the MIME this server built.
 *  - The data center is never stored separately: it is read back from the
 *    stored IMAP host, which the web callback chose from the data center Zoho
 *    named. Every endpoint (token refresh, REST) comes from that one table.
 *
 * A DELIBERATE COPY of the data-center table lives in the web app's
 * zoho-oauth.ts; zoho-oauth.test.ts here pins the two to the same hosts.
 */

import { decodeEncodedWords, getHeader, parseEmail } from "./mime.ts";

export interface ZohoDataCenter {
  /** Zoho's `location` code on the OAuth callback. */
  location: string;
  /** The accounts server (authorize, token, refresh). */
  accounts: string;
  /** The Zoho Mail REST API base. */
  mailApi: string;
  /** IMAP host for personal mailboxes. */
  imapHost: string;
  /** IMAP host for organization (custom-domain) mailboxes. */
  imapProHost: string;
  /** Stored for display and consistency; Zoho SMTP has no XOAUTH2. */
  smtpHost: string;
  smtpProHost: string;
}

function dc(location: string, tld: string, zone = "zoho"): ZohoDataCenter {
  return {
    location,
    accounts: `https://accounts.${zone}.${tld}`,
    mailApi: `https://mail.${zone}.${tld}`,
    imapHost: `imap.${zone}.${tld}`,
    imapProHost: `imappro.${zone}.${tld}`,
    smtpHost: `smtp.${zone}.${tld}`,
    smtpProHost: `smtppro.${zone}.${tld}`,
  };
}

/**
 * Every Zoho data center, from https://www.zoho.com/accounts/protocol/oauth/multi-dc.html
 * (2026-12-02). Canada is the one with its own second-level name.
 */
export const ZOHO_DATA_CENTERS: readonly ZohoDataCenter[] = [
  dc("us", "com"),
  dc("eu", "eu"),
  dc("in", "in"),
  dc("au", "com.au"),
  dc("jp", "jp"),
  dc("ca", "ca", "zohocloud"),
  dc("sa", "sa"),
  dc("uk", "uk"),
];

/** The data center whose IMAP host this is, or null for anything else. */
export function zohoDataCenterForImapHost(host: string | null | undefined): ZohoDataCenter | null {
  const h = (host ?? "").trim().toLowerCase();
  if (!h) return null;
  return ZOHO_DATA_CENTERS.find((d) => d.imapHost === h || d.imapProHost === h) ?? null;
}

/** The fields this module reads off an inbox row. */
export interface ZohoInboxRow {
  id: string;
  provider: string;
  email_address: string;
  imap_host: string | null;
  imap_password: string | null;
  oauth_access_token: string | null;
  oauth_refresh_token: string | null;
  oauth_token_expires_at: string | null;
}

/**
 * Is this a Zoho inbox that signs in with OAuth? An IMAP row on a Zoho host
 * with a refresh token and no password. A Zoho row connected with an app
 * password keeps its password and never matches.
 */
export function isZohoOAuthInbox(row: ZohoInboxRow): boolean {
  return row.provider === "imap" &&
    !row.imap_password &&
    !!row.oauth_refresh_token &&
    zohoDataCenterForImapHost(row.imap_host) !== null;
}

// ─── Token refresh ────────────────────────────────────────────────────────────

export type ZohoRefreshOutcome =
  | { ok: true; accessToken: string; expiresIn: number }
  | { ok: false; reason: "revoked" | "rate_limited" | "failed"; detail: string };

/**
 * Exchange a refresh token for an access token at the data center's accounts
 * server. Zoho does not rotate refresh tokens: the response carries only a new
 * access token (https://www.zoho.com/mail/help/api/using-oauth-2.html).
 *
 * Zoho answers a bad refresh token with HTTP 200 and `{"error":"invalid_code"}`,
 * not a 4xx, so the body decides, never the status alone. "Access Denied"
 * ("too many requests") is Zoho's token-endpoint rate limit and is transient.
 */
export async function refreshZohoAccessToken(input: {
  dataCenter: ZohoDataCenter;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  fetchImpl?: typeof fetch;
}): Promise<ZohoRefreshOutcome> {
  const fetchImpl = input.fetchImpl ?? fetch;
  let resp: Response;
  try {
    resp = await fetchImpl(`${input.dataCenter.accounts}/oauth/v2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        refresh_token: input.refreshToken,
        client_id: input.clientId,
        client_secret: input.clientSecret,
        grant_type: "refresh_token",
      }).toString(),
    });
  } catch (err) {
    return { ok: false, reason: "failed", detail: err instanceof Error ? err.message : String(err) };
  }
  let body: { access_token?: unknown; expires_in?: unknown; error?: unknown; error_description?: unknown } = {};
  try {
    body = await resp.json();
  } catch { /* a gateway page is not JSON */ }
  return classifyZohoTokenResponse(resp.status, body);
}

/** Pure half of {@link refreshZohoAccessToken}, exported for its tests. */
export function classifyZohoTokenResponse(
  status: number,
  body: { access_token?: unknown; expires_in?: unknown; error?: unknown; error_description?: unknown },
): ZohoRefreshOutcome {
  const error = typeof body.error === "string" ? body.error : null;
  if (error) {
    const detail = typeof body.error_description === "string" ? `${error}: ${body.error_description}` : error;
    if (error === "invalid_code" || error === "invalid_grant" || error === "invalid_token") {
      return { ok: false, reason: "revoked", detail };
    }
    if (/access denied|too many/i.test(detail) || status === 429) {
      return { ok: false, reason: "rate_limited", detail };
    }
    return { ok: false, reason: "failed", detail };
  }
  if (status === 429) return { ok: false, reason: "rate_limited", detail: "HTTP 429" };
  if (status < 200 || status >= 300 || typeof body.access_token !== "string" || !body.access_token) {
    return { ok: false, reason: "failed", detail: `HTTP ${status}` };
  }
  const expiresIn = typeof body.expires_in === "number" && body.expires_in > 0 ? body.expires_in : 3600;
  return { ok: true, accessToken: body.access_token, expiresIn };
}

export interface ZohoTokenDeps {
  clientId: string | undefined;
  clientSecret: string | undefined;
  /** Refresh when the stored token expires within this many ms. */
  refreshThresholdMs: number;
  decrypt: (ciphertext: string) => Promise<string>;
  encrypt: (plaintext: string) => Promise<string>;
  persist: (id: string, patch: { oauth_access_token: string; oauth_token_expires_at: string }) => Promise<void>;
  markRevoked: (id: string) => Promise<void>;
  log?: (event: string, detail: Record<string, unknown>) => void;
  now?: () => number;
  fetchImpl?: typeof fetch;
}

/** One refresh in flight per inbox per isolate: Zoho rate-limits the token endpoint. */
const inFlight = new Map<string, Promise<string>>();

/**
 * A usable access token for a Zoho OAuth inbox, refreshing (and persisting)
 * when the stored one is missing or about to expire. Updates the in-memory row
 * so later calls in the same request do not refresh again.
 *
 * Throws "imap_auth_failed" when Zoho no longer accepts the refresh token: the
 * sentinel every IMAP path already maps to "reconnect this inbox".
 */
export async function zohoAccessToken(row: ZohoInboxRow, deps: ZohoTokenDeps): Promise<string> {
  const now = (deps.now ?? Date.now)();
  const expiresAt = row.oauth_token_expires_at ? Date.parse(row.oauth_token_expires_at) : NaN;
  if (row.oauth_access_token && Number.isFinite(expiresAt) && expiresAt - now > deps.refreshThresholdMs) {
    return await deps.decrypt(row.oauth_access_token);
  }
  const pending = inFlight.get(row.id);
  if (pending) return await pending;
  const run = refreshAndStore(row, deps).finally(() => inFlight.delete(row.id));
  inFlight.set(row.id, run);
  return await run;
}

async function refreshAndStore(row: ZohoInboxRow, deps: ZohoTokenDeps): Promise<string> {
  const dataCenter = zohoDataCenterForImapHost(row.imap_host);
  if (!dataCenter || !row.oauth_refresh_token) throw new Error("imap_auth_failed");
  if (!deps.clientId || !deps.clientSecret) {
    throw new Error("ZOHO_CLIENT_ID or ZOHO_CLIENT_SECRET is not configured in Edge Function secrets.");
  }
  const outcome = await refreshZohoAccessToken({
    dataCenter,
    clientId: deps.clientId,
    clientSecret: deps.clientSecret,
    refreshToken: await deps.decrypt(row.oauth_refresh_token),
    fetchImpl: deps.fetchImpl,
  });
  if (!outcome.ok) {
    deps.log?.("zoho_token_refresh_failed", { inbox_id: row.id, reason: outcome.reason });
    if (outcome.reason === "revoked") {
      try {
        await deps.markRevoked(row.id);
      } catch (e) {
        deps.log?.("zoho_token_revoked_mark_failed", {
          inbox_id: row.id,
          error: e instanceof Error ? e.message : String(e),
        });
      }
      throw new Error("imap_auth_failed");
    }
    throw new Error(`Zoho token refresh failed (${outcome.reason})`);
  }
  const nowMs = (deps.now ?? Date.now)();
  const patch = {
    oauth_access_token: await deps.encrypt(outcome.accessToken),
    oauth_token_expires_at: new Date(nowMs + outcome.expiresIn * 1000).toISOString(),
  };
  await deps.persist(row.id, patch);
  row.oauth_access_token = patch.oauth_access_token;
  row.oauth_token_expires_at = patch.oauth_token_expires_at;
  return outcome.accessToken;
}

// ─── Sending through the Zoho Mail REST API ───────────────────────────────────

/** Send was refused by Zoho in a way a retry will not fix. */
export class ZohoSendError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "ZohoSendError";
  }
}

const accountIdCache = new Map<string, string>();

interface ZohoAccount {
  accountId?: unknown;
  primaryEmailAddress?: unknown;
  mailboxAddress?: unknown;
  emailAddress?: { mailId?: unknown }[];
  type?: unknown;
}

/**
 * The Zoho accountId that owns `email`: the account whose primary or alias
 * addresses include it, else the first Zoho (not external-IMAP) account.
 */
export function pickZohoAccountId(accounts: readonly ZohoAccount[], email: string): string | null {
  const want = email.trim().toLowerCase();
  const own = accounts.filter((a) => a.type === undefined || a.type === "ZOHO_ACCOUNT");
  const addresses = (a: ZohoAccount) =>
    [a.primaryEmailAddress, a.mailboxAddress, ...(a.emailAddress ?? []).map((e) => e.mailId)]
      .filter((v): v is string => typeof v === "string")
      .map((v) => v.toLowerCase());
  const match = own.find((a) => addresses(a).includes(want)) ?? own[0];
  const id = match?.accountId;
  return typeof id === "string" || typeof id === "number" ? String(id) : null;
}

/** The pieces of an outgoing message the REST API takes. */
export interface ZohoOutgoing {
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  content: string;
  mailFormat: "html" | "plaintext";
  attachments: { filename: string; mimeType: string; content: Uint8Array; contentId?: string }[];
  /** The Message-ID (with angle brackets) the MIME's In-Reply-To names, or null for a new message. */
  inReplyTo: string | null;
}

/** The first `<msg-id>` in a header, or null. */
export function firstMsgId(header: string | null | undefined): string | null {
  const m = (header ?? "").match(/<[^<>\s]+>/);
  return m ? m[0] : null;
}

/** A Message-ID in `<...>` form, from either `<a@b>` or a bare `a@b`; null for anything else. */
export function normalizeMsgId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const bracketed = firstMsgId(value);
  if (bracketed) return bracketed;
  const bare = value.trim();
  return /^[^<>\s@]+@[^<>\s@]+$/.test(bare) ? `<${bare}>` : null;
}

function sameMsgId(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** A subject without its reply / forward prefixes ("Re: Fwd: AW: x" → "x"). */
export function baseSubject(subject: string): string {
  let s = subject.trim();
  for (;;) {
    const next = s.replace(/^(re|fwd?|aw|sv|vs|wg|tr|antw)\s*(\[\d+\])?\s*:\s*/i, "").trim();
    if (next === s) return s;
    s = next;
  }
}

/** Bare addresses from an address header ("A <a@x>, b@y" → ["a@x", "b@y"]). */
export function addressesOf(header: string | null): string[] {
  if (!header) return [];
  const out: string[] = [];
  for (const m of header.matchAll(/<([^<>\s]+@[^<>\s]+)>|([^\s<>,;"]+@[^\s<>,;"]+)/g)) {
    out.push((m[1] ?? m[2]).toLowerCase());
  }
  return out;
}

function byteString(mime: string | Uint8Array): string {
  if (typeof mime === "string") return mime;
  let s = "";
  for (let i = 0; i < mime.length; i += 0x8000) {
    s += String.fromCharCode(...mime.subarray(i, i + 0x8000));
  }
  return s;
}

/**
 * Turn the RFC 822 message this server built back into REST fields. Bcc is not
 * a header, so it is whatever is left of the envelope recipients after To and
 * Cc. The plain REST send has no field for threading headers
 * (https://www.zoho.com/mail/help/api/post-send-an-email.html), so the
 * In-Reply-To is returned on its own: zohoRestSend uses it to pick Zoho's
 * reply endpoint, which threads the reply itself.
 */
export function zohoOutgoingFromMime(mime: string | Uint8Array, recipients: readonly string[]): ZohoOutgoing {
  const parsed = parseEmail(byteString(mime));
  const to = addressesOf(getHeader(parsed.headers, "to"));
  const cc = addressesOf(getHeader(parsed.headers, "cc"));
  const shown = new Set([...to, ...cc]);
  const bcc = recipients.map((r) => r.toLowerCase()).filter((r) => !shown.has(r));
  return {
    to: to.join(","),
    cc: cc.join(","),
    bcc: [...new Set(bcc)].join(","),
    subject: decodeEncodedWords(getHeader(parsed.headers, "subject") ?? ""),
    content: parsed.html ?? parsed.text ?? "",
    mailFormat: parsed.html ? "html" : "plaintext",
    attachments: parsed.attachments.map((a) => ({
      filename: a.filename || "attachment",
      mimeType: a.mimeType,
      content: a.content,
      ...(a.contentId ? { contentId: a.contentId } : {}),
    })),
    inReplyTo: firstMsgId(getHeader(parsed.headers, "in-reply-to")),
  };
}

export interface ZohoSendDeps {
  fetchImpl?: typeof fetch;
  log?: (event: string, detail: Record<string, unknown>) => void;
  now?: () => number;
}

/** What a Zoho REST send did. */
export interface ZohoSendOutcome {
  /**
   * The Message-ID Zoho stamped on the sent message, `<...>`. Zoho replaces the
   * one in the MIME this server built, so this is the only id that names the
   * real message. Null when Zoho did not say and the read-back failed.
   */
  messageId: string | null;
  /** Zoho's internal id of the sent message, when the send answered one. */
  zohoMessageId: string | null;
  /** The Message-ID the outgoing MIME replied to (its In-Reply-To), or null. */
  inReplyTo: string | null;
  /**
   * null for a message that is not a reply. true when it went through Zoho's
   * reply endpoint, which threads it onto the original. false when the
   * original could not be found in Zoho (or the endpoint refused it), so it
   * went out as a plain send with no threading headers.
   */
  threaded: boolean | null;
}

/** Disclosed on the tool result when a Zoho reply could not be threaded. */
export const ZOHO_REPLY_NOT_THREADED_NOTE =
  "The reply was sent, but not threaded: Zoho Mail's API could not find the original message, " +
  "so the reply went out as a new conversation without In-Reply-To or References headers. " +
  "Do not resend it; the recipients have it.";

/** How many search hits have their headers read when looking for the original. */
const ORIGINAL_LOOKUP_CANDIDATES = 10;

type ZohoFetch = (url: string, init?: RequestInit) => Promise<Response>;

/** The Message-Id header out of Zoho's `header?raw=false` answer, case-insensitively. */
function messageIdFromHeaderContent(headerContent: unknown): string | null {
  if (typeof headerContent === "string") {
    const m = headerContent.match(/^message-id:\s*(.+)$/im);
    return m ? normalizeMsgId(m[1]) : null;
  }
  if (!headerContent || typeof headerContent !== "object") return null;
  for (const [name, value] of Object.entries(headerContent as Record<string, unknown>)) {
    if (name.toLowerCase() !== "message-id") continue;
    return normalizeMsgId(Array.isArray(value) ? value[0] : value);
  }
  return null;
}

function idString(v: unknown): string | null {
  return typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null;
}

/** The RFC Message-ID of one Zoho message, read from its headers. Null on any failure. */
async function zohoMessageHeaderId(
  fetchImpl: ZohoFetch,
  accountBase: string,
  auth: Record<string, string>,
  folderId: string,
  messageId: string,
): Promise<string | null> {
  const resp = await fetchImpl(
    `${accountBase}/folders/${encodeURIComponent(folderId)}/messages/${encodeURIComponent(messageId)}/header?raw=false`,
    { headers: { ...auth, Accept: "application/json" } },
  );
  if (!resp.ok) {
    await resp.body?.cancel().catch(() => {});
    return null;
  }
  const body = await zohoJson(resp) as { data?: { headerContent?: unknown } };
  return messageIdFromHeaderContent(body.data?.headerContent);
}

/**
 * Zoho's internal messageId for the message whose RFC Message-ID is `rfcId`.
 *
 * Zoho's search has no Message-ID operator
 * (https://www.zoho.com/mail/help/search-syntax.html), so this searches by the
 * subject phrase (https://www.zoho.com/mail/help/api/get-search-emails.html)
 * and reads each hit's headers
 * (https://www.zoho.com/mail/help/api/get-email-header.html) until one's
 * Message-Id matches. Never throws: any failure is "not found".
 */
export async function findZohoMessageByRfcId(input: {
  fetchImpl: ZohoFetch;
  accountBase: string;
  auth: Record<string, string>;
  rfcId: string;
  subject: string;
  now: number;
}): Promise<string | null> {
  const phrase = baseSubject(input.subject).replace(/"/g, " ").replace(/\s+/g, " ").trim();
  if (!phrase) return null;
  try {
    const params = new URLSearchParams({
      searchKey: `subject:"${phrase}"`,
      // Zoho's default is "received before two minutes ago", which would miss
      // an original that arrived a moment before the reply.
      receivedTime: String(input.now + 60_000),
      limit: "25",
    });
    const resp = await input.fetchImpl(`${input.accountBase}/messages/search?${params}`, {
      headers: { ...input.auth, Accept: "application/json" },
    });
    if (!resp.ok) {
      await resp.body?.cancel().catch(() => {});
      return null;
    }
    const body = await zohoJson(resp);
    const hits = Array.isArray(body.data) ? body.data as Record<string, unknown>[] : [];
    for (const hit of hits.slice(0, ORIGINAL_LOOKUP_CANDIDATES)) {
      const messageId = idString(hit.messageId);
      const folderId = idString(hit.folderId);
      if (!messageId || !folderId) continue;
      const found = await zohoMessageHeaderId(input.fetchImpl, input.accountBase, input.auth, folderId, messageId);
      if (found && sameMsgId(found, input.rfcId)) return messageId;
    }
  } catch {
    // Not found: the caller falls back to a plain send.
  }
  return null;
}

/**
 * The Message-ID Zoho stamped on a message it just sent. The send answer
 * carries it as `data.mailId` (the sample on
 * https://www.zoho.com/mail/help/api/getting-started-with-api.html); when it
 * does not, the sent message's headers are read from the Sent folder
 * (https://www.zoho.com/mail/help/api/get-all-folder-details.html, folderType
 * "Sent"). Never throws.
 */
async function sentMessageId(
  fetchImpl: ZohoFetch,
  accountBase: string,
  auth: Record<string, string>,
  data: Record<string, unknown>,
): Promise<string | null> {
  const fromAnswer = normalizeMsgId(data.mailId);
  if (fromAnswer) return fromAnswer;
  const zohoId = idString(data.messageId);
  if (!zohoId) return null;
  try {
    let folderId = idString(data.folderId);
    if (!folderId) {
      const resp = await fetchImpl(`${accountBase}/folders`, { headers: { ...auth, Accept: "application/json" } });
      if (!resp.ok) {
        await resp.body?.cancel().catch(() => {});
        return null;
      }
      const body = await zohoJson(resp);
      const folders = Array.isArray(body.data) ? body.data as Record<string, unknown>[] : [];
      folderId = idString(folders.find((f) => f.folderType === "Sent")?.folderId);
    }
    if (!folderId) return null;
    return await zohoMessageHeaderId(fetchImpl, accountBase, auth, folderId, zohoId);
  } catch {
    return null;
  }
}

async function zohoJson(resp: Response): Promise<{ data?: unknown; status?: { code?: number; description?: string } }> {
  try {
    return await resp.json();
  } catch {
    return {};
  }
}

/**
 * Send a pre-built message from a Zoho OAuth inbox through the REST API.
 *
 * A reply (the MIME has an In-Reply-To) goes to Zoho's reply endpoint, POST
 * /api/accounts/{accountId}/messages/{messageId} with action "reply"
 * (https://www.zoho.com/mail/help/api/post-reply-to-an-email.html), which
 * takes Zoho's own id of the original and threads the reply onto it; the plain
 * send has no field for In-Reply-To or References. When the original cannot be
 * found in Zoho, or the reply endpoint refuses with a 4xx (nothing sent), the
 * message goes out as a plain send and the outcome says `threaded: false`.
 *
 * Throws "imap_auth_failed" on 401 (the token is not accepted: reconnect),
 * {@link ZohoSendError} on any other refusal.
 */
export async function zohoRestSend(
  row: ZohoInboxRow,
  accessToken: string,
  mime: string | Uint8Array,
  recipients: readonly string[],
  deps: ZohoSendDeps = {},
): Promise<ZohoSendOutcome> {
  const fetchImpl: ZohoFetch = deps.fetchImpl ?? fetch;
  const dataCenter = zohoDataCenterForImapHost(row.imap_host);
  if (!dataCenter) throw new Error("imap_auth_failed");
  const auth = { Authorization: `Zoho-oauthtoken ${accessToken}` };
  const refuse = async (resp: Response, what: string): Promise<never> => {
    if (resp.status === 401) throw new Error("imap_auth_failed");
    const body = await zohoJson(resp);
    throw new ZohoSendError(
      `Zoho Mail refused ${what}: ${body.status?.description ?? `HTTP ${resp.status}`}`,
      resp.status,
    );
  };

  let accountId = accountIdCache.get(row.id) ?? null;
  if (!accountId) {
    const resp = await fetchImpl(`${dataCenter.mailApi}/api/accounts`, { headers: auth });
    if (!resp.ok) await refuse(resp, "the account lookup");
    const body = await zohoJson(resp);
    accountId = pickZohoAccountId(Array.isArray(body.data) ? body.data as ZohoAccount[] : [], row.email_address);
    if (!accountId) throw new ZohoSendError("Zoho Mail returned no mail account for this sign-in.", 404);
    accountIdCache.set(row.id, accountId);
  }
  const accountBase = `${dataCenter.mailApi}/api/accounts/${encodeURIComponent(accountId)}`;
  const base = `${accountBase}/messages`;

  const outgoing = zohoOutgoingFromMime(mime, recipients);
  let content = outgoing.content;
  const attachments: { storeName: unknown; attachmentPath: unknown; attachmentName: unknown }[] = [];
  for (const file of outgoing.attachments) {
    const inline = !!file.contentId && content.includes(`cid:${file.contentId}`);
    const url = `${base}/attachments?fileName=${encodeURIComponent(file.filename)}${inline ? "&isInline=true" : ""}`;
    const resp = await fetchImpl(url, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/octet-stream" },
      body: new Uint8Array(file.content),
    });
    if (!resp.ok) await refuse(resp, `the attachment ${file.filename}`);
    const body = await zohoJson(resp) as { data?: Record<string, unknown>; url?: unknown };
    const data = (Array.isArray(body.data) ? body.data[0] : body.data) ?? {};
    const shownAt = typeof data.url === "string" ? data.url : typeof body.url === "string" ? body.url : null;
    if (inline && shownAt) {
      const absolute = shownAt.startsWith("/") ? `${dataCenter.mailApi}${shownAt}` : shownAt;
      content = content.split(`cid:${file.contentId}`).join(absolute);
      continue;
    }
    attachments.push({
      storeName: data.storeName,
      attachmentPath: data.attachmentPath,
      attachmentName: data.attachmentName,
    });
  }

  const payload: Record<string, unknown> = {
    fromAddress: row.email_address,
    toAddress: outgoing.to,
    subject: outgoing.subject,
    content,
    mailFormat: outgoing.mailFormat,
    encoding: "UTF-8",
  };
  if (outgoing.cc) payload.ccAddress = outgoing.cc;
  if (outgoing.bcc) payload.bccAddress = outgoing.bcc;
  if (attachments.length) payload.attachments = attachments;

  const post = (url: string, body: Record<string, unknown>) =>
    fetchImpl(url, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
    });

  // A reply: find Zoho's id of the original, then use the reply endpoint.
  let threaded: boolean | null = null;
  let resp: Response | null = null;
  if (outgoing.inReplyTo) {
    threaded = false;
    const originalId = await findZohoMessageByRfcId({
      fetchImpl,
      accountBase,
      auth,
      rfcId: outgoing.inReplyTo,
      subject: outgoing.subject,
      now: (deps.now ?? Date.now)(),
    });
    if (originalId) {
      const replyResp = await post(`${base}/${encodeURIComponent(originalId)}`, { ...payload, action: "reply" });
      if (replyResp.ok) {
        resp = replyResp;
        threaded = true;
      } else if (replyResp.status === 401 || replyResp.status >= 500) {
        // 401: reconnect. 5xx: the reply may have gone out, and a second,
        // plain send could duplicate it.
        await refuse(replyResp, "the reply");
      } else {
        // A 4xx refusal sent nothing: fall back to a plain send.
        const detail = (await zohoJson(replyResp)).status?.description ?? `HTTP ${replyResp.status}`;
        deps.log?.("zoho_reply_endpoint_refused", { inbox_id: row.id, status: replyResp.status, detail });
      }
    } else {
      deps.log?.("zoho_reply_original_not_found", { inbox_id: row.id });
    }
  }
  if (!resp) {
    resp = await post(base, payload);
    if (!resp.ok) await refuse(resp, "the message");
  }

  const answer = await zohoJson(resp);
  const data = ((Array.isArray(answer.data) ? answer.data[0] : answer.data) ?? {}) as Record<string, unknown>;
  const messageId = await sentMessageId(fetchImpl, accountBase, auth, data);
  if (!messageId) deps.log?.("zoho_sent_message_id_unknown", { inbox_id: row.id });
  return { messageId, zohoMessageId: idString(data.messageId), inReplyTo: outgoing.inReplyTo, threaded };
}
