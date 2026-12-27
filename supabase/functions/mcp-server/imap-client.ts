/**
 * imap-client.ts — minimal IMAP client for the MCP edge function (Deno).
 *
 * Serves IMAP inboxes (iCloud, Yahoo, Zoho, Yandex, and the generic connector)
 * that have no JMAP/REST API. Uses Deno.connectTls for implicit-TLS IMAP
 * (port 993) and the stored app password: SASL PLAIN by default, the LOGIN
 * command or CRAM-MD5 when the server's advertised mechanisms rule PLAIN out
 * (see imap-auth.ts).
 *
 * Scope (Phase 1): connect → authenticate → SELECT → UID SEARCH → UID FETCH
 * (ENVELOPE + FLAGS + BODYSTRUCTURE) → LOGOUT. This is enough for list_inbox;
 * email_read/search/send build on the same connection primitives.
 *
 * Auth failures throw ImapAuthError so callers can surface a reconnect prompt.
 * Oversized messages throw ImapMessageTooLargeError rather than being buffered,
 * because this runs in a 256MB Deno isolate that is shared with other tenants'
 * in-flight requests: one unbounded allocation kills the whole worker, not just
 * the request that caused it. See MAX_SHARED_BUFFER_BYTES and
 * DEFAULT_MAX_LITERAL_BYTES below for the two ceilings that enforce this.
 * A faithful Node reference lives at apps/web/src/lib/email/imap.ts.
 */

import { firstOpenSocket } from "./imap-slow-dial.ts";
import { bytesToByteString } from "./byte-string.ts";
import { Buffer } from "node:buffer";
import { chargeSummaryFetch, currentByteTicket, finishSummaryParse, recordStage, reserveForIncomingBytes } from "./byte-budget.ts";

const ABOVE_ONE_OCTET_TEXT = /[^\x00-\xff]/;
import { IMAP_MAX_LITERAL_BYTES } from "./file-limits.ts";
import { decodeRawHeaderOctets, trimChars } from "./mime.ts";
import {
  cleanPreviewFromBodyPart,
  type PreviewPartInfo,
} from "./text-extract.ts";
import { connectGuardedTcp, MailHostBlockedError } from "./host-guard.ts";
import {
  charterHandshakeFailed,
  isLegacyTlsHandshakeFailure,
  legacyTlsHost,
  openLegacyTlsConn,
  upgradeAfterStartTls,
} from "./legacy-tls-bridge.ts";
import {
  connectThroughRelay,
  guardRelayTarget,
  imapRelayFor,
  isIpLiteralHost,
  noteRelayFailure,
  relayFailureIsRelayDown,
  relayForFallback,
  relayLoginListed,
  directOnlyRoute,
  pinnedRelayFor,
  type RelayMode,
  relayOnlyHost,
  relayConfigured,
  relayRouteFor,
  RelayUnavailableError,
} from "./smtp-relay.ts";
import {
  isOriginRefusalText,
  learnRelayHost,
  noteRelayFallbackFailed,
  recordRelayUse,
  refreshLearnedRelayHosts,
  relayFallbackCoolingDown,
  relayReason,
  type RelayRoute,
} from "./relay-registry.ts";
import {
  firstPartyContext,
  summaryPreviewBytes,
  summaryPreviewItem,
  summaryReferencesItem,
  wantsThreadHeaders,
} from "./first-party.ts";
import { decodeModifiedUtf7, encodeModifiedUtf7 } from "./utf7.ts";
import { parseCopyUid } from "./imap-copyuid.ts";
import { imapSelectCommand } from "./imap-read-only.ts";
import { IMAP_CLIENT_ID, imapServerWantsId } from "./imap-id.ts";
import { isThrottledNeteaseLogin } from "./netease-login.ts";
import {
  chooseImapPasswordMechanism,
  shouldRetryPlainWithLogin,
  cramMd5Response,
  imapLoginArgument,
  type ImapPasswordMechanism,
  parseImapCapabilities,
  redactImapAuthText,
  saslPlainToken,
} from "./imap-auth.ts";
import { saslXoauth2Token, xoauth2AccessToken } from "./imap-xoauth2.ts";
import {
  acquireImapLease,
  connectionCapFor,
  type ImapLease,
  MAX_CONNECTIONS_PER_MAILBOX,
  ImapMailboxBusyError,
  LEASE_WAIT_MS,
  leaseClock,
} from "./imap-connection-lease.ts";
import {
  currentImapTimings,
  type ImapCallTimings,
  imapClockMs,
  type ImapPhase,
} from "./imap-timing.ts";

export class ImapAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImapAuthError";
  }
}

/**
 * Thrown when the server refuses the connection because the account has hit its
 * simultaneous-connection / rate limit (e.g. Yahoo caps an account at 5 IMAP
 * connections). Distinct from {@link ImapAuthError}: connection-limit refusals
 * are transient and retryable, whereas auth failures are permanent.
 */
export class ImapConnectionLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImapConnectionLimitError";
  }
}

/**
 * Thrown instead of a folder-wide EXPUNGE that would permanently remove other
 * messages: the server cannot expunge single messages (no UIDPLUS) and other
 * messages in the folder are already flagged \\Deleted. Nothing was removed.
 * See ImapClient.uidExpunge.
 */
export class ExpungeWouldRemoveOthersError extends Error {
  constructor(readonly otherCount: number) {
    super(
      `EXPUNGE refused: this mail server cannot remove a single message (no UIDPLUS), and ${otherCount} other ` +
        `message${otherCount === 1 ? " is" : "s are"} in this folder already marked deleted, which a folder-wide ` +
        `EXPUNGE would remove permanently. Nothing was removed.`,
    );
    this.name = "ExpungeWouldRemoveOthersError";
  }
}

/**
 * Should a failed IMAP connect be tried once more through the relay?
 *
 * Only for a host that is not relayed already, only while the relay is up,
 * never for a host whose relay retry failed in the last few minutes, and only
 * for failures a different egress address can fix: a socket that did not open
 * or a server that went quiet (timeouts), a greeting that turned us away, and a
 * login refusal whose own words blame where we connect from (Orange's
 * `[ALERT] Authentication failed.`; relay-registry.ts, isOriginRefusalText).
 *
 * Never for a plain wrong password (it would add a failed sign-in against the
 * customer's account and end the same way), a connection limit (the account's
 * own sessions, not our address), the SSRF guard refusing the host, or a
 * certificate the host cannot present correctly.
 */
export function shouldRetryImapThroughRelay(host: string, err: unknown): boolean {
  if (!relayForFallback()) return false;
  if (relayRouteFor(host, "imap") !== null) return false;
  if (relayFallbackCoolingDown(host, "imap")) return false;
  // The relay's filter refuses IP literals, so the retry could only fail.
  if (isIpLiteralHost(host)) return false;
  if (err instanceof ImapConnectionLimitError || err instanceof MailHostBlockedError) return false;
  const text = err instanceof Error ? err.message : String(err ?? "");
  if (/certificate|UnknownIssuer|NotValidForName|InvalidCertificate/i.test(text)) return false;
  if (err instanceof ImapAuthError) return isOriginRefusalText(text);
  // After the password went out, a server that hangs up (exchange.ionos.eu
  // drops the connection on a wrong password, 2026-10-15) has answered on the
  // credential, and a retry would be a second failed sign-in against the
  // account. A server that merely went quiet has not answered at all, so a
  // read timeout stays retryable.
  if (failedAfterPassword(err)) return /IMAP read timeout/.test(text);
  // A name that does not resolve fails identically from anywhere.
  if (/failed to lookup|dns error|name or service not known|no such host|NXDOMAIN/i.test(text)) return false;
  return true;
}

/** Connect failures that happened after the password exchange began. */
const afterPassword = new WeakSet<object>();

export function markAfterPassword(err: unknown): void {
  if (typeof err === "object" && err !== null) afterPassword.add(err);
}

/** True when `err` came from a connect attempt whose password had already gone out. */
export function failedAfterPassword(err: unknown): boolean {
  return typeof err === "object" && err !== null && afterPassword.has(err);
}

/**
 * Thrown when the server refuses a SELECT for a reason that is NOT "this
 * mailbox does not exist".
 *
 * Until 2026-10-02 every non-OK SELECT became "Mailbox not found: <name>",
 * which provider-error.ts classifies `folder_missing` and the read paths log as
 * `folder_not_found`. Measured over 14 days: about 140 such errors, 110 of them
 * on Yahoo, mostly a SELECT of INBOX itself, in bursts, on inboxes that succeed
 * 94 to 99% of the time. The server was refusing under load; the folder was
 * there. The caller was told a permanent naming mistake had been made and that
 * retrying would not help, which was wrong on both counts.
 *
 * The message is built ONLY from protocol constants: the command, the tagged
 * status, and the response code when the server led with one. It never carries
 * the mailbox name or the server's prose (which may echo the name back), so it
 * is safe for provider-error.ts to mine for `signals`.
 */
export class ImapSelectRefusedError extends Error {
  /** The tagged status the server answered with. */
  readonly status: "NO" | "BAD";
  /** The leading response code, without brackets, or null when there was none. */
  readonly responseCode: string | null;

  constructor(status: "NO" | "BAD", responseCode: string | null) {
    super(`SELECT failed: ${status}${responseCode ? ` [${responseCode}]` : ""}`);
    this.name = "ImapSelectRefusedError";
    this.status = status;
    this.responseCode = responseCode;
  }
}

/** Response codes (RFC 5530) that say "this mailbox does not exist". */
const SELECT_MISSING_CODES = new Set(["NONEXISTENT", "TRYCREATE"]);

/**
 * Response codes that say something ELSE is wrong, so the prose after them is
 * not trusted to mean "missing" even if it happens to read that way. A server
 * that leads with [UNAVAILABLE] or [SERVERBUG] has told us what kind of
 * failure this is.
 */
const SELECT_NOT_MISSING_CODES = new Set([
  "UNAVAILABLE",
  "SERVERBUG",
  "LIMIT",
  "INUSE",
  "CONTACTADMIN",
  "OVERQUOTA",
  "NOPERM",
  "EXPIRED",
  "PRIVACYREQUIRED",
  "AUTHORIZATIONFAILED",
  "AUTHENTICATIONFAILED",
]);

/**
 * How servers that send no response code say a mailbox is not there.
 *
 * Kept to wording that can only mean that: Dovecot and most hosted Dovecot
 * derivatives ("Mailbox doesn't exist: X"), Cyrus and Exchange ("Mailbox does
 * not exist"), UW ("no such mailbox"), and the "Unknown Mailbox" / "No such
 * folder" / "Folder not found" family. Courier's "Unable to open this mailbox"
 * is deliberately absent: it is also what Courier says when the mailbox exists
 * and cannot be opened, and a refusal read as "missing" is the bug this fixes.
 */
const SELECT_MISSING_WORDING_RE =
  /does ?n[o']?t exist|doesn.?t exist|no such (?:mailbox|folder)|unknown (?:mailbox|folder)|(?:mailbox|folder) not found/i;

/**
 * What a non-OK SELECT actually means.
 *
 * Pure, so the decision is testable without a socket. The order is the rule:
 *   1. INBOX is never missing. RFC 3501 5.1 reserves the name and every account
 *      has one, so whatever the server said, it was not "there is no inbox".
 *   2. [NONEXISTENT] or [TRYCREATE] leading the response: missing.
 *   3. Any other leading code that names a different failure: refused.
 *   4. No such code, and wording that can only mean missing: missing.
 *   5. Everything else, including a bare NO: refused. This is the conservative
 *      default, because a refusal is retryable and a "missing" is not.
 */
export function classifySelectFailure(
  mailbox: string,
  status: "NO" | "BAD",
  text: string,
): { kind: "not_found" } | { kind: "refused"; responseCode: string | null } {
  // resp-text = ["[" resp-text-code "]" SP] text, so a code is only ever the
  // very first thing. Anchoring here is also what keeps a mailbox named
  // "[PROJECT]" in an echoed command from being read as a response code.
  const lead = /^\[([A-Z][A-Z0-9-]{1,24})(?:\s[^\]]*)?\]/i.exec(text.trim());
  const code = lead ? lead[1].toUpperCase() : null;

  if (mailbox.trim().toUpperCase() === "INBOX") {
    // The code is dropped when it claims the inbox does not exist: it is not
    // true, and carrying it would let a text-matching caller believe it.
    return {
      kind: "refused",
      responseCode: code && !SELECT_MISSING_CODES.has(code) ? code : null,
    };
  }
  if (code && SELECT_MISSING_CODES.has(code)) return { kind: "not_found" };
  if (code && SELECT_NOT_MISSING_CODES.has(code)) return { kind: "refused", responseCode: code };
  if (SELECT_MISSING_WORDING_RE.test(text)) return { kind: "not_found" };
  return { kind: "refused", responseCode: code };
}

/**
 * Detect whether a server response (greeting or AUTHENTICATE NO/BYE text)
 * indicates a transient connection/rate limit that is worth retrying.
 *
 * Mirrors the retryable connection-limit condition in the web reference
 * `connectImapWithRetry` (apps/web/src/lib/email/imap.ts) — `connection limit`,
 * `too many connections`, `[LIMIT]` — and additionally covers the resp-code
 * markers Yahoo / iCloud / Fastmail emit on the connect path itself:
 * `[OVERQUOTA]`, `[ALERT]`, `[UNAVAILABLE]`, `over quota`, `too many`,
 * `try again`. Genuine bad-credential responses do NOT match any of these and
 * therefore fall through to {@link ImapAuthError}.
 */
function isConnectionLimitResponse(text: string): boolean {
  const t = text.toLowerCase();
  return (
    t.includes("connection limit") ||
    t.includes("too many connections") ||
    t.includes("too many") ||
    t.includes("[limit]") ||
    t.includes("[overquota]") ||
    t.includes("over quota") ||
    t.includes("[alert]") ||
    t.includes("[unavailable]") ||
    t.includes("try again")
  );
}

/** What an `[ALERT]` has to say before it counts as "busy, come back later". */
const ALERT_LIMIT_WORDS = /exceed|\blimit|simultaneous|throttl|temporar|\blater\b|\bbusy\b|unavailable|overload/i;

/**
 * {@link isConnectionLimitResponse} for the answer to a LOGIN/AUTHENTICATE.
 *
 * `[ALERT]` only means "show this to the user" (RFC 3501 7.1). Gmail puts it in
 * front of real limits ("Too many simultaneous connections", "exceeded command
 * or bandwidth limits"), but Zoho puts it in front of "The server details you
 * are using seems incorrect" and Gmail in front of "Application-specific
 * password required". Until 2026-12-24 the code alone made all of them a
 * connection limit: three failed sign-ins, 15 s of back-off, and an answer that
 * told the user to wait for something only they could fix. So here the code
 * decides nothing by itself; the words after it do.
 */
export function isConnectionLimitLoginRefusal(text: string): boolean {
  const words = text.replace(/\[ALERT\]/gi, " ");
  if (isConnectionLimitResponse(words)) return true;
  return words !== text && ALERT_LIMIT_WORDS.test(words);
}

/**
 * Thrown when a server response carries a literal larger than the caller's
 * byte budget, or when a single protocol line would grow the read buffer past
 * {@link MAX_SHARED_BUFFER_BYTES}.
 *
 * This exists because the edge isolate has a hard 256MB memory limit and is
 * shared: an unbounded fetch does not fail the offending request, it kills the
 * worker (HTTP 546) and takes every other request in that isolate with it.
 * Refusing the message up front turns an infrastructure-wide failure into an
 * ordinary per-request error the caller can report.
 */
export class ImapMessageTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImapMessageTooLargeError";
  }
}

export interface ImapConnectConfig {
  /** Staging interactive search only. */
  allowSearchPeer?: boolean;
  peerSignal?: AbortSignal;
  host: string;
  port: number;
  /** Full email address — the SASL username. */
  email: string;
  /**
   * Decrypted app password, or an OAuth access token wrapped by
   * `xoauth2Credential` (imap-xoauth2.ts), which signs in with XOAUTH2.
   */
  password: string;
  /** Defaults to implicit TLS for backwards compatibility. */
  security?: "tls" | "starttls";
  /**
   * The mailbox's connection route, `inboxes.relay_mode` (smtp-relay.ts,
   * RelayMode). Absent means "auto", what every caller had before.
   */
  relayMode?: RelayMode;
  /**
   * Did this mailbox sign in within the last few minutes? Asked only when a
   * NetEase server refuses a login without saying why (netease-login.ts).
   */
  signedInRecently?: () => Promise<boolean>;
}

export interface ImapAddress {
  name: string;
  email: string;
}

export interface ImapEnvelope {
  subject: string;
  from: ImapAddress[];
  to: ImapAddress[];
  date: string;
  messageId: string;
  /** ENVELOPE's in-reply-to field, verbatim; "" when NIL. */
  inReplyTo?: string;
  /**
   * ENVELOPE's cc list. Present only when the caller asked for it
   * (`fetchSummaries(..., { includeCc: true })`), so every other caller's
   * envelope object has the keys it always had.
   */
  cc?: ImapAddress[];
}

export interface ImapMessageSummary {
  uid: number;
  flags: string[];
  envelope: ImapEnvelope;
  hasAttachments: boolean;
  /** Best-effort plain-text preview (≤200 chars); "" when unavailable. */
  preview: string;
  /**
   * The raw `References:` header block. Present only when the FETCH asked for
   * it, which only a client-api call does (`summaryReferencesItem`).
   */
  referencesHeader?: string;
  /**
   * Gmail's X-GM-THRID / X-GM-MSGID (decimal strings) and X-GM-LABELS. Present
   * only when the FETCH asked for them, which only a client-api call on a
   * server advertising X-GM-EXT-1 does (`gmailSummaryItems`).
   */
  gmThreadId?: string;
  gmMessageId?: string;
  gmLabels?: string[];
}

/** One row of {@link ImapClient.fetchHeaderFields}. */
export interface ImapHeaderFieldsRow {
  /** Opt-in backup for providers that omit selected headers. */
  replyEnvelope?: { from: string[]; inReplyTo: string };
  sizeBytes?: number;
  uid: number;
  flags: string[];
  /** INTERNALDATE as ISO 8601, or null when the server sent none we can read. */
  internalDate: string | null;
  /** The raw `Name: value` lines (folded as sent), 8-bit octets decoded. "" when absent. */
  headers: string;
}

export interface ImapRawMessage {
  raw: string;
  flags: string[];
  /**
   * The message's octets, when the caller asked for bytes (`asBytes`). `raw`
   * is then "" for a large message: building the byte string only to turn
   * it back into bytes held the whole message twice (MCPE-34).
   */
  rawBytes?: Uint8Array;
}

/** Returned by {@link ImapClient.listMailboxes}. */
export interface ImapMailboxInfo {
  /** Decoded mailbox name (e.g. "INBOX", "Sent", "Archive/2024"). */
  name: string;
  /** Hierarchy delimiter reported by the server, e.g. "/" or ".". */
  delimiter: string;
  /** Attribute flags, e.g. ["\\HasChildren", "\\Noinferiors"]. */
  flags: string[];
}

/** Returned by {@link ImapClient.mailboxStatus}. */
export interface ImapMailboxStatus {
  messages: number;
  unseen: number;
  recent: number;
  uidNext: number;
  uidValidity: number;
}

/** The two STATUS figures a folder listing shows. */
export interface ImapMailboxCounts {
  messages: number;
  unseen: number;
}

const CRLF = "\r\n";
const COMMAND_TIMEOUT_MS = 15_000;

/**
 * Budget for the direct TCP connect alone. A healthy mail host answers a SYN in
 * well under a second from AWS; ten seconds leaves room for a slow one and
 * still leaves the relay retry time inside the tool call. See dialDirect.
 */
export const IMAP_TCP_CONNECT_TIMEOUT_MS = 10_000;

/**
 * Direct dials made for one connect while the host answers with a TCP reset
 * ("connection refused"). On 2026-12-06 imap.free.fr's load balancer reset
 * most connections at random, from every network, while some got through: a
 * few redials turned most failed reads into successes. A refusal costs one
 * round trip, so the whole run stays well inside the connect timeout.
 *
 * Kept small on purpose. Free told us (2026-12-07) the resets were rate limits
 * on connections from outside France, added after brute-force campaigns, and
 * that heavy connection volume from a service risks its IPs. Three dials, half
 * a second apart, is the most we send a refusing host before the relay retry.
 */
export const IMAP_REFUSED_DIAL_ATTEMPTS = 3;
/** Pause between refused dials, so retries do not land as a burst. */
export const IMAP_REFUSED_DIAL_GAP_MS = 500;

/** True for a TCP reset at connect: nothing reached the mail server. */
export function isConnectionRefused(err: unknown): boolean {
  if (err instanceof Deno.errors.ConnectionRefused) return true;
  return err instanceof Error && /connection refused|os error 111|econnrefused/i.test(err.message);
}

/**
 * Runs `dial` again while it fails with a connection refusal, up to `attempts`
 * times in all. Any other error, or the last refusal, is thrown as is.
 */
export async function dialRetryingRefusals<T>(
  dial: () => Promise<T>,
  opts: {
    attempts?: number;
    gapMs?: number;
    sleep?: (ms: number) => Promise<void>;
    onRefused?: (attempt: number) => void;
  } = {},
): Promise<T> {
  const attempts = Math.max(1, opts.attempts ?? IMAP_REFUSED_DIAL_ATTEMPTS);
  const gapMs = opts.gapMs ?? IMAP_REFUSED_DIAL_GAP_MS;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 1; ; attempt++) {
    try {
      return await dial();
    } catch (err) {
      if (attempt >= attempts || !isConnectionRefused(err)) throw err;
      opts.onRefused?.(attempt);
      await sleep(gapMs);
    }
  }
}

/**
 * How many STATUS commands go out in one write when a folder listing asks for
 * its counts (see {@link ImapClient.mailboxStatusPipelined}).
 *
 * Pipelining is plain RFC 3501 (5.5): a client may send its next command
 * without waiting, as long as the commands cannot affect each other's result,
 * and STATUS commands on different mailboxes cannot. The depth is bounded
 * anyway, below the 15 that mutt has shipped as its default for two decades,
 * so no server is ever handed more unread commands at once than a mainstream
 * client already hands it.
 */
const STATUS_PIPELINE_DEPTH = 12;

/**
 * The silence a UID SEARCH is allowed before its read is abandoned.
 *
 * COMMAND_TIMEOUT_MS is not a command budget, it is an IDLE budget: fifteen
 * seconds with nothing arriving on the socket. That is a generous ceiling for a
 * FETCH, a STORE or a LIST, all of which start answering immediately. It is the
 * wrong ceiling for SEARCH, which is the one command that legitimately goes
 * quiet: the server says nothing at all while it walks the mailbox, then sends
 * the whole UID list at once.
 *
 * The consequence was that the search budget the tools advertise could not be
 * reached. `email_search` races the provider against SEARCH_TIMEOUT_MS (30s) in
 * index.ts, but a silent server tripped this timer at 15s first, so the outer
 * budget was dead code on exactly the mailboxes it existed for. Four of the
 * five search timeouts in the 17:00 hour on 2026-09-01 came back at 15.7s
 * against one OVH host, against one at 31.5s; over thirty days the same shape
 * accounts for eight of the eighty-nine, with Yahoo behind six of the eight
 * worst inboxes.
 *
 * Twenty-five seconds, not thirty: it has to stay UNDER the outer race so a
 * genuinely dead socket is still closed by the timer that knows to destroy the
 * connection, rather than by a deadline that just stops waiting. The bulk tools
 * bound their search phase well below this anyway (see bulk-budget.ts), so this
 * changes nothing for them.
 */
const SEARCH_IDLE_TIMEOUT_MS = 25_000;

/**
 * Default ceiling on a single IMAP literal (one FETCH body, one long header).
 *
 * Sized off what the product actually supports (file-limits.ts): it clears the
 * message that carries the largest downloadable attachment and the largest
 * .eml, while still bounding the allocation. Callers doing cheap work
 * (summaries, flags, folder listings) should pass a much tighter budget: the
 * ceiling is a per-command parameter precisely so a listing operation never
 * pays a fetch-sized worst case.
 */
export const DEFAULT_MAX_LITERAL_BYTES = IMAP_MAX_LITERAL_BYTES;

/** Starting size of the shared line buffer, and the size we shrink back to. */
const INITIAL_BUFFER_BYTES = 64 * 1024;

/**
 * Hard ceiling on the shared line buffer. Only whole protocol LINES have to fit
 * here now (large literals are streamed into their own exact-size allocation),
 * and the biggest realistic line is a UID SEARCH result: even a 500k-message
 * mailbox answers in well under 4MB, so 16MB is pathological rather than large.
 */
const MAX_SHARED_BUFFER_BYTES = 16 * 1024 * 1024;

/**
 * Beyond this size the buffer grows in fixed steps instead of doubling.
 * Doubling is what made the old growth path so expensive: `grown.set(buffer)`
 * holds the old and new allocations simultaneously, so a 32MB buffer doubling
 * to 64MB peaked at 96MB inside a 256MB isolate.
 */
const BUFFER_GROWTH_STEP_BYTES = 1024 * 1024;

/**
 * Literals at or below this size are served from the shared buffer exactly as
 * before. Larger ones get their own right-sized allocation so the shared buffer
 * is never inflated (and never has to be grown) by a message body.
 */
const LITERAL_STREAM_THRESHOLD_BYTES = 64 * 1024;

/** Scratch chunk used when draining a literal we have refused to buffer. */
const DISCARD_CHUNK_BYTES = 32 * 1024;

/**
 * Stand-in emitted for a captured literal when `readTagged` runs in
 * capture mode. The NUL bytes make collisions with real server data impossible:
 * RFC 3501 forbids NUL inside a quoted string, so no genuine quoted value can
 * ever be mistaken for a placeholder.
 */
const LITERAL_PLACEHOLDER_PREFIX = "\u0000IMAP-LITERAL-";
const LITERAL_PLACEHOLDER_SUFFIX = "\u0000";

function literalPlaceholder(index: number): string {
  return `${LITERAL_PLACEHOLDER_PREFIX}${index}${LITERAL_PLACEHOLDER_SUFFIX}`;
}

/**
 * Swap a placeholder produced by capture mode back for its literal. Returns the
 * value untouched when it is not a placeholder, so callers can run every string
 * attribute through this regardless of whether the server used a literal or a
 * plain quoted string.
 */
/** The literal index a capture-mode placeholder names, or null. */
function literalIndex(value: string): number | null {
  if (!value.startsWith(LITERAL_PLACEHOLDER_PREFIX) || !value.endsWith(LITERAL_PLACEHOLDER_SUFFIX)) return null;
  const n = Number(value.slice(LITERAL_PLACEHOLDER_PREFIX.length, value.length - LITERAL_PLACEHOLDER_SUFFIX.length));
  return Number.isInteger(n) ? n : null;
}

function resolveLiteral(value: string, literals: string[]): string {
  if (
    !value.startsWith(LITERAL_PLACEHOLDER_PREFIX) ||
    !value.endsWith(LITERAL_PLACEHOLDER_SUFFIX)
  ) {
    return value;
  }
  const index = Number(
    value.slice(LITERAL_PLACEHOLDER_PREFIX.length, value.length - LITERAL_PLACEHOLDER_SUFFIX.length),
  );
  if (!Number.isInteger(index) || index < 0 || index >= literals.length) return value;
  return literals[index];
}

/** Shape returned by {@link ImapClient.readTagged}. */
interface ImapTaggedResponse {
  status: "OK" | "NO" | "BAD";
  text: string;
  untagged: string[];
  /**
   * Literals captured verbatim, in the order the server sent them, when the
   * command asked for capture mode. Empty otherwise (literals are then inlined
   * into the untagged lines exactly as they always were).
   */
  literals: string[];
}

/** Per-command knobs for {@link ImapClient.readTagged}. */
interface ReadTaggedOptions {
  /** Byte budget for any single literal. Defaults to {@link DEFAULT_MAX_LITERAL_BYTES}. */
  maxLiteralBytes?: number;
  /**
   * Hand literals back through `literals[]` instead of escaping and splicing
   * them into the logical line. Only worth it for commands that fetch large
   * bodies: it skips an escape pass, a giant string concatenation and a
   * re-tokenize pass, each of which was a full-size copy of the message.
   */
  captureLiterals?: boolean;
  /**
   * How long the server may stay SILENT during this one command before the
   * read is abandoned. Defaults to {@link COMMAND_TIMEOUT_MS}.
   *
   * Raised only by UID SEARCH; see {@link SEARCH_IDLE_TIMEOUT_MS} for why that
   * one command needs its own budget and why nothing else gets one.
   */
  idleTimeoutMs?: number;
  /**
   * Keep only the first this-many octets of any literal and drain the rest,
   * instead of failing the command. Takes precedence over `maxLiteralBytes`.
   *
   * For commands whose literals are previews and envelope strings, where a
   * prefix is as good as the whole. The summary FETCH asks for
   * `BODY.PEEK[1]<0.2048>`, but a server that ignores the partial range (or
   * a message whose subject is a megabyte literal) answers with the whole
   * part. Without a cut that literal was escaped into the logical line,
   * tokenized and then decoded in full to show 2 KB, a page of such rows
   * reached the isolate's 256 MB ceiling, and the worker died under every
   * other tenant's request sharing it (2026-11-04: 546s from one mail.ru
   * inbox's email_search/email_list).
   */
  truncateLiteralBytes?: number;
  /** Only BODY[1] may be shortened to this limit. Preserve other literals. */
  previewPrefixBytes?: number;
  /** Over-returned bytes kept outside the tokenizer, by FETCH response index. */
  previewTails?: Map<number, string>;
  /**
   * Called with a captured literal's octet count before its bytes are read,
   * so the caller can wait for room in the isolate's byte budget
   * (byte-budget.ts). A throw leaves the literal unread; the caller then
   * drops the connection.
   */
  beforeLiteral?: (octets: number) => Promise<void>;
  /**
   * Capture mode only: a large literal is read as bytes into this array, at
   * the index its placeholder names, and its `literals[]` entry is "".
   */
  literalBytes?: Uint8Array[];
}

/**
 * Per-literal cut for summary FETCHes (ENVELOPE, BODYSTRUCTURE, the 2 KB
 * preview, and the preview extension up to {@link PREVIEW_EXTENDED_BYTES}).
 * Far above anything a compliant reply carries, far below what a page of
 * whole body parts adds up to.
 */
export const SUMMARY_LITERAL_TRUNCATE_BYTES = 64 * 1024;

// Only tag resets from the handshake, never a disconnect during login.
class CharterHandshakeError extends Error {}

/** A live, authenticated IMAP session over implicit TLS. */
export class ImapClient {
  private conn: Deno.Conn;
  private buffer: Uint8Array;
  private bufStart = 0;
  private bufEnd = 0;
  private tagCounter = 0;
  /**
   * What the server said it can do once we were authenticated, or null when
   * its reply to the authentication carried no capability list. Read off that
   * reply and nothing else: the list in the greeting describes the
   * unauthenticated state and routinely omits extensions such as LIST-STATUS.
   * No CAPABILITY command is ever issued to fill this in; an unknown list just
   * means the extension is not used.
   */
  private capabilities: Set<string> | null = null;
  /**
   * The idle budget in force for the command currently being read.
   *
   * An instance field rather than a parameter threaded through readLine,
   * readExact and discardExact, all of which sit between readTagged and the
   * socket and none of which have any business knowing about timeouts. Safe
   * because `runExclusive` serialises commands on this connection: exactly one
   * readTagged is ever in flight, and it restores the default in a `finally`.
   */
  private readIdleTimeoutMs = COMMAND_TIMEOUT_MS;
  /**
   * Set once the peer has closed the socket. `readLine` answers EOF with an
   * empty string, which used to leave `readTagged` spinning forever waiting for
   * a tagged completion that can never arrive; the flag lets it give up instead.
   */
  private eofReached = false;
  /**
   * Set once the password exchange has started on this connection. A failure
   * after that may be the server's verdict on the credential, so it is not
   * retried through the relay (see shouldRetryImapThroughRelay).
   */
  passwordSent = false;
  /**
   * Set by {@link destroy}. Distinct from `eofReached` (which means the peer
   * hung up) because the two want different words in the error a caller sees,
   * and because it is also the flag that turns the BadResource a mid-flight
   * close raises into the ordinary end-of-connection path.
   */
  private destroyed = false;
  /**
   * Gives back this connection's mailbox lease (imap-connection-lease.ts).
   * Called from {@link close}, which every way out (logout, destroy) reaches.
   */
  private releaseLease: (() => void) | null = null;
  /**
   * Gives the lease back as a REFUSAL instead, which lowers the mailbox's cap
   * to the live lease count for a few seconds. {@link close} picks it when the
   * server hung up in the middle of a command ({@link peerHungUp}).
   *
   * Amazon WorkMail, 2026-12-06: inside our cap of 3 it accepted LOGIN, then
   * dropped the socket on the SELECT that followed (184 draft_read failures in
   * 3.5 h, "IMAP connection closed before tagged response"). Released as a
   * normal close, the slot went straight to the next queued call, which met
   * the same hang-up. Handed back as a refusal, the queue shrinks instead.
   */
  private refuseLease: (() => void) | null = null;
  /** The server closed the socket before answering a command (not destroy(), not LOGOUT). */
  private peerHungUp = false;
  /**
   * Commands queued or running on this socket. Counted rather than a boolean:
   * a queued-but-not-yet-started command owes the socket just as much work as
   * the running one, and a graceful LOGOUT would wait behind both. Read through
   * {@link busy}.
   */
  private pending = 0;
  /**
   * The timing record of the request this connection was opened for, or null
   * outside one (the automation runner, scheduled sends, tests). Captured once
   * here rather than looked up per command, so every command on this socket is
   * charged to the call that opened it. Numbers only: see imap-timing.ts.
   */
  private readonly timing: ImapCallTimings | null = currentImapTimings();
  /** Bytes read off the socket so far. Feeds `fetch_bytes`. */
  private bytesRead = 0;
  private readonly encoder = new TextEncoder();

  /**
   * Command-serialization chain. The IMAP protocol is strictly request/response
   * over a single socket, and this client shares ONE read buffer
   * (buffer/bufStart/bufEnd) and ONE tag stream across every command. Two
   * overlapping public command calls (e.g. a `Promise.allSettled` fan-out of
   * STATUS) would interleave writes and race on the shared buffer — stealing
   * each other's response lines, waiting on the wrong tag, or looping forever.
   *
   * `runExclusive` chains every command body onto this promise so the Nth call
   * only writes after the (N-1)th has fully read its tagged completion. The
   * chain is best-effort: a failing command does NOT poison the queue (the
   * `.catch` swallows the settle so the next command still runs).
   */
  private commandChain: Promise<unknown> = Promise.resolve();

  /**
   * PERMANENTFLAGS from the most recent SELECT, or null when the server sent
   * none. Per-mailbox, so it is reset on every SELECT rather than accumulated.
   */
  private lastPermanentFlags: string[] | null = null;

  /**
   * The message count the most recent SELECT reported (`* n EXISTS`), or null
   * when no mailbox is selected or the server sent none. Reset on every
   * SELECT, like PERMANENTFLAGS. See {@link selectedMessageCount}.
   */
  // A relay selected by the slow dial path must not be tried a second time.
  private static readonly relayTried = new WeakSet<object>();
  private lastExists: number | null = null;
  private selectedIdentity: string | null = null;
  private rankedParts = new WeakMap<ImapMessageSummary, { identity: string; part: PreviewPartInfo | null }>();

  private constructor(conn: Deno.Conn, host = "") {
    this.conn = conn;
    this.buffer = new Uint8Array(64 * 1024);
    this.quotesSearchText = misreadsSearchLiterals(host);
  }

  /** This host gets non-ASCII search words in quotes. See {@link misreadsSearchLiterals}. */
  private readonly quotesSearchText: boolean;

  /** The command holding the socket, for {@link destroy} to report. Timed calls only. */
  private running: { phase: ImapPhase; startedMs: number; startedBytes: number } | null = null;
  /** When the running command last received a byte, or began. */
  private lastByteMs = 0;

  /**
   * Serialize a command body on the single IMAP socket. Each call awaits the
   * prior one's completion before its `fn` runs, so concurrent callers are
   * queued rather than racing on the shared read buffer / tag stream. Errors
   * propagate to *this* caller but never break the chain for the next one.
   */
  private runExclusive<T>(
    fn: () => Promise<T>,
    phase: ImapPhase | null = "other",
  ): Promise<T> {
    this.pending++;
    // Timed from the moment the command gets the socket, not from the moment
    // it was queued, so a wait behind another command is not charged twice.
    const timing = this.timing;
    const body = timing === null || phase === null ? fn : async () => {
      const startedMs = imapClockMs();
      const startedBytes = this.bytesRead;
      this.running = { phase, startedMs, startedBytes };
      this.lastByteMs = startedMs;
      try {
        return await fn();
      } finally {
        this.running = null;
        timing.addCommand(phase, imapClockMs() - startedMs, this.bytesRead - startedBytes);
      }
    };
    const run = this.commandChain.then(body, body);
    // Keep the chain alive regardless of this command's outcome.
    this.commandChain = run.then(() => {}, () => {});
    // Settle-only bookkeeping. Both handlers are supplied so this never becomes
    // an unhandled rejection of its own; the caller still gets `run` untouched.
    const done = () => {
      this.pending--;
    };
    run.then(done, done);
    return run;
  }

  /**
   * True while any command is queued or running on this socket.
   *
   * The one caller that needs this is a session deciding between a graceful
   * LOGOUT and {@link destroy}: LOGOUT is itself a command, so on a busy socket
   * it waits for work whose result nobody is going to read, which is how a
   * handler with a 17-second budget was measured returning at 25 to 36 seconds.
   */
  get busy(): boolean {
    return this.pending > 0;
  }

  /**
   * Open an authenticated IMAP session, retrying transient connection-limit
   * refusals with exponential back-off.
   *
   * Yahoo caps an account at 5 simultaneous IMAP connections (Fastmail/iCloud
   * have similar caps); concurrent MCP tool calls — or a server-side connection
   * still lingering after a prior LOGOUT — can transiently exceed the cap and
   * the server refuses the connect/greeting/AUTH. We retry such refusals.
   *
   * Back-off mirrors the web reference `connectImapWithRetry`
   * (apps/web/src/lib/email/imap.ts): up to 3 attempts, waiting
   * 5s → 10s before the 2nd and 3rd attempts (5_000 * 2^(attempt-1)).
   *
   * Genuine auth failures (bad credentials) throw {@link ImapAuthError} and are
   * NOT retried — they surface immediately so callers map them to
   * `imap_auth_failed`.
   */
  static async connect(cfg: ImapConnectConfig): Promise<ImapClient> {
    // client-api only (see first-party.ts): its session pool may answer with a
    // connection it already holds. The store is never opened for an MCP
    // request, so there this is one undefined read and the dial below runs
    // exactly as it always has.
    //
    // There is deliberately no MCP pool here. One shipped 2026-10-15 (PR #116)
    // and came out: Supabase ran nearly every call in its own isolate, so 5.8%
    // of calls reused a connection while every idle one held a slot against
    // Yahoo's 5-connection cap, and one workspace hit 25 connection_limit
    // errors in two minutes.
    const pooled = firstPartyContext.getStore()?.imapConnect;
    if (pooled) return await pooled(cfg, () => ImapClient.dial(cfg));

    // MCP uses per-mailbox Postgres leases on hosts that refuse connections
    // or stall under parallel load. Other hosts skip the database round trip.
    const cap = connectionCapFor(cfg.host);
    if (cap === null) return await ImapClient.dial(cfg);
    return await ImapClient.leasedConnect(cfg, cap);
  }

  /** Pause after a refusal while holding a lease, before queueing again: 2 s, then 4 s. */
  private static readonly LEASED_REFUSAL_PAUSE_MS = [2_000, 4_000];

  /**
   * {@link connectWithRetry} for a queued host: up to 3 logins, each one under
   * a lease, and the lease is given back (as a refusal, which lowers the
   * mailbox's cap) BEFORE the pause, so a refused call never sits on a slot
   * other calls could use. All attempts share one wait budget. A store that is
   * missing or failing hands back no-op leases, and then the pause is the old
   * 5 s / 10 s back-off, so the host sees exactly the old pattern.
   */
  private static async leasedConnect(cfg: ImapConnectConfig, cap: number): Promise<ImapClient> {
    const timing = currentImapTimings();
    const startedMs = imapClockMs();
    const deadlineMs = leaseClock.now() + LEASE_WAIT_MS;
    const maxAttempts = 3;
    let lastErr: unknown;
    if (timing) timing.connectStartedMs = startedMs;
    try {
      if (relayConfigured()) await refreshLearnedRelayHosts();
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        let lease: ImapLease;
        const queuedFromMs = leaseClock.now();
        try {
          lease = await acquireImapLease(cfg.host, cfg.email, { max: cap, deadlineMs });
        } catch (err) {
          if (err instanceof ImapMailboxBusyError) {
            // Recorded on the failure too, so a give-up shows its wait in the log line.
            if (timing) timing.leaseWaitMs += Math.max(0, leaseClock.now() - queuedFromMs);
            throw new ImapConnectionLimitError(err.message);
          }
          throw err;
        }
        if (timing) timing.leaseWaitMs += lease.waitedMs;
        try {
          if (timing) timing.connectAttempts += 1;
          const client = await ImapClient.connectOnceWithRelayFallback(cfg, timing);
          if (timing) timing.connects += 1;
          if (cfg.allowSearchPeer && lease.held && attempt === 1 && lease.waitedMs < 500 &&
              cfg.host.toLowerCase() === "imap.mail.yahoo.com" && cfg.security !== "starttls") {
            client.openSearchPeer = (signal) => ImapClient.trySearchPeer(cfg, signal);
          }
          client.releaseLease = () => lease.release();
          client.refuseLease = () => lease.refused();
          return client;
        } catch (err) {
          lastErr = err;
          if (!(err instanceof ImapConnectionLimitError)) {
            lease.release();
            throw err;
          }
          lease.refused();
          if (attempt === maxAttempts) break;
          const waitMs = lease.held
            ? ImapClient.LEASED_REFUSAL_PAUSE_MS[attempt - 1]
            : 5_000 * Math.pow(2, attempt - 1);
          // Never sleep past the budget only to give up: say so now.
          if (lease.held && leaseClock.now() + waitMs > deadlineMs) break;
          const sleptFromMs = imapClockMs();
          await new Promise((r) => setTimeout(r, waitMs));
          if (timing) timing.backoffMs += imapClockMs() - sleptFromMs;
        }
      }
    } finally {
      if (timing) {
        timing.connectMs += imapClockMs() - startedMs;
        timing.connectStartedMs = null;
      }
    }
    throw new ImapConnectionLimitError(
      `IMAP connection limit reached for ${cfg.host}: the server refused the connection ` +
        `(often the account's own mail apps hold its connections). ${
          lastErr instanceof Error ? lastErr.message : String(lastErr)
        }`,
    );
  }

  /** Only on a healthy leased primary. Forget the opener on close. */
  openSearchPeer?: (signal: AbortSignal) => Promise<ImapClient | null>;

  private static async trySearchPeer(cfg: ImapConnectConfig, signal: AbortSignal): Promise<ImapClient | null> {
    const timing = currentImapTimings();
    const started = imapClockMs();
    const lease = await acquireImapLease(cfg.host, cfg.email, {
      immediate: true,
      max: MAX_CONNECTIONS_PER_MAILBOX - 1,
    });
    if (!lease.held) return null;
    if (signal.aborted || lease.waitedMs >= 500) {
      lease.release();
      return null;
    }
    try {
      if (timing) {
        timing.leaseWaitMs = lease.waitedMs;
        timing.connectAttempts++;
      }
      // No connection-limit backoff or additional relay retry for speculative work.
      const peer = await ImapClient.connectOnce({ ...cfg, peerSignal: signal }, timing);
      peer.releaseLease = () => lease.release();
      peer.refuseLease = () => lease.refused();
      if (signal.aborted) {
        peer.destroy();
        return null;
      }
      if (timing) timing.connects++;
      return peer;
    } catch (error) {
      if (error instanceof ImapConnectionLimitError) lease.refused();
      else lease.release();
      return null;
    } finally {
      if (timing) timing.connectMs += imapClockMs() - started;
    }
  }

  /** The dial {@link connect} has always performed: timed connect-with-retry. */
  private static async dial(cfg: ImapConnectConfig): Promise<ImapClient> {
    const timing = currentImapTimings();
    if (timing === null) return await ImapClient.connectWithRetry(cfg, null);
    const startedMs = imapClockMs();
    timing.connectStartedMs = startedMs;
    try {
      return await ImapClient.connectWithRetry(cfg, timing);
    } finally {
      timing.connectMs += imapClockMs() - startedMs;
      timing.connectStartedMs = null;
    }
  }

  /** The retry loop behind {@link connect}; see there for the back-off rule. */
  private static async connectWithRetry(
    cfg: ImapConnectConfig,
    timing: ImapCallTimings | null,
  ): Promise<ImapClient> {
    const maxRetries = 3;
    let lastErr: unknown;
    // So a host the web app learned a minute ago is read through the relay here too.
    if (relayConfigured()) await refreshLearnedRelayHosts();

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        if (timing) timing.connectAttempts += 1;
        const client = await ImapClient.connectOnceWithRelayFallback(cfg, timing);
        if (timing) timing.connects += 1;
        return client;
      } catch (err) {
        lastErr = err;

        // Only the connection-limit / rate-limit class is retryable. Auth
        // failures and all other errors are permanent and rethrown at once.
        if (!(err instanceof ImapConnectionLimitError)) {
          throw err;
        }

        if (attempt < maxRetries) {
          const waitMs = 5_000 * Math.pow(2, attempt - 1); // 5s, 10s
          const sleptFromMs = imapClockMs();
          await new Promise((r) => setTimeout(r, waitMs));
          // Recorded so a retry that then SUCCEEDS is visible: it used to cost
          // the caller 5 or 15 seconds and leave nothing in the logs.
          if (timing) timing.backoffMs += imapClockMs() - sleptFromMs;
          continue;
        }
      }
    }

    // Retries exhausted on a connection-limit condition: surface a clear error.
    throw new ImapConnectionLimitError(
      `IMAP connection limit reached for ${cfg.host} after ${maxRetries} attempts: ${
        lastErr instanceof Error ? lastErr.message : String(lastErr)
      }`,
    );
  }

  /**
   * {@link connectOnce}, retried ONCE through the relay when the direct attempt
   * failed in a way a different egress address can fix
   * (see {@link shouldRetryImapThroughRelay}). When the relayed attempt works
   * the host is learned (relay-registry.ts) and every later connection goes
   * through the relay first. When it does not, the DIRECT error is what the
   * caller sees: it is the one that describes this mailbox.
   */
  private static async connectOnceWithRelayFallback(
    cfg: ImapConnectConfig,
    timing: ImapCallTimings | null,
  ): Promise<ImapClient> {
    try {
      return await ImapClient.connectOnce(cfg, timing, "auto");
    } catch (err) {
      // A listed CBC-only host (legacy-tls-bridge.ts) whose direct handshake just
      // failed is carried by the web app's TLS instead. Never for any other
      // host, and never before the normal attempt above.
      // A direct-only mailbox stays on our own egress, so never the bridge
      // either; a mailbox pinned to the relay never leaves the relay's address.
      const directOnly = directOnlyRoute(cfg.email, cfg.relayMode);
      const pinned = pinnedRelayFor(cfg.email, cfg.relayMode) !== null;
      if (!directOnly && !pinned && legacyTlsHost(cfg.host) && isLegacyTlsHandshakeFailure(err)) {
        return await ImapClient.connectViaLegacyTls(cfg, timing);
      }
      if (!directOnly && !pinned && err instanceof CharterHandshakeError) {
        return await ImapClient.connectViaLegacyTls(cfg, timing);
      }
      // A direct-only mailbox (MAIL_DIRECT_ONLY_LOGINS or relay_mode "direct")
      // never earns the relay retry, and a pinned one was relayed already.
      if (directOnly || pinned || !shouldRetryImapThroughRelay(cfg.host, err)) throw err;
      if (err instanceof Error && ImapClient.relayTried.has(err)) throw err;
      try {
        const client = await ImapClient.connectOnce(cfg, timing, "fallback");
        learnRelayHost(cfg.host, "imap", relayReason(err));
        return client;
      } catch (relayErr) {
        noteRelayFallbackFailed(cfg.host, "imap");
        console.warn("[mcp-server] relay_fallback: imap retry through the relay failed", {
          host: cfg.host,
          direct: relayReason(err),
          relayed: relayReason(relayErr),
        });
        throw err;
      }
    }
  }

  /**
   * The session through the legacy TLS bridge (legacy-tls-bridge.ts): the bridge
   * speaks TLS to the mail host, this side speaks plain IMAP to the bridge.
   */
  private static async connectViaLegacyTls(
    cfg: ImapConnectConfig,
    timing: ImapCallTimings | null,
  ): Promise<ImapClient> {
    const conn = await openLegacyTlsConn({
      host: cfg.host,
      port: cfg.port,
      protocol: "imap",
      mode: cfg.security === "starttls" ? "starttls" : "tls",
    });
    const client = new ImapClient(conn, cfg.host);
    try {
      return await ImapClient.greetAndLogin(client, conn as Deno.TcpConn, cfg, timing, imapClockMs());
    } catch (err) {
      client.close();
      if (client.passwordSent) markAfterPassword(err);
      throw err;
    }
  }

  /**
   * One connect attempt: open a TLS connection, read the greeting, and
   * authenticate with the password mechanism the server's capabilities allow
   * (SASL PLAIN unless they rule it out; see chooseImapPasswordMechanism).
   *
   * Throws {@link ImapConnectionLimitError} when the greeting or AUTH response
   * signals a transient connection/rate limit (retryable), and
   * {@link ImapAuthError} on genuine authentication failure (not retryable).
   *
   * `mode` "fallback" is the one retry through the relay; see
   * {@link connectOnceWithRelayFallback}.
   */
  private static async connectOnce(
    cfg: ImapConnectConfig,
    timing: ImapCallTimings | null = null,
    mode: "auto" | "fallback" = "auto",
  ): Promise<ImapClient> {
    const dialFromMs = imapClockMs();
    const startedMs = Date.now();
    const { conn, route } = await ImapClient.openTransport(cfg, mode);
    if (route === null) return await ImapClient.establish(conn, cfg, timing, dialFromMs);
    try {
      const client = await ImapClient.establish(conn, cfg, timing, dialFromMs);
      recordRelayUse({ protocol: "imap", host: cfg.host, route, outcome: "ok", ms: Date.now() - startedMs });
      return client;
    } catch (err) {
      if (route === "fallback" && mode === "auto" && err instanceof Error) ImapClient.relayTried.add(err);
      recordRelayUse({
        protocol: "imap",
        host: cfg.host,
        route,
        outcome: "host_refused",
        ms: Date.now() - startedMs,
        detail: relayReason(err),
      });
      throw err;
    }
  }

  /**
   * The socket a session is opened on, and whether the relay carries it.
   *
   * SSRF guard. The host on this row was public when the mailbox was
   * connected, but nothing stops its A record being repointed into a private
   * range afterwards, and this line is where that would be cashed in. The
   * guard resolves the name, refuses every non-public answer, and hands back
   * the address it approved so the socket lands there rather than on a name
   * that would be resolved a second time. See host-guard.ts, which is a
   * mirror of apps/web/src/lib/email/host-guard.ts — change one, change both.
   *
   * A relay-only host (smtp-relay.ts) is reached through the relay instead,
   * with no direct fallback: that host refuses sign-ins from our own egress,
   * and a direct attempt would come back looking like a wrong password. A host
   * the relay registry LEARNED is relayed too, but a relay that cannot carry it
   * falls back to the direct dial, which is no worse than before it was
   * learned. In "fallback" mode the relay is the whole point and a relay
   * failure is reported as it is. The guard's policy still runs on the name on
   * every path; the tunnel carries ciphertext, and the certificate is checked
   * against `cfg.host` exactly as it is on the direct path.
   */
  private static async openTransport(
    cfg: ImapConnectConfig,
    mode: "auto" | "fallback",
  ): Promise<{ conn: Deno.TcpConn; route: RelayRoute | null }> {
    const target = { host: cfg.host, port: cfg.port };
    // A direct-only mailbox (MAIL_DIRECT_ONLY_LOGINS or relay_mode "direct") is
    // dialled directly in "auto", whatever the host lists, the registry or
    // MAIL_RELAY_LOGINS say.
    const directOnly = mode === "auto" && directOnlyRoute(cfg.email, cfg.relayMode);
    // A mailbox pinned to the relay (relay_mode "relay") is always tunnelled,
    // and a relay that cannot carry it is final: see the throw below.
    const pinnedRelay = mode === "auto" ? pinnedRelayFor(cfg.email, cfg.relayMode) : null;
    const hostRelay = mode === "fallback" || directOnly ? null : pinnedRelay ?? imapRelayFor(cfg.host);
    // One mailbox login carried by the relay whatever its host (MAIL_RELAY_LOGINS;
    // see relayLoginListed). A preference: a relay that is down falls back below.
    const loginRelay = mode === "auto" && !directOnly && !hostRelay && relayLoginListed(cfg.email);
    const relay = mode === "fallback" || loginRelay ? relayForFallback() : hostRelay;
    if (mode === "fallback" && !relay) throw new RelayUnavailableError("relay not configured or suspended");
    if (relay) {
      const route: RelayRoute = mode === "fallback"
        ? "fallback"
        : loginRelay
        ? "listed"
        : relayRouteFor(cfg.host, "imap") ?? "listed";
      await guardRelayTarget(target, "imap");
      const startedMs = Date.now();
      try {
        return { conn: await connectThroughRelay(relay, target), route };
      } catch (err) {
        if (!(err instanceof RelayUnavailableError)) throw err;
        // A relay that refused this one target is healthy; see RelayTargetRefusedError.
        const relayDown = relayFailureIsRelayDown(err);
        if (relayDown) noteRelayFailure();
        recordRelayUse({
          protocol: "imap",
          host: cfg.host,
          route,
          outcome: relayDown ? "relay_down" : "host_refused",
          ms: Date.now() - startedMs,
          detail: err.message,
        });
        if (mode === "fallback" || pinnedRelay || relayOnlyHost(cfg.host)) throw err;
        console.warn("[mcp-server] relay: imap falling back to direct egress", { host: cfg.host, error: err.message });
      }
    }
    // BOL accepts some direct dials and silently drops others. A ten-second
    // wait before trying the existing guarded fallback consumed half the
    // search phase. Never override a pinned, listed or direct-only route.
    if (mode === "auto" && !directOnly && !relay && cfg.host.toLowerCase() === "imap.bol.com.br" &&
        relayForFallback() && !relayFallbackCoolingDown(cfg.host, "imap") && !relayRouteFor(cfg.host, "imap")) {
      const result = await firstOpenSocket(ImapClient.dialDirect(cfg), async () => {
        // Re-evaluate relay health and the target policy after the grace period.
        if (relayFallbackCoolingDown(cfg.host, "imap")) throw new RelayUnavailableError("relay cooling down");
        const backup = await ImapClient.openTransport(cfg, "fallback");
        return backup.conn;
      });
      if (result.viaRelay) console.info("[mcp-server] imap_slow_dial_recovered");
      return { conn: result.conn, route: result.viaRelay ? "fallback" : null };
    }
    const conn = await ImapClient.dialDirect(cfg);
    return { conn, route: null };
  }

  /**
   * The direct TCP dial, bounded by {@link IMAP_TCP_CONNECT_TIMEOUT_MS}.
   *
   * Deno.connect waits for the operating system's own connect timeout, around
   * two minutes, and a host that drops our packets would hold the tool call
   * that long before the relay retry even started. SMTP has bounded its dial
   * the same way all along (SMTP_TIMEOUT_MS in smtp-client.ts).
   */
  private static async dialDirect(cfg: ImapConnectConfig): Promise<Deno.TcpConn> {
    let refused = 0;
    const dial = dialRetryingRefusals(
      () => connectGuardedTcp({ host: cfg.host, port: cfg.port, protocol: "imap" }),
      { onRefused: () => refused++ },
    ).then((conn) => {
      if (refused > 0) console.log("[mcp-server] imap: connected after refused dials", { host: cfg.host, refused });
      return conn;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`IMAP connect to ${cfg.host}:${cfg.port} timed out after ${IMAP_TCP_CONNECT_TIMEOUT_MS}ms`)),
        IMAP_TCP_CONNECT_TIMEOUT_MS,
      );
    });
    try {
      return await Promise.race([dial, timeout]);
    } catch (err) {
      // A connect that lands after the timeout still owns a socket.
      dial.then((conn) => {
        try {
          conn.close();
        } catch { /* already closed */ }
      }).catch(() => {});
      throw err;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  /** Everything after the socket: TLS, greeting, STARTTLS, login, ID. */
  private static async establish(
    socket: Deno.TcpConn,
    cfg: ImapConnectConfig,
    timing: ImapCallTimings | null,
    dialFromMs: number,
  ): Promise<ImapClient> {
    let conn: Deno.TcpConn | Deno.TlsConn = socket;
    // The primary may finish during a speculative login. Close even if the
    // dial arrived late, and interrupt a pending TLS handshake or greeting.
    const signal = cfg.peerSignal;
    const cancel = () => {
      try { conn.close(); } catch { /* socket already closed */ }
    };
    if (signal?.aborted) {
      cancel();
      throw new Error("search_peer_cancelled");
    }
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      const tlsFromMs = imapClockMs();
      if (timing) timing.dialMs += tlsFromMs - dialFromMs;

      if (cfg.security !== "starttls") {
        // Implicit TLS on a PINNED address. Deno.connectTls cannot express this:
        // its `hostname` is both the dial target and the certificate name, so
        // pinning through it would check the certificate against an IP. startTls
        // separates the two — the peer comes from the socket, the certificate
        // name from this option — so the address stays pinned and certificate
        // validation is untouched. The eager handshake keeps the failure at the
        // connect step, where connectTls used to raise it.
        const tcp = conn as Deno.TcpConn;
        let tls: Deno.TlsConn;
        try {
          tls = await Deno.startTls(tcp, { hostname: cfg.host });
        } catch (err) {
          try {
            tcp.close();
          } catch { /* startTls may already have consumed the socket */ }
          throw err;
        }
        try {
          conn = tls;
          if (signal?.aborted) signal.throwIfAborted();
          await tls.handshake();
        } catch (err) {
          try {
            tls.close();
          } catch { /* nothing was spoken on it */ }
          if (err instanceof Error && charterHandshakeFailed(cfg.host, cfg.port, err)) {
            throw new CharterHandshakeError(err.message, { cause: err });
          }
          throw err;
        }
      }
      const authFromMs = imapClockMs();
      if (timing) timing.tlsMs += authFromMs - tlsFromMs;

      const client = new ImapClient(conn, cfg.host);
      try {
        return await ImapClient.greetAndLogin(client, conn, cfg, timing, authFromMs);
      } catch (err) {
        // Whatever failed, this socket is finished. Closing it matters most for a
        // read that timed out: left open, the stalled session keeps one of the
        // account's connection slots (Yahoo allows 5) while the relay retry opens
        // another.
        client.close();
        if (client.passwordSent) markAfterPassword(err);
        throw err;
      }
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  }

  /** The talking half of {@link establish}: greeting, STARTTLS, login, ID. */
  private static async greetAndLogin(
    client: ImapClient,
    conn: Deno.TcpConn | Deno.TlsConn,
    cfg: ImapConnectConfig,
    timing: ImapCallTimings | null,
    authFromMs: number,
  ): Promise<ImapClient> {
    // Server greeting: expect "* OK ...". A "* BYE" (or any non-OK greeting)
    // carrying a connection-limit marker means the account is over its cap —
    // retryable. Other non-OK greetings are a protocol error.
    const greeting = serverText(await client.readLine());
    if (!greeting.startsWith("* OK")) {
      client.close();
      if (isConnectionLimitResponse(greeting)) {
        throw new ImapConnectionLimitError(
          `IMAP connection refused at greeting: ${greeting.slice(0, 120)}`,
        );
      }
      throw new Error(`Unexpected IMAP greeting: ${greeting.slice(0, 80)}`);
    }

    if (cfg.security === "starttls") {
      const tag = client.nextTag();
      await client.write(`${tag} STARTTLS${CRLF}`);
      const response = await client.readTagged(tag);
      if (response.status !== "OK") {
        client.close();
        throw new Error("IMAP server refused STARTTLS");
      }
      conn = await upgradeAfterStartTls(conn, cfg.host) as Deno.TlsConn;
      client.conn = conn;
    }

    // The greeting's [CAPABILITY] only counts on implicit TLS; after STARTTLS
    // the pre-TLS list is void (RFC 3501 6.2.1), so login() asks again.
    const { resp, sent, mechanism } = await client.login(
      cfg.security === "starttls" ? null : greeting,
      cfg.email,
      cfg.password,
    );
    if (timing) timing.authMs += imapClockMs() - authFromMs;

    if (resp.status !== "OK") {
      client.close();
      // Nothing the server says goes into an error unredacted: a server that
      // echoes the rejected command would otherwise hand back the credential.
      const text = redactImapAuthText(resp.text, [cfg.email, cfg.password, xoauth2AccessToken(cfg.password), sent]);
      // Some servers report a connection-limit refusal as a NO/BYE on AUTH
      // rather than at the greeting (text like [OVERQUOTA]/[UNAVAILABLE]/
      // "too many connections"). Treat those as retryable; everything else is
      // a genuine credential failure.
      //
      // client-api only: a refusal that carries [AUTHENTICATIONFAILED] is
      // about the credentials whatever else its text says, so it is not
      // retried (15 s of back-off in front of a person, and two more failed
      // logins against a mailbox that may lock). The store is never open for
      // an MCP request, so there the classification is what it always was.
      const definitive = firstPartyContext.getStore() !== undefined &&
        /\[AUTHENTICATIONFAILED\]/i.test(resp.text);
      if (!definitive && isConnectionLimitLoginRefusal(resp.text)) {
        throw new ImapConnectionLimitError(
          `IMAP connection refused at auth: ${text}`,
        );
      }
      // client-api keeps its own answer: nobody should sit through the back-off there.
      if (
        firstPartyContext.getStore() === undefined &&
        await isThrottledNeteaseLogin(cfg.host, resp.text, cfg.signedInRecently)
      ) {
        console.warn("[imap] login throttled", { host: cfg.host, mechanism });
        throw new ImapConnectionLimitError(`IMAP connection refused at auth: ${text}`);
      }
      // The server's own words for a refused login were never kept anywhere,
      // so "wrong password" could not be told from "not from your address"
      // (a GMX mailbox that the web app could sign in to and this runtime
      // could not, 2026-11-09). `text` is already redacted of the address, the
      // password and the token; the tools/call line that follows names the inbox.
      console.warn("[imap] login refused", {
        host: cfg.host,
        mechanism,
        status: resp.status,
        text: text.slice(0, 200),
      });
      throw new ImapAuthError(
        mechanism === "PLAIN"
          ? `IMAP authentication failed: ${text}`
          : `IMAP authentication failed: ${text} (mechanism ${mechanism})`,
      );
    }
    client.capabilities = capabilitiesAfterAuth(resp);

    // NetEase refuses every SELECT from a client that has not sent ID, while
    // still answering LIST and STATUS; see imap-id.ts.
    if (imapServerWantsId(cfg.host, greeting)) {
      const idFromMs = imapClockMs();
      try {
        await client.identify();
      } catch (err) {
        client.close();
        throw err;
      }
      if (timing) timing.authMs += imapClockMs() - idFromMs;
    }
    return client;
  }

  /**
   * Send the RFC 2971 ID command and wait for its answer, whatever it is: a
   * server that does not know ID answers BAD and the session is no worse off.
   * Only called from connectOnce, before the session is handed to anyone, so
   * it does not take the command lock.
   */
  async identify(): Promise<void> {
    const tag = this.nextTag();
    await this.write(`${tag} ID ${IMAP_CLIENT_ID}${CRLF}`);
    await this.readTagged(tag);
  }

  /**
   * Choose the password mechanism from the server's capabilities and run it.
   * `greeting` is the server greeting when its [CAPABILITY] code may be
   * trusted (implicit TLS), else null, which costs one CAPABILITY round trip.
   * A server that will not list its capabilities keeps PLAIN, as always.
   */
  private async login(
    greeting: string | null,
    username: string,
    password: string,
  ): Promise<{
    resp: { status: "OK" | "NO" | "BAD"; text: string };
    sent: string;
    mechanism: ImapPasswordMechanism | "XOAUTH2";
  }> {
    // An OAuth sign-in (Zoho): no mechanism choice, no capability round trip.
    const accessToken = xoauth2AccessToken(password);
    if (accessToken !== null) {
      return { ...(await this.authenticateXoauth2(username, accessToken)), mechanism: "XOAUTH2" };
    }
    let caps = greeting ? parseImapCapabilities([greeting]) : null;
    if (!caps) {
      const capTag = this.nextTag();
      await this.write(`${capTag} CAPABILITY${CRLF}`);
      const capResp = await this.readTagged(capTag);
      caps = capResp.status === "OK"
        ? parseImapCapabilities([...capResp.untagged, capResp.text])
        : null;
    }
    const mechanism = chooseImapPasswordMechanism(caps);
    const first = await this.authenticatePassword(mechanism, username, password);
    // A PLAIN refused as a mechanism (T-Online) never reached the password
    // check: LOGIN on the same connection is the first real one.
    if (mechanism === "PLAIN" && shouldRetryPlainWithLogin(caps, first.resp.status, first.resp.text)) {
      return { ...(await this.authenticatePassword("LOGIN", username, password)), mechanism: "LOGIN" };
    }
    return { ...first, mechanism };
  }

  /**
   * SASL XOAUTH2 with an OAuth access token. The initial response goes inline
   * (SASL-IR, which Zoho advertises). A server that wants it on its own line
   * answers a bare "+"; a refused token is answered, per the mechanism, with
   * "+ <base64 JSON error>", to which the client must send an empty line
   * before the tagged NO arrives. Only called from connectOnce, before the
   * session is handed to anyone, so it does not take the command lock.
   */
  private async authenticateXoauth2(
    username: string,
    accessToken: string,
  ): Promise<{ resp: { status: "OK" | "NO" | "BAD"; text: string; untagged: string[] }; sent: string }> {
    this.passwordSent = true;
    const token = saslXoauth2Token(username, accessToken);
    const untagged: string[] = [];
    const tag = this.nextTag();
    await this.write(`${tag} AUTHENTICATE XOAUTH2 ${token}${CRLF}`);
    let tokenResent = false;
    for (let i = 0; i < 100; i++) {
      const line = await this.readLine();
      if (line.startsWith(`${tag} `)) {
        const m = /^\S+\s+(OK|NO|BAD)\s*(.*)$/.exec(line);
        const status = (m?.[1] as "OK" | "NO" | "BAD") ?? "BAD";
        const text = serverText(m?.[2] ?? line);
        // Untagged CAPABILITY lines ride along for capabilitiesAfterAuth.
        return { resp: { status, text, untagged }, sent: token };
      }
      if (line.startsWith("* ")) {
        untagged.push(line);
        continue;
      }
      if (line.startsWith("+")) {
        const payload = line.slice(1).trim();
        if (payload === "" && !tokenResent) {
          tokenResent = true;
          await this.write(`${token}${CRLF}`);
        } else {
          // The error challenge: answer with an empty response.
          await this.write(CRLF);
        }
        continue;
      }
      if (this.eofReached) throw new Error("IMAP connection closed during XOAUTH2");
    }
    throw new Error("IMAP server never answered XOAUTH2");
  }

  /**
   * Run one password exchange. Returns the tagged outcome and the token that
   * went on the wire (for redaction; "" when none did). Only called from
   * connectOnce, before the session is handed to anyone, so it does not take
   * the command lock.
   */
  private async authenticatePassword(
    mechanism: ImapPasswordMechanism,
    username: string,
    password: string,
  ): Promise<{ resp: { status: "OK" | "NO" | "BAD"; text: string }; sent: string }> {
    // From here on the server may already be judging the credential.
    this.passwordSent = true;
    if (mechanism === "LOGIN") {
      // RFC 3501 LOGIN: quoted strings, or synchronizing literals for anything
      // that is not printable ASCII. The line carries the password; it is never
      // logged, and the caller redacts anything the server echoes.
      const tag = this.nextTag();
      let pending = `${tag} LOGIN`;
      for (const value of [username, password]) {
        const arg = imapLoginArgument(value);
        if (arg.kind === "quoted") {
          pending += ` ${arg.text}`;
          continue;
        }
        await this.write(`${pending} {${arg.bytes.length}}${CRLF}`);
        pending = "";
        const refused = await this.readLiteralContinuation(tag);
        if (refused) return { resp: refused, sent: "" };
        await this.writeAll(arg.bytes);
      }
      await this.write(`${pending}${CRLF}`);
      return { resp: await this.readTagged(tag), sent: "" };
    }

    if (mechanism === "CRAM-MD5") {
      // RFC 2195: the password never crosses the wire, only an HMAC-MD5 of the
      // server's challenge keyed with it.
      const tag = this.nextTag();
      await this.write(`${tag} AUTHENTICATE CRAM-MD5${CRLF}`);
      let challenge = "";
      for (let i = 0; i < 100 && !challenge; i++) {
        const line = await this.readLine();
        if (line.startsWith("+")) {
          challenge = line;
          break;
        }
        if (line.startsWith(`${tag} `)) {
          const m = /^\S+\s+(OK|NO|BAD)\s*(.*)$/.exec(line);
          return {
            resp: { status: (m?.[1] as "OK" | "NO" | "BAD") ?? "BAD", text: serverText(m?.[2] ?? line) },
            sent: "",
          };
        }
        if (this.eofReached) throw new Error("IMAP connection closed during CRAM-MD5");
      }
      if (!challenge) throw new Error("IMAP server never sent a CRAM-MD5 challenge");
      const response = cramMd5Response(username, password, challenge);
      await this.write(`${response}${CRLF}`);
      return { resp: await this.readTagged(tag), sent: response };
    }

    // SASL PLAIN, UTF-8 octets (see saslPlainToken).
    const token = saslPlainToken(username, password);
    const tag = this.nextTag();
    await this.write(`${tag} AUTHENTICATE PLAIN ${token}${CRLF}`);
    // A server without SASL-IR may ignore the inline token, answer "+" and
    // wait for it on its own line. SurgeMail 8.2 does (probed 2026-11-24: no
    // answer in 30s to the inline form, a tagged NO in 0.5s to the two-step
    // one), and waiting only for the tagged line turned that into a timeout.
    const first = await this.readLiteralContinuation(tag);
    let resp: { status: "OK" | "NO" | "BAD"; text: string };
    if (first === null) {
      await this.write(`${token}${CRLF}`);
      resp = await this.readTagged(tag);
    } else {
      resp = first;
    }

    // A tagged BAD rejects the command rather than the credentials: the server
    // does not implement RFC 4959 (SASL-IR) and will not take the initial
    // response inline. Yandex answers "BAD AUTHENTICATE Command syntax error"
    // to the inline form. Retry the RFC 3501 two-step form on the same
    // connection; a NO is a genuine credential failure and is not retried.
    if (resp.status === "BAD") {
      const retryTag = this.nextTag();
      await this.write(`${retryTag} AUTHENTICATE PLAIN${CRLF}`);
      // Continuation is a bare "+" on Yandex, so don't require "+ ".
      const cont = await this.readLine();
      // A tagged answer instead of "+" refuses the mechanism itself (Coremail:
      // "NO AUTHENTICATE Not support mechanism", imap.lzu.edu.cn, 2026-12-09).
      // Hand it back so login() can try LOGIN on the same connection.
      const tagged = cont.startsWith(`${retryTag} `)
        ? /^\S+\s+(OK|NO|BAD)\s*(.*)$/.exec(cont)
        : null;
      if (tagged) {
        return { resp: { status: tagged[1] as "OK" | "NO" | "BAD", text: serverText(tagged[2]) }, sent: token };
      }
      if (!cont.startsWith("+")) {
        this.close();
        throw new ImapAuthError(
          `IMAP server refused SASL PLAIN: ${redactImapAuthText(serverText(cont).slice(0, 120), [username, password, token])}`,
        );
      }
      await this.write(`${token}${CRLF}`);
      resp = await this.readTagged(retryTag);
    }
    return { resp, sent: token };
  }

  /**
   * SELECT a mailbox.
   *
   * Throws "Mailbox not found: <name>" only when the server's answer says the
   * mailbox is not there, and {@link ImapSelectRefusedError} for every other
   * refusal. See {@link classifySelectFailure} for how the two are told apart.
   *
   * Also captures the untagged `* OK [PERMANENTFLAGS (...)]` response code,
   * which is the ONLY way to learn whether this mailbox accepts custom keywords
   * before trying to set one. See {@link permanentFlags}.
   *
   * Sent as EXAMINE (the same mailbox, opened read-only) inside a request from
   * a read-only key; see imap-read-only.ts. The reply has the same shape.
   */
  selectMailbox(mailbox: string): Promise<void> {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      this.lastPermanentFlags = null;
      this.lastExists = null;
      this.selectedIdentity = null;
      const command = imapSelectCommand();
      await this.write(`${tag} ${command} ${quoteMailbox(mailbox)}${CRLF}`);
      let resp = await this.readTagged(tag);
      // EXAMINE is mandatory in RFC 3501, but a server that answers it BAD
      // ("unknown command") must not cost a read-only key its reads: open the
      // mailbox the way it always was. Reads still fetch with BODY.PEEK, so
      // unread state is kept either way. NO is a real answer about the
      // mailbox and is classified below exactly as SELECT's would be.
      if (command === "EXAMINE" && resp.status === "BAD") {
        console.warn("[imap] EXAMINE refused BAD, falling back to SELECT", { text: resp.text.slice(0, 120) });
        const retryTag = this.nextTag();
        await this.write(`${retryTag} SELECT ${quoteMailbox(mailbox)}${CRLF}`);
        resp = await this.readTagged(retryTag);
      }
      if (resp.status !== "OK") {
        const failure = classifySelectFailure(mailbox, resp.status, resp.text);
        if (failure.kind === "not_found") {
          throw new Error(`Mailbox not found: ${mailbox}`);
        }
        throw new ImapSelectRefusedError(resp.status, failure.responseCode);
      }
      this.lastPermanentFlags = parsePermanentFlags(resp.untagged);
      this.lastExists = parseExists(resp.untagged);
      for (const line of resp.untagged) {
        const match = /^\* OK \[UIDVALIDITY ([1-9]\d*)\]/i.exec(line);
        if (match) this.selectedIdentity = JSON.stringify([mailbox, match[1]]);
      }
    }, "select");
  }

  /**
   * How many messages the selected mailbox held when it was SELECTed, or null
   * when the server did not say (RFC 3501 requires `* n EXISTS` in a SELECT
   * reply, so null means a server that left it out, and the caller falls back
   * to asking).
   *
   * Sequence numbers 1..n address those messages in ascending UID order
   * (RFC 3501 2.3.1.2), which is what lets a listing fetch "the newest N" as
   * the sequence range ending at n without first asking for every UID in the
   * mailbox. Only meaningful straight after the SELECT: it is a snapshot, not
   * a live count, and is not updated by later unsolicited EXISTS or EXPUNGE.
   */
  selectedMessageCount(): number | null {
    return this.lastExists;
  }

  /**
   * PERMANENTFLAGS reported by the last SELECT, or null when the server sent
   * none (which RFC 3501 says to read as "assume flags are permanent", i.e. as
   * an absence of information rather than a refusal).
   *
   * The value callers actually want out of this is whether the mailbox contains
   * `\*`, the server's statement that a client may invent keywords. Interpreting
   * it lives in label-target.ts's `permanentFlagsAllowKeyword` so the rule is
   * shared with the validators rather than restated per call site.
   */
  permanentFlags(): string[] | null {
    return this.lastPermanentFlags;
  }

  /**
   * UID SEARCH; returns matching UIDs (ascending). criteria e.g. "ALL", "UNSEEN".
   *
   * BUGFIX (2026-09-01): the criteria string used to be interpolated straight
   * into the command line and encoded as UTF-8 by `write`, which meant a search
   * term containing any character above U+007F (Norwegian ae/o/aa, French
   * accents, CJK, emoji) put raw multi-byte octets into an IMAP command line
   * that had declared no charset. RFC 3501 6.4.4 says a SEARCH whose operands
   * are not US-ASCII must name the encoding ("SEARCH CHARSET UTF-8 <key>
   * {n}CRLF<octets>"), and strict servers enforce it: Yahoo answered
   * "[BADCHARSET] UID SEARCH Unsupported text encoding" (production, Yahoo
   * IMAP, 2026-09-01T06:36:39Z) and ex4.mail.ovh.net answers "Command Error.
   * 11". Our user base is heavily Norwegian and European, so an accented search
   * term is an ordinary request, not an edge case.
   *
   * The pure-ASCII case is deliberately untouched, byte for byte and round trip
   * for round trip: it is essentially all live traffic, and this method is on
   * the path of every list, search, contact scan and draft lookup in the
   * product. Non-ASCII is detected first and is the ONLY thing that takes the
   * new, chattier path.
   *
   * DESIGN NOTE, why the split happens here and not in `toImapSearch`: a
   * criteria string reaches this method from several places, and only one of
   * them comes out of `toImapSearch`. index.ts also hand-builds
   * `HEADER Message-ID "<...>"` and the contact scanner's
   * `OR OR FROM "Q" TO "Q" CC "Q"`, where Q is a user-supplied name that is
   * every bit as likely to be "Bjorn" spelled properly. Returning a structured
   * operand list from `toImapSearch` would have fixed exactly one of those call
   * sites and left the others encoding raw octets. Parsing the assembled
   * criteria here fixes all of them at once, keeps `toImapSearch` a pure string
   * translator with its existing tests intact, and confines the change to this
   * file. See {@link splitSearchLiterals} for the tokenizer.
   */
  uidSearch(criteria: string): Promise<number[]> {
    return this.runExclusive(async () => {
      // The 99% path. No tokenizing, no CHARSET, no continuation round trip:
      // exactly the single write and single read this command has always done.
      if (!hasNonAscii(criteria)) {
        return await this.uidSearchAsciiUnlocked(criteria);
      }

      const segments = splitSearchLiterals(criteria);
      const quoted = this.quotesSearchText ? quoteSearchSegments(segments) : null;
      if (quoted !== null) {
        // One write, no continuation: there is no literal left in it.
        const resp = await this.uidSearchUtf8Unlocked([{ kind: "verbatim", text: quoted }]);
        if (resp.status === "OK") return resp.uids;
        if (!isCharsetRejection(resp.status, resp.text)) {
          throw new Error(`UID SEARCH failed: ${resp.text}`);
        }
        // Refused, so nothing was searched: carry on with the standard form.
        console.warn("[mcp-server] imap: quoted search text refused, sending a literal", {
          status: resp.status,
        });
      }

      const resp = await this.uidSearchUtf8Unlocked(segments);
      if (resp.status === "OK") return resp.uids;

      // A server that refuses the charset says so with [BADCHARSET] (RFC 3501
      // response code) or by rejecting the command form outright with a tagged
      // BAD. A plain NO with no BADCHARSET marker is an ordinary search failure
      // (mailbox state, syntax in the caller's `raw` escape hatch) and must not
      // be papered over by retrying a different query.
      if (!isCharsetRejection(resp.status, resp.text)) {
        throw new Error(`UID SEARCH failed: ${resp.text}`);
      }

      // One retry, with the non-ASCII operands folded to their nearest ASCII
      // spelling. This is an approximation and we only make it when it is still
      // recognisably the user's term: an operand that folds away completely
      // (CJK, emoji, Greek) would turn the search into a question nobody asked,
      // and silently returning the results of a different query is worse than
      // an honest failure. See foldSearchCriteriaToAscii.
      const folded = foldSearchCriteriaToAscii(criteria);
      // The second condition is a backstop, not a duplicate of the first. The
      // tokenizer only promotes operands it can identify, and one shape defeats
      // it: an unterminated quoted string arriving through the `raw` escape
      // hatch is copied through verbatim on purpose (rewriting malformed input
      // only makes the server's complaint harder to read), so a non-ASCII
      // character inside one is still there after folding. Retrying with it
      // would put exactly the raw octets this whole change exists to remove
      // back on the wire, so refuse instead.
      if (folded.lost.length > 0 || hasNonAscii(folded.criteria)) {
        const why = folded.lost.length > 0
          ? `the search term ${folded.lost.map((t) => `"${t}"`).join(", ")} ` +
            `has no ASCII equivalent to fall back to`
          : "part of the criteria is not a string operand this client can fold to ASCII";
        throw new Error(
          `UID SEARCH failed: this server rejected CHARSET UTF-8 (${resp.text.trim()}) and ` +
            `${why}, so the search was not run rather than run for something else`,
        );
      }
      return await this.uidSearchAsciiUnlocked(folded.criteria);
    }, "search");
  }

  /**
   * The original single-round-trip UID SEARCH, for criteria that are already
   * pure ASCII. Split out of {@link uidSearch} so the fast path and the folded
   * retry share one implementation and cannot drift apart. Unlocked: both
   * callers are already inside `runExclusive`.
   */
  private async uidSearchAsciiUnlocked(criteria: string): Promise<number[]> {
    const tag = this.nextTag();
    await this.write(`${tag} UID SEARCH ${criteria}${CRLF}`);
    const resp = await this.readTagged(tag, { idleTimeoutMs: SEARCH_IDLE_TIMEOUT_MS });
    if (resp.status !== "OK") {
      throw new Error(`UID SEARCH failed: ${resp.text}`);
    }
    const uids = parseSearchUids(resp.untagged);
    if (this.timing) this.timing.searchUidCount += uids.length;
    return uids;
  }

  /**
   * UID SEARCH CHARSET UTF-8, with every non-ASCII operand sent as a
   * synchronizing literal (RFC 3501 4.3): write up to and including "{n}CRLF",
   * wait for the server's "+" continuation, write exactly n octets, carry on
   * with the rest of the line.
   *
   * `n` is the UTF-8 BYTE count, which is the whole point of the exercise and
   * the classic way to get this wrong: "Bjorn" spelled with the Norwegian o is
   * 5 characters but 6 octets, and a literal that promises 5 leaves the sixth
   * octet sitting in the server's parser as the start of the next command. The
   * count therefore comes from the encoder, never from `String.length`.
   *
   * Returns the tagged outcome rather than throwing so the caller can tell a
   * charset refusal (retryable, folded) from a genuine failure. Unlocked: the
   * caller holds the command lock for the whole multi-step exchange, which is
   * what keeps another command from landing between our "{n}" and our octets.
   */
  private async uidSearchUtf8Unlocked(
    segments: ImapSearchSegment[],
  ): Promise<{ status: "OK" | "NO" | "BAD"; text: string; uids: number[] }> {
    const tag = this.nextTag();
    let pending = `${tag} UID SEARCH CHARSET UTF-8 `;

    for (const segment of segments) {
      if (segment.kind === "verbatim") {
        pending += segment.text;
        continue;
      }
      const bytes = this.encoder.encode(segment.value);
      await this.write(`${pending}{${bytes.length}}${CRLF}`);
      pending = "";

      const cont = await this.readLiteralContinuation(tag);
      if (cont !== null) {
        // The server refused the command at the continuation point. RFC 3501
        // says it does not read the literal in that case, so we must not send
        // the octets: the socket is already back at a command boundary and the
        // next command (our folded retry) can go out on a fresh tag.
        return { ...cont, uids: [] };
      }
      await this.writeAll(bytes);
    }

    await this.write(`${pending}${CRLF}`);
    const resp = await this.readTagged(tag, { idleTimeoutMs: SEARCH_IDLE_TIMEOUT_MS });
    const uids = resp.status === "OK" ? parseSearchUids(resp.untagged) : [];
    if (this.timing) this.timing.searchUidCount += uids.length;
    return {
      status: resp.status,
      text: resp.text,
      uids,
    };
  }

  /**
   * Wait for the "+" that authorises us to send a literal's octets.
   *
   * Returns null when the continuation arrived, or the tagged outcome when the
   * server rejected the command instead. Unsolicited untagged data (EXISTS,
   * EXPUNGE, RECENT) is legal at any point in a session and is skipped rather
   * than mistaken for a refusal; APPEND does not do this and has been fine, but
   * APPEND runs right after a SELECT while a search can be issued at any depth
   * of a long-lived session. The 100-line ceiling is only there so a
   * misbehaving server cannot spin this loop.
   */
  private async readLiteralContinuation(
    tag: string,
  ): Promise<{ status: "OK" | "NO" | "BAD"; text: string } | null> {
    for (let i = 0; i < 100; i++) {
      const line = await this.readLine();
      if (line.startsWith("+")) return null;
      if (line.startsWith(`${tag} `)) {
        const m = /^\S+\s+(OK|NO|BAD)\s*(.*)$/.exec(line);
        return { status: (m?.[1] as "OK" | "NO" | "BAD") ?? "BAD", text: serverText(m?.[2] ?? line) };
      }
      if (this.eofReached) {
        if (this.destroyed) throw destroyedError();
        throw new Error("IMAP connection closed before the literal continuation");
      }
      if (line.startsWith("* ")) continue;
      // Anything else is a protocol response we cannot act on. Treat it as a
      // refusal of this command rather than sending octets into a parser that
      // is plainly not waiting for them.
      return { status: "BAD", text: line };
    }
    throw new Error("IMAP server never sent a literal continuation");
  }

  /**
   * Write every byte of `bytes`, looping until the socket has taken them all.
   *
   * `Deno.Conn.write` is allowed to accept only part of the buffer. Command
   * lines do not loop (a short write on a small command line has never been
   * observed), but a literal is the one place where a partial write is not
   * merely a truncated command: the server is counting octets, so the missing
   * tail would be read as the beginning of the next command and desynchronise
   * the connection for the rest of its life. Every literal goes through here,
   * APPEND included — that one was still calling `conn.write` directly until
   * 2026-09-07, which silently truncated any Sent copy over a socket buffer.
   */
  private async writeAll(bytes: Uint8Array): Promise<void> {
    let offset = 0;
    while (offset < bytes.length) {
      const written = await this.writeSocket(bytes.subarray(offset));
      if (written <= 0) throw new Error("IMAP socket accepted no bytes of a literal");
      offset += written;
    }
  }

  /**
   * UID FETCH (FLAGS ENVELOPE BODYSTRUCTURE) for a set of UIDs.
   *
   * `includePreview` avoids downloading a body prefix when a caller only needs
   * envelope metadata to rank a larger candidate set. The returned summaries
   * still have a string preview (the empty string when it was not fetched), so
   * callers that expose a preview can fetch it only for their final page.
   *
   * This command only ever asks for envelope metadata and a 2KB body prefix, so
   * `maxLiteralBytes` is worth setting well below the default: a listing has no
   * business buffering a message-sized literal, whatever the server sends.
   */
  fetchSummaries(
    uids: number[],
    options: {
      includePreview?: boolean;
      briefPreview?: boolean;
      maxLiteralBytes?: number;
      gmailLabels?: boolean;
      envelopeOnly?: boolean;
      rank?: boolean;
      ranked?: Map<number, ImapMessageSummary>;
      /** Also parse ENVELOPE's cc list into `envelope.cc`. No extra FETCH item. */
      includeCc?: boolean;
    } = {},
  ): Promise<ImapMessageSummary[]> {
    if (uids.length === 0) return Promise.resolve([]);
    return this.runExclusive(async () => {
      // ENVELOPE and BODYSTRUCTURE are immutable for a UID within one
      // UIDVALIDITY. Always refresh FLAGS. A new selection, an incomplete
      // rank pass or a server that refuses the short form gets the full GET.
      const ranked = options.ranked;
      const reuse = ranked && this.selectedIdentity && uids.every(uid => {
        const row = ranked.get(uid);
        return row && row.uid === uid && this.rankedParts.get(row)?.identity === this.selectedIdentity;
      });
      const set = uids.join(",");
      const request = { ...options, ranked: reuse ? ranked : undefined };
      let resp = await this.fetchSummariesUnlocked("UID FETCH", set, request);
      if (resp.status !== "OK" && (request.ranked || request.envelopeOnly)) {
        resp = await this.fetchSummariesUnlocked("UID FETCH", set, { ...options, ranked: undefined, envelopeOnly: false });
      }
      if (resp.status !== "OK") {
        throw new Error(`UID FETCH failed: ${resp.text}`);
      }
      return resp.summaries;
    }, "fetch");
  }

  /**
   * FETCH the same summary as {@link fetchSummaries} for the messages at
   * sequence numbers `first`..`last` of the selected mailbox.
   *
   * This is the listing's way of getting "the newest N" in one command: the
   * range ends at the count SELECT reported, and each row carries its UID, so
   * no UID SEARCH has to run first. See {@link selectedMessageCount}.
   *
   * Resolves to null, rather than throwing, when the server answers NO or BAD.
   * A sequence number is only as good as the snapshot it was read from, and a
   * server may refuse a range that names a message another client has since
   * expunged (RFC 2180 4.1.2). That is a reason to go and ask by UID, which is
   * what the caller does, not a failure to report. Transport errors still throw.
   */
  fetchSummariesBySequence(
    first: number,
    last: number,
    options: { includePreview?: boolean; maxLiteralBytes?: number } = {},
  ): Promise<ImapMessageSummary[] | null> {
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first) {
      return Promise.resolve([]);
    }
    return this.runExclusive(async () => {
      const resp = await this.fetchSummariesUnlocked("FETCH", `${first}:${last}`, options);
      return resp.status === "OK" ? resp.summaries : null;
    }, "fetch");
  }

  /**
   * The one FETCH both summary methods issue, so the item list cannot drift
   * between "by UID" and "by sequence number". Unlocked: both callers hold
   * the command lock.
   */
  private async fetchSummariesUnlocked(
    verb: "UID FETCH" | "FETCH",
    set: string,
    options: {
      includePreview?: boolean;
      briefPreview?: boolean;
      maxLiteralBytes?: number;
      gmailLabels?: boolean;
      envelopeOnly?: boolean;
      rank?: boolean;
      ranked?: Map<number, ImapMessageSummary>;
      includeCc?: boolean;
    },
  ): Promise<{ status: "OK" | "NO" | "BAD"; text: string; summaries: ImapMessageSummary[] }> {
    const tag = this.nextTag();
    // `summaryPreviewItem()` is " BODY.PEEK[1]<0.2048>" for every MCP call;
    // only client-api can ask for a different size (first-party.ts).
    const previewPart = options.includePreview === false
      ? ""
      : summaryPreviewItem();
    // `summaryReferencesItem()` is "" for every MCP call (first-party.ts), and
    // so is `gmailSummaryItems()`.
    const metadata = options.ranked ? "" : options.envelopeOnly && !previewPart ? " ENVELOPE" : " ENVELOPE BODYSTRUCTURE";
    await this.write(
      `${tag} ${verb} ${set} (UID FLAGS${metadata}${previewPart}${summaryReferencesItem()}${
        this.gmailSummaryItems(options.gmailLabels === true)
      })${CRLF}`,
    );
    const before = this.bytesRead;
    const prefixBytes = previewPart === "" ? 0 : summaryPreviewBytes();
    const previewTails = new Map<number, string>();
    const resp = await this.readTagged(tag, {
      previewTails,
      previewPrefixBytes: prefixBytes,
      maxLiteralBytes: options.maxLiteralBytes,
      truncateLiteralBytes: SUMMARY_LITERAL_TRUNCATE_BYTES,
    });
    const retained = resp.untagged.reduce((n, line) => n + line.length, 0) +
      [...previewTails.values()].reduce((n, tail) => n + tail.length, 0);
    await chargeSummaryFetch(this.bytesRead - before, retained);
    const parseStart = performance.now();
    const summaries: ImapMessageSummary[] = [];
    const cut = new Map<number, PreviewCut>();
    if (resp.status === "OK") {
      for (const [index, line] of resp.untagged.entries()) {
        if (!/^\* \d+ FETCH /.test(line)) continue;
        const rank = options.rank && this.selectedIdentity ? { identity: this.selectedIdentity, part: null } : undefined;
        const parsed = parseFetchLine(line, options.includeCc === true, prefixBytes > 0 ? { prefixBytes, cut } : undefined,
          rank, options.ranked, this.rankedParts);
        if (!parsed) continue;
        if (rank) this.rankedParts.set(parsed, rank);
        const tail = previewTails.get(index);
        const entry = cut.get(parsed.uid);
        if (tail && entry) {
          parsed.preview = cleanPreviewFromBodyPart(entry.source + tail, entry.part);
          cut.delete(parsed.uid);
          const ticket = currentByteTicket();
          if (ticket) {
            ticket.previewReused++;
            ticket.previewDiscarded -= tail.length;
          }
        }
        summaries.push(parsed);
      }
    }
    finishSummaryParse(parseStart, summaries.length, retained);
    if (cut.size > 0 && !options.briefPreview) {
      const start = imapClockMs();
      try {
        await this.extendCutPreviewsUnlocked(summaries, cut, prefixBytes);
      } finally {
        if (this.timing) {
          this.timing.previewExtensions++;
          this.timing.previewExtensionMs += imapClockMs() - start;
        }
      }
    }
    return { status: resp.status, text: resp.text, summaries };
  }

  /**
   * The second look a preview gets when the prefix held no text at all.
   *
   * An HTML-only newsletter very often opens with 5-30 KB of `<style>`, so its
   * 2 KB prefix is CSS from end to end and previews as "" (CSS is never shown).
   * For those rows only, ONE more UID FETCH asks for the octets that follow
   * the prefix, up to {@link PREVIEW_EXTENDED_BYTES} in all, and the preview is
   * decoded again from prefix + continuation. Rows whose prefix had text cost
   * nothing, and a page of them costs one round trip, not one per row: that
   * is the bound that matters on Yahoo, where a round trip dominates. A row
   * still empty after it stays "": there is no text early enough to show.
   *
   * Failure here never fails the listing. A NO/BAD reply leaves the rows as
   * they were; a broken connection still throws, as any command would.
   */
  private async extendCutPreviewsUnlocked(
    summaries: ImapMessageSummary[],
    cut: Map<number, PreviewCut>,
    prefixBytes: number,
  ): Promise<void> {
    const more = PREVIEW_EXTENDED_BYTES - prefixBytes;
    if (more <= 0) return;
    const tag = this.nextTag();
    await this.write(`${tag} UID FETCH ${[...cut.keys()].join(",")} (UID BODY.PEEK[1]<${prefixBytes}.${more}>)${CRLF}`);
    const before = this.bytesRead;
    const resp = await this.readTagged(tag, {
      maxLiteralBytes: PREVIEW_EXTENDED_BYTES * 2,
      truncateLiteralBytes: more,
    });
    const retained = resp.untagged.reduce((n, line) => n + line.length, 0);
    await chargeSummaryFetch(this.bytesRead - before, retained);
    const parseStart = performance.now();
    if (resp.status !== "OK") return;
    const ticket = currentByteTicket();
    if (ticket) ticket.previewExtraBytes += this.bytesRead - before;
    const byUid = new Map(summaries.map((s) => [s.uid, s]));
    for (const line of resp.untagged) {
      if (!/^\* \d+ FETCH /.test(line)) continue;
      const continuation = parseContinuationLine(line);
      if (continuation === null) continue;
      const entry = cut.get(continuation.uid);
      const summary = byUid.get(continuation.uid);
      if (!entry || !summary) continue;
      summary.preview = cleanPreviewFromBodyPart(entry.source + continuation.source, entry.part);
    }
    finishSummaryParse(parseStart, cut.size, retained);
  }

  /** One metadata probe per batch/folder. BINARY.SIZE is the decoded size,
   * unlike the wire octets reported by BODYSTRUCTURE. */
  async batchSections(uid: number, batch: SectionBatch) {
    const ticket = currentByteTicket();
    const fallback = (reason: Parameters<NonNullable<typeof ticket>["sectionFallback"]>[0]) =>
      ticket?.sectionFallback(reason) ?? null;
    if (!this.hasCapability("BINARY")) return fallback("capability");
    if (batch.uids.length < 2) return fallback("single");
    if (!batch.uids.every(validUid) || !batch.uids.includes(uid)) return fallback("uid");
    return await this.runExclusive(async () => {
      if (batch.client !== this) {
        batch.client = this;
        batch.plans = new Map();
        batch.small = new Set();
        batch.failedProbe = false;
        const start = performance.now();
        const tag = this.nextTag();
        await this.write(tag + " UID FETCH " + batch.uids.join(",") + " (UID RFC822.SIZE BODYSTRUCTURE)" + CRLF);
        const before = this.bytesRead;
        const probe = await this.readTagged(tag, { truncateLiteralBytes: SUMMARY_LITERAL_TRUNCATE_BYTES });
        await chargeSummaryFetch(this.bytesRead - before, probe.untagged.reduce((n, line) => n + line.length, 0));
        if (ticket) {
          ticket.sectionProbes++;
          ticket.sectionProbeMs += performance.now() - start;
        }
        if (probe.status !== "OK") batch.failedProbe = true;
        for (const line of probe.untagged) {
          const attrs = sectionAttributes(line);
          if (Number(attrs.get("RFC822.SIZE")) <= 1024 * 1024) batch.small.add(Number(attrs.get("UID")));
          const plan = sectionPlan(attrs);
          if (plan) batch.plans.set(Number(attrs.get("UID")), plan);
        }
      }
      const plan = batch.plans?.get(uid);
      if (batch.failedProbe) return fallback("probe");
      if (!plan) return fallback(batch.small?.has(uid) ? "small" : "shape");
      const files = plan.map((_, i) => "BODY.PEEK[" + (i+2) + ".MIME] BINARY.SIZE[" + (i+2) + "]");
      const tag = this.nextTag();
      await this.write(tag + " UID FETCH " + uid +
        " (UID FLAGS BODY.PEEK[HEADER] BODY.PEEK[1.MIME] BODY.PEEK[1] " + files.join(" ") + ")" + CRLF);
      const resp = await this.readTagged(tag, { captureLiterals: true, beforeLiteral: reserveForIncomingBytes });
      if (resp.status !== "OK") return fallback("response");
      for (const line of resp.untagged) {
        const attrs = sectionAttributes(line);
        const flags = attrs.get("FLAGS");
        if (attrs.get("UID") !== String(uid) || !Array.isArray(flags)) continue;
        const part = (key: string) => {
          const v = attrs.get("BODY[" + key + "]");
          return typeof v === "string" && literalIndex(v) !== null ? resolveLiteral(v, resp.literals) : "";
        };
        const files = plan.map((encoded, i) => ({
          mime: part((i+2) + ".MIME"), encoded, size: Number(attrs.get("BINARY.SIZE[" + (i+2) + "]")),
        }));
        if (!files.every(f => Number.isSafeInteger(f.size) && f.size > 0 && f.size <= f.encoded * 0.75)) return fallback("size");
        return { flags: flags.filter((f): f is string => typeof f === "string"),
          header: part("HEADER"), mime: part("1.MIME"), body: part("1"), files };
      }
      return fallback("response");
    }, "fetch");
  }

  /** Read inline text without transferring a large attachment. A missing,
   * unsupported or oversized part must not turn into a definitive miss. */
  fetchSearchText(uid: number, budget: number) {
    return this.runExclusive(async () => {
      const probe = this.nextTag();
      await this.write(`${probe} UID FETCH ${uid} (UID BODYSTRUCTURE)${CRLF}`);
      const response = await this.readTagged(probe, { maxLiteralBytes: 65536 });
      if (response.status !== "OK") return null;
      const tree = response.untagged.map(sectionAttributes)
        .find(a => a.get("UID") === String(uid))?.get("BODYSTRUCTURE");
      const paths: string[] = [];
      let complete = true;
      let bytes = 0;
      function visit(node: Token | undefined, path: string, depth: number) {
        if (!Array.isArray(node) || depth > 12) { complete = false; return; }
        if (Array.isArray(node[0])) {
          const count = node.findIndex(v => !Array.isArray(v));
          if (count < 1) { complete = false; return; }
          const disposition = node[count + 2];
          if (Array.isArray(disposition) && /^attachment$/i.test(String(disposition[0]))) return;
          for (let i = 0; i < count; i++) visit(node[i], path ? path + "." + (i+1) : String(i+1), depth+1);
          return;
        }
        if (/^message$/i.test(String(node[0]))) complete = false;
        if (!/^text$/i.test(String(node[0])) || !/^(plain|html)$/i.test(String(node[1]))) return;
        const disposition = node[9];
        if (Array.isArray(disposition) && /^attachment$/i.test(String(disposition[0]))) return;
        const size = Number(node[6]);
        if (!Number.isSafeInteger(size) || size < 0 || bytes + size > budget || paths.length >= 8) {
          complete = false;
          return;
        }
        bytes += size;
        paths.push(path || "1");
      }
      visit(tree, "", 0);
      if (!paths.length) return null;
      const tag = this.nextTag();
      const items = paths.map(p => `BODY.PEEK[${p}.MIME] BODY.PEEK[${p}]`).join(" ");
      await this.write(`${tag} UID FETCH ${uid} (UID ${items})${CRLF}`);
      const resp = await this.readTagged(tag, {
        captureLiterals: true, maxLiteralBytes: budget, beforeLiteral: reserveForIncomingBytes,
      });
      if (resp.status !== "OK") return null;
      const attrs = resp.untagged.map(sectionAttributes).find(a => a.get("UID") === String(uid));
      if (!attrs) return null;
      const parts: string[] = [];
      for (const path of paths) {
        const mime = attrs.get(`BODY[${path}.MIME]`);
        const body = attrs.get(`BODY[${path}]`);
        if (typeof mime !== "string" || typeof body !== "string" || mime === "NIL" || body === "NIL") {
          complete = false;
          continue;
        }
        parts.push(resolveLiteral(mime, resp.literals) + resolveLiteral(body, resp.literals));
      }
      return { parts, complete };
    }, "fetch");
  }

  /**
   * UID FETCH the full raw RFC 822 message plus flags. Returns null if the UID
   * is not present in the FETCH response.
   *
   * `maxLiteralBytes` caps the raw message this call is willing to buffer,
   * defaulting to {@link DEFAULT_MAX_LITERAL_BYTES}; anything larger throws
   * {@link ImapMessageTooLargeError} instead of being read into memory. Callers
   * that only need headers or a small part should pass a far smaller budget so
   * a single outsized message cannot dominate the isolate's memory.
   *
   * The body is fetched in capture mode, which is what keeps this affordable:
   * the literal is decoded once and handed back as-is, rather than being escaped
   * into a quoted string, concatenated into a giant logical line, and then
   * unescaped again by the tokenizer (three extra copies of the whole message).
   */
  fetchMessageRaw(
    uid: number,
    options: { maxLiteralBytes?: number; asBytes?: boolean; onMiss?: (reason: "empty" | "malformed") => void } = {},
  ): Promise<ImapRawMessage | null> {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(`${tag} UID FETCH ${uid} (FLAGS BODY.PEEK[])${CRLF}`);
      const literalBytes: Uint8Array[] | undefined = options.asBytes ? [] : undefined;
      const resp = await this.readTagged(tag, {
        maxLiteralBytes: options.maxLiteralBytes,
        captureLiterals: true,
        literalBytes,
        // A whole message is the one literal big enough to matter: reserve
        // room for it in the isolate before reading it (MCPE-34).
        beforeLiteral: reserveForIncomingBytes,
      });
      if (resp.status !== "OK") {
        throw new Error(`UID FETCH failed: ${resp.text}`);
      }
      const line = resp.untagged.find((l) => /^\* \d+ FETCH /.test(l));
      if (!line) { options.onMiss?.("empty"); return null; }

      const open = line.indexOf("(");
      if (open === -1) { options.onMiss?.("malformed"); return null; }
      const tokens = tokenize(line.slice(open));
      const attrs = Array.isArray(tokens[0]) ? tokens[0] : tokens;

      let raw = "";
      let rawBytes: Uint8Array | undefined;
      let flags: string[] = [];
      for (let i = 0; i < attrs.length; i++) {
        const key = attrs[i];
        if (key === "FLAGS" && Array.isArray(attrs[i + 1])) {
          flags = (attrs[i + 1] as Token[]).filter((t): t is string => typeof t === "string");
        } else if (
          typeof key === "string" && key.startsWith("BODY[") &&
          typeof attrs[i + 1] === "string"
        ) {
          // In capture mode this is a placeholder standing in for the literal;
          // servers that answer with a plain quoted string come back unchanged.
          const value = attrs[i + 1] as string;
          raw = resolveLiteral(value, resp.literals);
          const index = literalIndex(value);
          if (literalBytes && index !== null) rawBytes = literalBytes[index];
        }
      }
      return rawBytes ? { raw, flags, rawBytes } : { raw, flags };
    }, "fetch");
  }

  /**
   * Does the server advertise this capability (as read off its answer to the
   * authentication; see `capabilities`)? client-api only: the `thread` op asks
   * for X-GM-EXT-1. Nothing on the MCP path calls it.
   */
  hasCapability(name: string): boolean {
    return this.capabilities?.has(name.toUpperCase()) === true;
  }

  /**
   * The Gmail items a summary FETCH adds: the thread id and message id in the
   * SAME command as the envelope (no extra round trip), plus the labels when
   * the caller asks. "" unless this is a client-api call that wants thread
   * headers AND the server advertises X-GM-EXT-1, so the command an MCP call
   * sends is the literal it has always been, on Gmail too.
   */
  private gmailSummaryItems(labels: boolean): string {
    if (!wantsThreadHeaders() || this.capabilities?.has("X-GM-EXT-1") !== true) return "";
    return labels ? " X-GM-THRID X-GM-MSGID X-GM-LABELS" : " X-GM-THRID X-GM-MSGID";
  }

  /**
   * `UID FETCH <uids> (X-GM-THRID X-GM-MSGID)`: Gmail's thread and message ids
   * for these UIDs of the selected mailbox, nothing else. client-api's `thread`
   * op only (it checks `hasCapability("X-GM-EXT-1")` first).
   */
  fetchGmailIds(uids: number[]): Promise<Array<{ uid: number; threadId: string; messageId: string }>> {
    if (uids.length === 0) return Promise.resolve([]);
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(`${tag} UID FETCH ${uids.join(",")} (X-GM-THRID X-GM-MSGID)${CRLF}`);
      const resp = await this.readTagged(tag, { maxLiteralBytes: 64 * 1024 });
      if (resp.status !== "OK") throw new Error(`UID FETCH failed: ${resp.text}`);
      const out: Array<{ uid: number; threadId: string; messageId: string }> = [];
      for (const line of resp.untagged) {
        if (!/^\* \d+ FETCH /.test(line)) continue;
        const uid = /\bUID (\d+)/.exec(line)?.[1];
        const threadId = /\bX-GM-THRID (\d+)/.exec(line)?.[1];
        const messageId = /\bX-GM-MSGID (\d+)/.exec(line)?.[1];
        if (uid && threadId) out.push({ uid: Number(uid), threadId, messageId: messageId ?? "" });
      }
      return out;
    }, "fetch");
  }

  /**
   * `UID FETCH <uids> (UID FLAGS INTERNALDATE BODY.PEEK[HEADER.FIELDS (...)])`:
   * the named header fields of each message, as one raw header block, with its
   * flags and arrival time. Subscription cleanup's scan (subscription-scan.ts)
   * is the only caller; it asks for From, the list headers, DKIM-Signature and
   * Authentication-Results, every instance of each, in message order.
   *
   * PEEK, so nothing is marked read. Field names are checked against the
   * RFC 5322 field-name grammar before they reach the command line. A NO/BAD
   * reply throws, as `fetchSummaries` does; a header block over
   * `maxLiteralBytes` throws {@link ImapMessageTooLargeError} with the socket
   * left aligned, so the caller may carry on with the next set.
   */
  fetchHeaderFields(
    uids: number[],
    fields: readonly string[],
    options: { maxLiteralBytes?: number; includeSize?: boolean; replyEnvelope?: boolean } = {},
  ): Promise<ImapHeaderFieldsRow[]> {
    if (uids.length === 0) return Promise.resolve([]);
    if (fields.length === 0 || fields.some((f) => !/^[A-Za-z0-9-]+$/.test(f))) {
      return Promise.reject(new Error("fetchHeaderFields: invalid field name"));
    }
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(
        `${tag} UID FETCH ${toUidSet(uids)} (UID FLAGS INTERNALDATE${options.replyEnvelope ? " ENVELOPE" : ""}${options.includeSize ? " RFC822.SIZE" : ""} BODY.PEEK[HEADER.FIELDS (${
          fields.map((f) => f.toUpperCase()).join(" ")
        })])${CRLF}`,
      );
      const resp = await this.readTagged(tag, { maxLiteralBytes: options.maxLiteralBytes ?? 1024 * 1024 });
      if (resp.status !== "OK") throw new Error(`UID FETCH failed: ${resp.text}`);
      const out: ImapHeaderFieldsRow[] = [];
      for (const line of resp.untagged) {
        if (!/^\* \d+ FETCH /.test(line)) continue;
        const row = parseHeaderFieldsFetchLine(line);
        if (row) out.push(row);
      }
      return out;
    }, "fetch");
  }

  /**
   * NOOP: one round trip that proves the connection is still alive and
   * authenticated. Used by client-api's session pool to validate a connection
   * that has sat idle before handing it out again; the MCP server, which
   * dials per call, never needs it. Throws when the server does not answer OK.
   */
  noop(): Promise<void> {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(`${tag} NOOP${CRLF}`);
      const resp = await this.readTagged(tag);
      if (resp.status !== "OK") throw new Error(`NOOP failed: ${resp.text}`);
    });
  }

  /**
   * True once the socket is known to be unusable (destroyed, or EOF seen).
   * Read by client-api's session pool when a lease is returned.
   */
  get dead(): boolean {
    return this.destroyed || this.eofReached;
  }

  /** Mark a message read by setting the \Seen flag. Best-effort. */
  markSeen(uid: number): Promise<void> {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(`${tag} UID STORE ${uid} +FLAGS (\\Seen)${CRLF}`);
      await this.readTagged(tag).catch(() => {});
    });
  }

  /**
   * APPEND a message to a mailbox, flagged \Seen (used to file a Sent copy).
   * Returns true on a tagged OK, false if the server rejects (e.g. the mailbox
   * does not exist). Uses an IMAP literal: send "{len}", await the "+" prompt,
   * then the raw bytes.
   */
  append(mailbox: string, message: string | Uint8Array): Promise<boolean> {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      // Bytes go out exactly as given: a relayed forward's Sent copy must be
      // the octets that were transmitted, not a UTF-8 re-encoding of them.
      const bytes = typeof message === "string" ? this.encoder.encode(message) : message;
      await this.write(`${tag} APPEND ${quoteMailbox(mailbox)} (\\Seen) {${bytes.length}}${CRLF}`);

      const cont = await this.readLine();
      if (!cont.startsWith("+")) {
        // Rejected before the literal (e.g. "<tag> NO [TRYCREATE]").
        return false;
      }

      // writeAll, not conn.write: an APPEND literal is the same octet-counted
      // payload as a SEARCH literal, and a short write here truncates the Sent
      // copy and desynchronises the connection. See writeAll's own note.
      await this.writeAll(bytes);
      await this.write(CRLF);
      const resp = await this.readTagged(tag);
      return resp.status === "OK";
    });
  }

  /**
   * Like append() but accepts a custom flags list and returns the assigned UID
   * when the server supports UIDPLUS (RFC 4315).
   *
   *   appendWithFlags("Drafts", mime, ["\\Draft", "\\Seen"])
   *     → { ok: true, uid: 42 }   // UIDPLUS supported
   *     → { ok: true, uid: undefined } // UIDPLUS not supported
   *     → { ok: false }               // server rejected the APPEND
   *
   * Used by the drafts tools (draft_create / draft_update) so the returned
   * draft_id can be encoded as "<folder>:<uid>".
   */
  appendWithFlags(
    mailbox: string,
    message: string | Uint8Array,
    flags: string[],
  ): Promise<{ ok: boolean; uid?: number }> {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      // Bytes go out exactly as given, as in append(): a draft whose recipient
      // headers were rewritten in place must keep every other octet it had.
      const bytes = typeof message === "string" ? this.encoder.encode(message) : message;
      const flagStr = flags.length ? ` (${flags.join(" ")})` : "";
      await this.write(
        `${tag} APPEND ${quoteMailbox(mailbox)}${flagStr} {${bytes.length}}${CRLF}`,
      );
      const cont = await this.readLine();
      if (!cont.startsWith("+")) {
        return { ok: false };
      }
      await this.writeAll(bytes);
      await this.write(CRLF);
      const resp = await this.readTagged(tag);
      if (resp.status !== "OK") return { ok: false };
      // Parse APPENDUID response code: [APPENDUID <uidvalidity> <uid>]
      const m = resp.text.match(/\[APPENDUID\s+\d+\s+(\d+)\]/i);
      return { ok: true, uid: m ? parseInt(m[1], 10) : undefined };
    });
  }

  // ── Phase-1+ low-level verbs (flags, MOVE, EXPUNGE, folders) ─────────────────
  // These are pure building blocks — no MCP tools call them yet (wired in later
  // phases). Each method mirrors the style of markSeen / append above.

  /**
   * Generic UID STORE flag setter/unsetter.
   *   mode "add"    → +FLAGS (flags…)
   *   mode "remove" → -FLAGS (flags…)
   * Use IMAP system flags like "\\Seen", "\\Flagged", "\\Deleted".
   * Accepts bulk UID sets (uids are compressed to a compact range string).
   */
  uidStore(uids: number[], flags: string[], mode: "add" | "remove"): Promise<void> {
    if (uids.length === 0) return Promise.resolve();
    return this.runExclusive(() => this.uidStoreUnlocked(uids, flags, mode));
  }

  /** Unlocked UID STORE — only call while holding the command lock. */
  private async uidStoreUnlocked(
    uids: number[],
    flags: string[],
    mode: "add" | "remove",
  ): Promise<void> {
    const tag = this.nextTag();
    const uidSet = toUidSet(uids);
    const modePrefix = mode === "add" ? "+" : "-";
    const flagList = flags.join(" ");
    await this.write(`${tag} UID STORE ${uidSet} ${modePrefix}FLAGS (${flagList})${CRLF}`);
    const resp = await this.readTagged(tag);
    if (resp.status !== "OK") {
      throw new Error(`UID STORE failed: ${resp.text}`);
    }
  }

  /**
   * Gmail over IMAP (X-GM-EXT-1) only: add or remove Gmail LABELS on messages
   * of the selected mailbox, `UID STORE <set> ±X-GM-LABELS.SILENT (<labels>)`.
   * System labels go as Gmail spells them (`\\Inbox`); any other label is sent
   * as a quoted, modified-UTF-7 encoded name. The message keeps its UID in the
   * selected mailbox, which is what makes this the way to archive a message
   * addressed by its All Mail UID (imap-gmail-relocate.ts).
   */
  uidStoreGmailLabels(uids: number[], labels: string[], mode: "add" | "remove"): Promise<void> {
    if (uids.length === 0 || labels.length === 0) return Promise.resolve();
    const list = labels.map((label) => (/^\\[A-Za-z]+$/.test(label) ? label : quoteMailbox(label))).join(" ");
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(`${tag} UID STORE ${toUidSet(uids)} ${mode === "add" ? "+" : "-"}X-GM-LABELS.SILENT (${list})${CRLF}`);
      const resp = await this.readTagged(tag);
      if (resp.status !== "OK") {
        throw new Error(`UID STORE failed: ${resp.text}`);
      }
    });
  }

  /**
   * UID COPY messages to a destination mailbox.
   * Accepts bulk UID sets.
   *
   * Resolves to source-uid → destination-uid, read from the COPYUID response
   * code a UIDPLUS server (RFC 4315) sends. Empty when the server sent none;
   * callers must treat that as "unknown", never as "not copied".
   */
  uidCopy(uids: number[], targetMailbox: string): Promise<Map<number, number>> {
    if (uids.length === 0) return Promise.resolve(new Map());
    return this.runExclusive(() => this.uidCopyUnlocked(uids, targetMailbox));
  }

  /** Unlocked UID COPY — only call while holding the command lock. */
  private async uidCopyUnlocked(
    uids: number[],
    targetMailbox: string,
  ): Promise<Map<number, number>> {
    const tag = this.nextTag();
    const uidSet = toUidSet(uids);
    await this.write(`${tag} UID COPY ${uidSet} ${quoteMailbox(targetMailbox)}${CRLF}`);
    const resp = await this.readTagged(tag);
    if (resp.status !== "OK") {
      throw new Error(`UID COPY failed: ${resp.text}`);
    }
    return parseCopyUid([resp.text, ...resp.untagged], uids);
  }

  /**
   * UID MOVE messages to a destination mailbox (RFC 6851).
   * Falls back to COPY + STORE \\Deleted + UID EXPUNGE on servers that lack MOVE.
   * Accepts bulk UID sets.
   *
   * The whole sequence (MOVE, or the COPY→STORE→EXPUNGE fallback) runs inside a
   * SINGLE exclusive lock so the fallback steps stay atomic relative to other
   * commands; the steps call the *Unlocked helpers to avoid re-acquiring the
   * lock (which would deadlock on the chain this call already holds).
   *
   * Resolves to source-uid → destination-uid from COPYUID (RFC 4315): on MOVE
   * it arrives as an untagged `* OK [COPYUID ...]` (RFC 6851 section 4.3) or on
   * the tagged OK, on the fallback it comes back on the UID COPY. Empty when
   * the server is not UIDPLUS; the move still happened.
   */
  uidMove(uids: number[], targetMailbox: string): Promise<Map<number, number>> {
    if (uids.length === 0) return Promise.resolve(new Map());
    return this.runExclusive(async () => {
      const uidSet = toUidSet(uids);
      const moveTag = this.nextTag();
      await this.write(`${moveTag} UID MOVE ${uidSet} ${quoteMailbox(targetMailbox)}${CRLF}`);
      const moveResp = await this.readTagged(moveTag);
      if (moveResp.status === "OK") {
        return parseCopyUid([moveResp.text, ...moveResp.untagged], uids);
      }
      // Server doesn't support RFC 6851 MOVE — fall back: COPY → \\Deleted → EXPUNGE.
      // Without UIDPLUS the EXPUNGE may have to be folder-wide; refuse here,
      // before the COPY, when that would take other messages with it.
      if (!this.hasCapability("UIDPLUS")) {
        const others = await this.otherDeletedUnlocked(uids);
        if (others.length > 0) throw new ExpungeWouldRemoveOthersError(others.length);
      }
      const copied = await this.uidCopyUnlocked(uids, targetMailbox);
      await this.uidStoreUnlocked(uids, ["\\Deleted"], "add");
      await this.uidExpungeUnlocked(uids);
      return copied;
    });
  }

  /**
   * Expunge only the given UIDs (RFC 4315 UID EXPUNGE).
   *
   * A server without UIDPLUS refuses UID EXPUNGE, and its only alternative, a
   * plain EXPUNGE, permanently removes EVERY message in the folder flagged
   * \\Deleted, including ones another mail client flagged and has not yet
   * expunged. So the plain EXPUNGE runs only when a UID SEARCH DELETED shows
   * nothing but our own UIDs flagged. Otherwise our \\Deleted flags are taken
   * back off and {@link ExpungeWouldRemoveOthersError} is thrown: nothing is
   * removed. (Another client could flag a message between that SEARCH and the
   * EXPUNGE; the window is one round trip.)
   * The calling code must have already marked the UIDs \\Deleted before calling this.
   */
  uidExpunge(uids: number[]): Promise<void> {
    if (uids.length === 0) return Promise.resolve();
    return this.runExclusive(() => this.uidExpungeUnlocked(uids));
  }

  /** Unlocked UID EXPUNGE — only call while holding the command lock. */
  private async uidExpungeUnlocked(uids: number[]): Promise<void> {
    const uidSet = toUidSet(uids);
    const tag = this.nextTag();
    await this.write(`${tag} UID EXPUNGE ${uidSet}${CRLF}`);
    const resp = await this.readTagged(tag);
    if (resp.status !== "OK") {
      // RFC 4315 UID EXPUNGE not supported. A plain EXPUNGE is safe only when
      // nothing but our own UIDs is flagged \\Deleted in this folder.
      const others = await this.otherDeletedUnlocked(uids);
      if (others.length > 0) {
        await this.uidStoreUnlocked(uids, ["\\Deleted"], "remove").catch(() => {});
        throw new ExpungeWouldRemoveOthersError(others.length);
      }
      const fallbackTag = this.nextTag();
      await this.write(`${fallbackTag} EXPUNGE${CRLF}`);
      await this.readTagged(fallbackTag).catch(() => {});
    }
  }

  /**
   * UIDs flagged \\Deleted in the selected folder other than `uids`: what a
   * plain EXPUNGE would remove beyond the caller's own messages. A SEARCH that
   * fails throws, so the caller never falls through to the EXPUNGE blind.
   */
  private async otherDeletedUnlocked(uids: number[]): Promise<number[]> {
    const mine = new Set(uids);
    return (await this.uidSearchAsciiUnlocked("DELETED")).filter((uid) => !mine.has(uid));
  }

  /**
   * LIST all mailboxes matching the given pattern (default: all).
   * Returns mailboxes sorted by name.
   */
  listMailboxes(pattern = "*"): Promise<ImapMailboxInfo[]> {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(`${tag} LIST "" ${quoteListPattern(pattern)}${CRLF}`);
      const resp = await this.readTagged(tag);
      if (resp.status !== "OK") {
        throw new Error(`LIST failed: ${resp.text}`);
      }
      return parseListLines(resp.untagged);
    }, "list");
  }

  /** True when the server advertised LIST-STATUS (RFC 5819) after login. */
  supportsListStatus(): boolean {
    return this.capabilities?.has("LIST-STATUS") === true;
  }

  /**
   * LIST every mailbox and get its message counts in the same reply
   * (`LIST "" "*" RETURN (STATUS (MESSAGES UNSEEN))`, RFC 5819).
   *
   * One round trip where a listing with counts used to be one LIST and then a
   * STATUS per mailbox. Only call it when {@link supportsListStatus} is true.
   *
   * Three outcomes, so the caller can always fall back to the commands it
   * used before:
   *   * null: the server refused the command. Nothing was learned; issue a
   *     plain LIST.
   *   * `counts: null`: the mailboxes are good, but a STATUS line could not be
   *     read or named a mailbox the LIST did not, so none of them is trusted.
   *   * `counts`: a map from mailbox name to its counts. A mailbox ABSENT from
   *     the map got no usable STATUS line (the RFC has the server leave out a
   *     mailbox it cannot STATUS) and is the caller's to ask about.
   *
   * The mailbox list itself is exactly what {@link listMailboxes} returns for
   * the same LIST lines: one parser, {@link parseListLines}, serves both.
   */
  listMailboxesWithStatus(): Promise<
    { mailboxes: ImapMailboxInfo[]; counts: Map<string, ImapMailboxCounts> | null } | null
  > {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(`${tag} LIST "" "*" RETURN (STATUS (MESSAGES UNSEEN))${CRLF}`);
      const resp = await this.readTagged(tag);
      if (resp.status !== "OK") return null;

      const mailboxes = parseListLines(resp.untagged);
      const listed = new Set(mailboxes.map((mb) => mb.name));
      let counts: Map<string, ImapMailboxCounts> | null = new Map();
      for (const line of resp.untagged) {
        if (!/^\* STATUS\b/.test(line)) continue;
        const name = statusLineMailbox(line);
        const known = name === null
          ? null
          : listed.has(name)
          ? name
          : mailboxes.find((mb) => sameMailboxName(mb.name, name))?.name ?? null;
        if (known === null) {
          counts = null;
          break;
        }
        // Both figures or neither: a line that reports only one of them is not
        // an answer to the question a STATUS command would have asked.
        if (/\bMESSAGES\s+\d+/.test(line) && /\bUNSEEN\s+\d+/.test(line)) {
          const status = statusFromLine(line);
          counts.set(known, { messages: status.messages, unseen: status.unseen });
        }
      }
      return { mailboxes, counts };
    }, "list");
  }

  /**
   * STATUS a single mailbox — returns message/unseen/recent counts and UID info.
   */
  mailboxStatus(mailbox: string): Promise<ImapMailboxStatus> {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(
        `${tag} STATUS ${quoteMailbox(mailbox)} (MESSAGES UNSEEN RECENT UIDNEXT UIDVALIDITY)${CRLF}`,
      );
      const resp = await this.readTagged(tag);
      if (resp.status !== "OK") {
        throw new Error(`STATUS failed for "${mailbox}": ${resp.text}`);
      }
      return statusFromLine(resp.untagged.find((l) => /^\* STATUS\b/.test(l)));
    }, "status");
  }

  /**
   * STATUS for change detection: the counters {@link mailboxStatus} reads,
   * plus HIGHESTMODSEQ when the server advertises CONDSTORE or QRESYNC (RFC
   * 7162), which moves on ANY change to the mailbox including a flag change.
   * `highestModSeq` is null on a server without it. A new method rather than
   * a new item on `mailboxStatus`, so the command every existing caller sends
   * stays byte for byte what it was. Used by client-api's `status` op only.
   */
  mailboxChangeState(
    mailbox: string,
  ): Promise<ImapMailboxStatus & { highestModSeq: string | null }> {
    return this.runExclusive(async () => {
      const condstore = this.capabilities?.has("CONDSTORE") === true ||
        this.capabilities?.has("QRESYNC") === true;
      const tag = this.nextTag();
      await this.write(
        `${tag} STATUS ${quoteMailbox(mailbox)} (MESSAGES UNSEEN UIDNEXT UIDVALIDITY` +
          `${condstore ? " HIGHESTMODSEQ" : ""})${CRLF}`,
      );
      const resp = await this.readTagged(tag);
      if (resp.status !== "OK") {
        throw new Error(`STATUS failed for "${mailbox}": ${resp.text}`);
      }
      const line = resp.untagged.find((l) => /^\* STATUS\b/.test(l));
      const modSeq = line ? /\bHIGHESTMODSEQ\s+(\d+)/.exec(line) : null;
      return { ...statusFromLine(line), highestModSeq: modSeq ? modSeq[1] : null };
    }, "status");
  }

  /**
   * `FETCH first:last (UID FLAGS)` on the SELECTED mailbox, as one compact
   * string (`uid:flag,flag;uid:...`, flags sorted), or null when the server
   * refuses the range. No envelope, no body: a few dozen bytes per message.
   *
   * Used by client-api's `status` op only, and only on a server WITHOUT
   * CONDSTORE, where STATUS cannot see a star set from another mail client:
   * the caller hashes this for the newest messages of a folder. A new method,
   * so no command an existing caller sends changes.
   */
  flagsBySequence(first: number, last: number): Promise<string | null> {
    if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first) {
      return Promise.resolve("");
    }
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(`${tag} FETCH ${first}:${last} (UID FLAGS)${CRLF}`);
      const resp = await this.readTagged(tag);
      if (resp.status !== "OK") return null;
      const rows: string[] = [];
      for (const line of resp.untagged) {
        if (!/^\* \d+ FETCH /.test(line)) continue;
        const uid = /\bUID (\d+)/.exec(line);
        const flags = /\bFLAGS \(([^)]*)\)/.exec(line);
        if (!uid) continue;
        rows.push(`${uid[1]}:${(flags?.[1] ?? "").split(/\s+/).filter(Boolean).sort().join(",")}`);
      }
      return rows.join(";");
    }, "fetch");
  }

  /**
   * STATUS several mailboxes, sending the commands up to
   * {@link STATUS_PIPELINE_DEPTH} at a time instead of waiting for each
   * answer before sending the next.
   *
   * Each command is byte for byte the one {@link mailboxStatus} sends. What
   * changes is only that the next one does not wait for the previous reply,
   * so twenty-five counts cost three round trips instead of twenty-five.
   *
   * ── This stays inside the `runExclusive` contract ─────────────────────────
   * The whole batch is ONE exclusive command body: it takes the lock once,
   * writes, reads every tagged completion it is owed, and only then lets the
   * next caller in. No other command can land between its write and its
   * reads, which is the interleaving the lock exists to prevent (and the one
   * a `Promise.allSettled` STATUS fan-out once caused). Nothing here runs two
   * command bodies at once.
   *
   * ── One entry per mailbox, in order ───────────────────────────────────────
   *   * a status: the server answered OK with a STATUS line for THAT mailbox.
   *   * null: the server answered NO or BAD (a \Noselect name, no permission),
   *     the name could not be sent at all, or the connection failed. These are
   *     the cases where `mailboxStatus` rejects.
   *   * "unsure": the reply was complete but cannot be attributed with
   *     certainty: no STATUS line under an OK, a STATUS line naming a
   *     different mailbox, or completions that came back out of order. The
   *     socket is still in step, so the caller asks again with a plain
   *     {@link mailboxStatus}, and the old path decides. Never returned once
   *     the connection has failed: see the end of the method.
   */
  mailboxStatusPipelined(
    mailboxes: string[],
  ): Promise<Array<ImapMailboxStatus | null | "unsure">> {
    if (mailboxes.length === 0) return Promise.resolve([]);
    return this.runExclusive(async () => {
      const results: Array<ImapMailboxStatus | null | "unsure"> = mailboxes.map(() => null);
      let broken = false;
      for (let start = 0; start < mailboxes.length; start += STATUS_PIPELINE_DEPTH) {
        const batch: Array<{ index: number; tag: string }> = [];
        let wire = "";
        for (let i = start; i < Math.min(mailboxes.length, start + STATUS_PIPELINE_DEPTH); i++) {
          let quoted: string;
          try {
            quoted = quoteMailbox(mailboxes[i]);
          } catch {
            // A name that may not go on the wire: null, as mailboxStatus rejects.
            continue;
          }
          const tag = this.nextTag();
          batch.push({ index: i, tag });
          wire += `${tag} STATUS ${quoted} (MESSAGES UNSEEN RECENT UIDNEXT UIDVALIDITY)${CRLF}`;
        }
        if (batch.length === 0) continue;

        const read: Array<{ index: number; resp: ImapTaggedResponse }> = [];
        // Completions that turned up while reading for an EARLIER tag. A server
        // is allowed to finish pipelined commands in any order; none does for
        // STATUS, and if one ever did, the untagged lines could no longer be
        // paired with their command by position.
        const early = new Set<string>();
        try {
          await this.writeAll(this.encoder.encode(wire));
          for (let b = 0; b < batch.length; b++) {
            if (early.has(batch[b].tag)) continue;
            const resp = await this.readTagged(batch[b].tag);
            for (const line of resp.untagged) {
              const stray = /^(\S+) (?:OK|NO|BAD)\b/.exec(line)?.[1];
              if (stray && batch.some((later, at) => at > b && later.tag === stray)) {
                early.add(stray);
              }
            }
            read.push({ index: batch[b].index, resp });
          }
        } catch {
          // The connection timed out or closed mid-batch. Whatever was not
          // read stays null, and nothing more is written to this socket.
          broken = true;
        }

        for (const { index, resp } of read) {
          if (early.size > 0) {
            results[index] = "unsure";
            continue;
          }
          if (resp.status !== "OK") continue;
          const line = resp.untagged.find((l) => /^\* STATUS\b/.test(l));
          const named = line === undefined ? null : statusLineMailbox(line);
          results[index] = named !== null && sameMailboxName(named, mailboxes[index])
            ? statusFromLine(line)
            : "unsure";
        }
        if (early.size > 0) {
          for (const { index, tag } of batch) if (early.has(tag)) results[index] = "unsure";
        }
        if (broken) break;
      }
      // After a transport failure the socket may still deliver replies to
      // commands nobody is reading for, so it is no longer a place to ask a
      // question again: a re-ask could be answered by a stale line for a
      // different mailbox. What was in doubt is left unknown instead.
      return broken ? results.map((r) => (r === "unsure" ? null : r)) : results;
    }, "status");
  }

  /** CREATE a new mailbox. Throws on server error. */
  createMailbox(mailbox: string): Promise<void> {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(`${tag} CREATE ${quoteMailbox(mailbox)}${CRLF}`);
      const resp = await this.readTagged(tag);
      if (resp.status !== "OK") {
        throw new Error(`CREATE failed for "${mailbox}": ${resp.text}`);
      }
    });
  }

  /** DELETE a mailbox. Throws on server error. */
  deleteMailbox(mailbox: string): Promise<void> {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(`${tag} DELETE ${quoteMailbox(mailbox)}${CRLF}`);
      const resp = await this.readTagged(tag);
      if (resp.status !== "OK") {
        throw new Error(`DELETE failed for "${mailbox}": ${resp.text}`);
      }
    });
  }

  /** RENAME a mailbox. Throws on server error. */
  renameMailbox(from: string, to: string): Promise<void> {
    return this.runExclusive(async () => {
      const tag = this.nextTag();
      await this.write(`${tag} RENAME ${quoteMailbox(from)} ${quoteMailbox(to)}${CRLF}`);
      const resp = await this.readTagged(tag);
      if (resp.status !== "OK") {
        throw new Error(`RENAME failed from "${from}" to "${to}": ${resp.text}`);
      }
    });
  }

  /**
   * Send LOGOUT and close the socket. Best-effort; always closes.
   * Serialized like every other command so it can't race a still-in-flight
   * command on the shared socket; the close() in finally always runs.
   *
   * `background` is set by a caller that is not going to wait for the reply
   * (releaseImapClient in imap-session.ts). It changes nothing on the wire;
   * it only keeps this command out of `logout_ms`, which is the time a caller
   * WAITED for a goodbye, and counts it as deferred instead.
   */
  logout(options: { background?: boolean } = {}): Promise<void> {
    const background = options.background === true;
    if (background && this.timing) this.timing.logoutsDeferred += 1;
    return this.runExclusive(async () => {
      // Nothing to say goodbye to, and nothing to close: destroy() already did
      // both. Returning quietly rather than failing matters because the callers
      // that reach for destroy are the ones on their way out under a deadline,
      // and a shutdown path that throws on an already-shut-down connection is
      // one more error for them to remember to swallow.
      if (this.destroyed) return;
      try {
        const tag = this.nextTag();
        await this.write(`${tag} LOGOUT${CRLF}`);
        await this.readTagged(tag).catch(() => {});
      } finally {
        this.close();
      }
    }, background ? null : "logout");
  }

  /**
   * Close the socket at once, WITHOUT taking the command lock.
   *
   * Bypassing `runExclusive` is the entire point of this method, so it is worth
   * being explicit about why. Callers bound a slow provider search with
   * `Promise.race` against a timer, and `Promise.race` abandons the loser
   * without cancelling it: the socket keeps working on a UID SEARCH or UID
   * FETCH whose result nobody will ever read. `logout()` is an ordinary
   * command and therefore queues behind that abandoned one, which is how
   * handlers with a 17-second budget were measured returning at 25 to 36
   * seconds. A destroy that queued the same way would inherit the same wait and
   * would not be a cancellation at all.
   *
   * The leak matters as much as the latency. When a caller simply returns and
   * orphans the promise, nothing runs `close()` until the abandoned command
   * eventually settles, and the isolate may be recycled first. Yahoo caps an
   * account at 5 simultaneous IMAP connections, so every orphan burns one of
   * five slots until the server's own idle timeout reclaims it.
   *
   * Safe while a command is in flight (its parked read unwinds through the
   * ordinary EOF path and the command rejects saying so), safe to call twice,
   * and safe on a socket that is already closed.
   */
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.timing && this.running) {
      const nowMs = imapClockMs();
      this.timing.noteAborted(
        this.running.phase,
        nowMs - this.running.startedMs,
        this.bytesRead - this.running.startedBytes,
        nowMs - this.lastByteMs,
      );
    }
    // Any command that has not reached its read yet must not start one, and
    // any loop already waiting for a tagged completion has to stop waiting.
    this.eofReached = true;
    this.close();
  }

  private close(): void {
    try {
      this.conn.close();
    } catch {
      // already closed
    }
    this.openSearchPeer = undefined;
    const release = this.peerHungUp ? this.refuseLease : this.releaseLease;
    this.releaseLease = null;
    this.refuseLease = null;
    release?.();
  }

  // ── Low-level IO ────────────────────────────────────────────────────────────

  private nextTag(): string {
    this.tagCounter = (this.tagCounter + 1) % 100000;
    return `A${String(this.tagCounter).padStart(5, "0")}`;
  }

  private async write(data: string): Promise<void> {
    await this.writeSocket(this.encoder.encode(data));
  }

  /**
   * One socket write, with {@link destroy} folded into a clean failure.
   *
   * A destroy landing while a command is mid-write closes the socket underneath
   * this call and Deno raises BadResource. That is the intended outcome of
   * cancelling, not a fault, and it should read as one: the abandoned command
   * fails with a sentence that says the connection was destroyed rather than
   * with a resource error that looks like a bug in this file.
   */
  private async writeSocket(bytes: Uint8Array): Promise<number> {
    if (this.destroyed) throw destroyedError();
    try {
      return await this.conn.write(bytes);
    } catch (err) {
      if (this.destroyed) throw destroyedError();
      throw err;
    }
  }

  /**
   * One socket read, with the same destroy handling as {@link writeSocket} and
   * the shared command timeout.
   *
   * A read parked on the socket is the whole reason destroy exists, so the
   * parked call has to unwind rather than sit there: null is reported, which is
   * exactly what the peer hanging up looks like, and the caller's existing EOF
   * path carries the command out. `readTagged` then names destroy specifically
   * so the failure is not mistaken for a server that dropped the connection.
   */
  private async readSocket(view: Uint8Array): Promise<number | null> {
    if (this.destroyed) return null;
    try {
      const read = await withTimeout(this.conn.read(view), this.readIdleTimeoutMs);
      if (read !== null) {
        this.bytesRead += read;
        if (this.running) this.lastByteMs = imapClockMs();
      }
      return read;
    } catch (err) {
      if (this.destroyed) return null;
      throw err;
    }
  }

  /** Refill the internal buffer from the socket. Returns false on EOF. */
  private async fill(): Promise<boolean> {
    if (this.bufStart > 0) {
      this.buffer.copyWithin(0, this.bufStart, this.bufEnd);
      this.bufEnd -= this.bufStart;
      this.bufStart = 0;
    }
    if (this.bufEnd === this.buffer.length) {
      if (this.buffer.length >= MAX_SHARED_BUFFER_BYTES) {
        // Only whole protocol lines live in this buffer, so hitting the ceiling
        // means the server sent a single line larger than any legitimate IMAP
        // response. Failing this one command is far cheaper than letting the
        // allocation climb until the isolate is killed underneath every other
        // request sharing this worker.
        throw new ImapMessageTooLargeError(
          `IMAP response line exceeds the ${MAX_SHARED_BUFFER_BYTES}-byte read-buffer ceiling`,
        );
      }
      // Grow by doubling only while the buffer is small, then in fixed steps.
      // Both the old and the new allocation are live during `set()`, so
      // unbounded doubling is what turned a large read into a memory spike of
      // 1.5x the target size.
      const target = Math.min(
        MAX_SHARED_BUFFER_BYTES,
        this.buffer.length < BUFFER_GROWTH_STEP_BYTES
          ? this.buffer.length * 2
          : this.buffer.length + BUFFER_GROWTH_STEP_BYTES,
      );
      const grown = new Uint8Array(target);
      grown.set(this.buffer);
      this.buffer = grown;
    }
    const n = await this.readSocket(this.buffer.subarray(this.bufEnd));
    if (n === null) return false;
    this.bufEnd += n;
    return true;
  }

  /**
   * Return the buffer to its starting size once a command has finished with it.
   *
   * Without this, a single oversized response left the connection carrying an
   * inflated buffer for the rest of its life, even though every later command
   * only needed a few kilobytes. Skipped when unread bytes would not fit, which
   * cannot happen between commands but keeps the invariant honest.
   */
  private shrinkBuffer(): void {
    if (this.buffer.length <= INITIAL_BUFFER_BYTES) return;
    const pending = this.bufEnd - this.bufStart;
    if (pending > INITIAL_BUFFER_BYTES) return;
    const fresh = new Uint8Array(INITIAL_BUFFER_BYTES);
    if (pending > 0) fresh.set(this.buffer.subarray(this.bufStart, this.bufEnd));
    this.buffer = fresh;
    this.bufStart = 0;
    this.bufEnd = pending;
  }

  /** Read one CRLF-terminated line (without the trailing CRLF). */
  private async readLine(): Promise<string> {
    while (true) {
      for (let i = this.bufStart; i < this.bufEnd - 1; i++) {
        if (this.buffer[i] === 0x0d && this.buffer[i + 1] === 0x0a) {
          const line = bytesToByteString(this.buffer.subarray(this.bufStart, i));
          this.bufStart = i + 2;
          return line;
        }
      }
      const ok = await this.fill();
      if (!ok) {
        // EOF: return whatever remains.
        this.eofReached = true;
        const line = bytesToByteString(this.buffer.subarray(this.bufStart, this.bufEnd));
        this.bufStart = this.bufEnd;
        return line;
      }
    }
  }

  /**
   * Read exactly n bytes (used for IMAP literals), as a byte string: one
   * character per octet, `charCodeAt(i)` IS octet i, for all 256 values.
   *
   * This used to be TextDecoder("latin1"), which is windows-1252 and maps
   * 0x80-0x9F to code points above U+00FF. Every consumer that took the octets
   * back with `charCodeAt(i) & 0xff` (mime.ts, so every 8bit body and
   * attachment `email_read` returned) then got different octets. The same
   * goes for {@link readLine}, so a response is one kind of string throughout.
   */
  private async readExact(n: number): Promise<string> {
    // Large literals get their own right-sized allocation and are read straight
    // off the socket. Routing them through the shared buffer instead would grow
    // that buffer to the size of the message (plus a transient copy of the old
    // one), and then keep it that big for the life of the connection.
    if (n > LITERAL_STREAM_THRESHOLD_BYTES) {
      const t0 = performance.now();
      const bytes = await this.readExactBytes(n);
      const t1 = performance.now();
      recordStage("literal_read", t0);
      const text = bytesToByteString(bytes);
      recordStage("latin1", t1);
      return text;
    }
    while (this.bufEnd - this.bufStart < n) {
      const ok = await this.fill();
      if (!ok) break;
    }
    const end = Math.min(this.bufStart + n, this.bufEnd);
    const out = bytesToByteString(this.buffer.subarray(this.bufStart, end));
    this.bufStart = end;
    return out;
  }

  /**
   * Read exactly n bytes into a dedicated buffer: whatever the shared buffer is
   * already holding, then the remainder direct from the socket. Returns a short
   * view on EOF, matching what the buffered path does when the peer hangs up
   * mid-literal. Safe to bypass the shared buffer because every caller holds the
   * command lock, so nothing else can be reading this socket.
   */
  private async readExactBytes(n: number): Promise<Uint8Array> {
    const out = new Uint8Array(n);
    const buffered = Math.min(n, this.bufEnd - this.bufStart);
    if (buffered > 0) {
      out.set(this.buffer.subarray(this.bufStart, this.bufStart + buffered));
      this.bufStart += buffered;
    }
    if (this.bufStart === this.bufEnd) {
      this.bufStart = 0;
      this.bufEnd = 0;
    }
    let filled = buffered;
    while (filled < n) {
      const read = await this.readSocket(out.subarray(filled));
      if (read === null) {
        this.eofReached = true;
        break;
      }
      filled += read;
    }
    return filled === n ? out : out.subarray(0, filled);
  }

  /**
   * Consume n literal bytes and throw them away, reusing one small scratch
   * chunk so nothing accumulates. Used when a literal is over budget: the bytes
   * are already in flight and IMAP has no way to cancel them mid-response, so
   * the only alternatives are to read past them or to kill the connection.
   * Draining is preferred because it leaves the socket byte-aligned and the
   * session reusable, which matters when the caller is mid-way through a batch.
   */
  private async discardExact(n: number): Promise<void> {
    let remaining = n;
    const buffered = Math.min(remaining, this.bufEnd - this.bufStart);
    this.bufStart += buffered;
    remaining -= buffered;
    if (this.bufStart === this.bufEnd) {
      this.bufStart = 0;
      this.bufEnd = 0;
    }
    const scratch = new Uint8Array(DISCARD_CHUNK_BYTES);
    while (remaining > 0) {
      const chunk = scratch.subarray(0, Math.min(scratch.length, remaining));
      const read = await this.readSocket(chunk);
      if (read === null) {
        this.eofReached = true;
        return;
      }
      remaining -= read;
    }
  }

  /**
   * Read an untagged-line response up to the tagged completion line.
   * Literals ({N}) are expanded inline as IMAP quoted strings so the result is
   * one logical string per untagged item, safe to tokenize.
   *
   * Capture mode changes only what happens to the literal itself: the line gets
   * a short placeholder and the bytes are handed back through `literals[]`. The
   * inline expansion is still the default because every other command in this
   * file relies on reading its values straight out of the logical line.
   *
   * A literal over `maxLiteralBytes` is drained and discarded rather than
   * buffered. We keep reading (discarding further literals, dropping untagged
   * lines) until the tagged completion arrives and only then throw, so the
   * socket is left exactly where the next command expects it: byte-aligned, with
   * no half-read response waiting to corrupt the following one.
   */
  private async readTagged(
    tag: string,
    options: ReadTaggedOptions = {},
  ): Promise<ImapTaggedResponse> {
    const maxLiteralBytes = options.maxLiteralBytes ?? DEFAULT_MAX_LITERAL_BYTES;
    this.readIdleTimeoutMs = options.idleTimeoutMs ?? COMMAND_TIMEOUT_MS;
    const untagged: string[] = [];
    const literals: string[] = [];
    // Size of the first literal that blew the budget; non-null means "finish
    // draining this response, then fail".
    let oversized: number | null = null;
    let tailBudget = 4 * 1024 * 1024;

    try {
      while (true) {
        let line = await this.readLine();

        // Expand any trailing/embedded literals on this logical line.
        let litMatch = /\{(\d+)\}$/.exec(line);
        while (litMatch) {
          const n = Number(litMatch[1]);
          let keep = options.truncateLiteralBytes;
          // A few servers return the whole part despite <0.N>. Drain it,
          // but don't escape and tokenize bytes the preview will discard.
          if (options.previewPrefixBytes && /(?:^|[ (])BODY\[1\](?:<0>)? \{\d+\}$/i.test(line.slice(-64))) {
            keep = options.previewPrefixBytes;
            const ticket = currentByteTicket();
            if (ticket && n > keep) ticket.previewDiscarded += n - keep;
          }
          if (oversized === null && keep !== undefined && n > keep) {
            const literal = await this.readExact(keep);
            // Some servers ignore <0.N> and even return the entire part
            // again on the offset request. Keep at most one preview window.
            let tail = 0;
            if (options.previewTails && options.previewPrefixBytes === keep &&
                /(?:^|[ (])BODY\[1\](?:<0>)? \{\d+\}$/i.test(line.slice(-64)) &&
                (n >= PREVIEW_EXTENDED_BYTES || /BODY\[1\] \{\d+\}$/i.test(line.slice(-64)))) {
              const extra = Math.min(n, PREVIEW_EXTENDED_BYTES) - keep;
              if (extra > 0 && extra <= tailBudget) {
                tail = extra;
                options.previewTails.set(untagged.length, await this.readExact(extra));
                tailBudget -= extra;
              }
            }
            await this.discardExact(n - keep - tail);
            const cont = await this.readLine();
            if (options.captureLiterals) {
              line = line.slice(0, litMatch.index) +
                `"${literalPlaceholder(literals.length)}"` + cont;
              literals.push(literal);
            } else {
              line = line.slice(0, litMatch.index) +
                `"${escapeQuoted(literal)}"` + cont;
            }
          } else if (oversized !== null || n > maxLiteralBytes) {
            if (oversized === null) oversized = n;
            await this.discardExact(n);
            const cont = await this.readLine();
            // The line is on its way to the bin, but it still has to be
            // well-formed enough for the literal scan below to terminate.
            line = line.slice(0, litMatch.index) + '""' + cont;
          } else if (options.captureLiterals) {
            if (options.beforeLiteral) {
              try {
                await options.beforeLiteral(n);
              } catch (err) {
                // The literal is still on the wire, so this connection can
                // never be byte-aligned again: close it rather than let a
                // LOGOUT read the message it was told not to read.
                this.destroy();
                throw err;
              }
            }
            let literal: string;
            if (options.literalBytes && n > LITERAL_STREAM_THRESHOLD_BYTES) {
              const t0 = performance.now();
              options.literalBytes[literals.length] = await this.readExactBytes(n);
              recordStage("literal_read", t0);
              literal = "";
            } else {
              literal = await this.readExact(n);
            }
            const cont = await this.readLine();
            line = line.slice(0, litMatch.index) +
              `"${literalPlaceholder(literals.length)}"` + cont;
            literals.push(literal);
          } else {
            const literal = await this.readExact(n);
            const cont = await this.readLine();
            line = line.slice(0, litMatch.index) +
              `"${escapeQuoted(literal)}"` + cont;
          }
          litMatch = /\{(\d+)\}$/.exec(line);
        }

        if (line.startsWith(`${tag} `)) {
          if (oversized !== null) {
            throw new ImapMessageTooLargeError(
              `IMAP message is ${oversized} bytes, over the ${maxLiteralBytes}-byte limit for this operation`,
            );
          }
          const m = /^(\S+)\s+(OK|NO|BAD)\s*(.*)$/.exec(line);
          const status = (m?.[2] as "OK" | "NO" | "BAD") ?? "BAD";
          return { status, text: serverText(m?.[3] ?? line), untagged, literals };
        }
        if (this.eofReached) {
          // The peer hung up before completing the response, or destroy() did
          // it for us. Without this the loop would spin on empty lines forever,
          // burning the isolate.
          if (this.destroyed) throw destroyedError();
          this.peerHungUp = true;
          throw new Error("IMAP connection closed before tagged response");
        }
        // Nothing downstream will look at this response once it is doomed, so
        // stop retaining lines the moment the budget is blown.
        if (oversized === null) untagged.push(line);
      }
    } finally {
      // Back to the default before the next command, whatever happened to this
      // one. A raised budget that leaked would apply a search's patience to
      // every FETCH that followed on the same connection.
      this.readIdleTimeoutMs = COMMAND_TIMEOUT_MS;
      this.shrinkBuffer();
    }
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────────

/**
 * Compress an array of UIDs to a compact IMAP UID-set string, collapsing
 * consecutive runs into ranges. E.g. [1,2,3,5,7,8] → "1:3,5,7:8".
 * Deduplicates and sorts the input before building ranges.
 *
 * Exported since 2026-09-20 for `imap-uid-presence.ts`, which builds the
 * "UID <set>" SEARCH criteria that asks a mailbox which of these UIDs it
 * actually holds. That criteria has to be the same set syntax the UID STORE /
 * COPY / MOVE built from the same array, or the probe would be asking about a
 * different set of messages than the command it is guarding. One function, one
 * spelling, no second implementation to drift.
 */
export function toUidSet(uids: number[]): string {
  if (uids.length === 0) return "";
  const sorted = [...new Set(uids)].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      ranges.push(start === end ? `${start}` : `${start}:${end}`);
      start = end = sorted[i];
    }
  }
  ranges.push(start === end ? `${start}` : `${start}:${end}`);
  return ranges.join(",");
}

/**
 * Pull PERMANENTFLAGS out of a SELECT's untagged lines.
 *
 * The line looks like `* OK [PERMANENTFLAGS (\Answered \Deleted \Seen \*)] ...`.
 * Returns null when the server sent no such line at all, which is a different
 * fact from "sent an empty list" and is why the return type is nullable.
 */
export function parsePermanentFlags(untagged: string[]): string[] | null {
  for (const line of untagged) {
    const m = line.match(/\[PERMANENTFLAGS\s*\(([^)]*)\)\]/i);
    if (m) return m[1].trim().split(/\s+/).filter(Boolean);
  }
  return null;
}

/**
 * Keywords that record client state rather than a label a person set: the
 * IANA-registered ones (RFC 5788 registry) and Apple Mail's flag-colour bits.
 * Compared case-insensitively, as IMAP compares keywords.
 */
const CLIENT_STATE_KEYWORDS = new Set([
  "$forwarded",
  "$mdnsent",
  "$junk",
  "$notjunk",
  "$phishing",
  "$submitpending",
  "$submitted",
  "$autosent",
  "$unknown",
  "$hasattachment",
  "$hasnoattachment",
  "junk",
  "nonjunk",
  "notjunk",
]);

/**
 * The labels an IMAP message carries: its user keywords, which is what an
 * automation's label action writes on IMAP. System flags (`\Seen`,
 * `\Flagged`...) and client-state keywords are left out. Until 2026-12-13
 * `email_read` returned `labels: []` on every IMAP message, so a rule's label
 * could only be seen with a raw KEYWORD search.
 */
export function imapUserKeywords(flags: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const flag of flags) {
    if (!flag || flag.startsWith("\\")) continue;
    const lower = flag.toLowerCase();
    if (CLIENT_STATE_KEYWORDS.has(lower) || /^\$mailflagbit\d$/.test(lower)) continue;
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(flag);
  }
  return out;
}

/**
 * Pull the message count out of a SELECT's untagged lines (`* 172 EXISTS`).
 *
 * The LAST such line wins: a server may report the count more than once while
 * it opens the mailbox, and the final figure is the one the session's sequence
 * numbers are based on. Null when there is none.
 */
export function parseExists(untagged: string[]): number | null {
  let exists: number | null = null;
  for (const line of untagged) {
    const m = /^\* (\d+) EXISTS\s*$/i.exec(line);
    if (m) exists = Number(m[1]);
  }
  return exists;
}

// -- UID SEARCH criteria: charset handling -------------------------------------
//
// Everything below exists to make a non-ASCII UID SEARCH legal on the wire.
// It is deliberately parked with the other wire-format helpers rather than in
// search-translate.ts: search-translate.ts is the pure "NormalizedSearch to a
// provider dialect" translator, it has no idea about literals, continuations or
// sockets, and only one of this client's several UID SEARCH call sites goes
// through it at all. See the design note on ImapClient.uidSearch.

/** One piece of a UID SEARCH command line, as it should be put on the wire. */
export type ImapSearchSegment =
  /** ASCII text to write exactly as given (keywords, dates, UID sets, quoting). */
  | { kind: "verbatim"; text: string }
  /**
   * A string operand that contains non-ASCII and therefore has to travel as an
   * IMAP literal. `value` is the DECODED operand: quoted-string escaping has
   * already been undone, because a literal carries raw octets and must not
   * re-apply it. `quoted` records whether the operand arrived inside a quoted
   * string, which is only needed by the ASCII-folding fallback so it can put
   * the operand back in the shape the caller wrote it.
   */
  | { kind: "literal"; value: string; quoted: boolean };

/**
 * QQ Mail accepts a search word sent as a literal, answers OK, and matches the
 * wrong mail. Measured on 500 messages by another open-source client
 * (Wh1isper/mcp-email-server#273, October 2026): a literal search for a Chinese
 * word returned 0 of the 27 messages that contain it and 25 that do not; the
 * same word in quotes returned all 27. Because QQ says OK, the charset fallback
 * in {@link ImapClient.uidSearch} never fires, so the host has to be named.
 *
 * Tencent's company mail (imap.exmail.qq.com) is a separate service and was not
 * part of that measurement: it keeps the literal.
 */
const MISREADS_SEARCH_LITERALS = new Set(["imap.qq.com"]);

export function misreadsSearchLiterals(host: string): boolean {
  return MISREADS_SEARCH_LITERALS.has(host.trim().toLowerCase().replace(/\.$/, ""));
}

/**
 * The criteria with every non-ASCII operand in quotes, or null when one holds a
 * character a quoted string cannot carry (CR, LF, NUL): a literal can.
 */
export function quoteSearchSegments(segments: ImapSearchSegment[]): string | null {
  let out = "";
  for (const segment of segments) {
    if (segment.kind === "verbatim") {
      out += segment.text;
      continue;
    }
    // deno-lint-ignore no-control-regex
    if (/[\r\n\0]/.test(segment.value)) return null;
    out += `"${segment.value.replace(/[\\"]/g, "\\$&")}"`;
  }
  return out;
}

/** True when the string contains any character outside US-ASCII. */
export function hasNonAscii(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) > 0x7f) return true;
  }
  return false;
}

/**
 * Split an assembled RFC 3501 SEARCH criteria string into the pieces that can
 * go out verbatim and the operands that have to go out as literals.
 *
 * The grammar we have to survive here is narrow but not trivial: the criteria
 * string is whatever `toImapSearch` produced (keywords plus quoted astrings
 * plus dd-Mon-yyyy dates), or one of index.ts's hand-built expressions, or a
 * caller's `raw` escape hatch spliced in unquoted when its first token is a
 * recognised SEARCH key. Non-ASCII can therefore turn up inside a quoted string
 * (SUBJECT "Bjorn") or as a bare atom (a raw query such as `SUBJECT Bjorn`),
 * and both have to become literals: RFC 3501 allows a literal anywhere an
 * astring is allowed, so promoting either one is legal.
 *
 * Anything ASCII is copied through untouched, including the caller's original
 * quoting and escaping. Nothing is re-quoted or re-escaped on this path, so
 * there is no opportunity to change the meaning of a search that was already
 * fine. An unterminated quoted string is also copied through untouched: it is
 * malformed input the server will reject, and rewriting it would only turn a
 * clear error into a confusing one.
 */
export function splitSearchLiterals(criteria: string): ImapSearchSegment[] {
  const segments: ImapSearchSegment[] = [];
  let verbatim = "";
  const flush = () => {
    if (verbatim !== "") {
      segments.push({ kind: "verbatim", text: verbatim });
      verbatim = "";
    }
  };

  let i = 0;
  while (i < criteria.length) {
    const ch = criteria[i];

    if (ch === '"') {
      let j = i + 1;
      let value = "";
      let closed = false;
      while (j < criteria.length) {
        const c = criteria[j];
        if (c === "\\" && j + 1 < criteria.length) {
          value += criteria[j + 1];
          j += 2;
          continue;
        }
        if (c === '"') {
          closed = true;
          j++;
          break;
        }
        value += c;
        j++;
      }
      if (!closed || !hasNonAscii(value)) {
        verbatim += criteria.slice(i, j);
      } else {
        flush();
        segments.push({ kind: "literal", value, quoted: true });
      }
      i = j;
      continue;
    }

    if (ch === " " || ch === "\t") {
      verbatim += ch;
      i++;
      continue;
    }

    // A bare atom: everything up to the next space or quote. Parentheses and
    // the like ride along inside the atom, which is correct as long as the atom
    // is ASCII (it is copied verbatim) and harmless when it is not (an atom
    // carrying a non-ASCII character was never a SEARCH keyword).
    let j = i;
    while (
      j < criteria.length && criteria[j] !== " " && criteria[j] !== "\t" &&
      criteria[j] !== '"'
    ) {
      j++;
    }
    const atom = criteria.slice(i, j);
    if (hasNonAscii(atom)) {
      flush();
      segments.push({ kind: "literal", value: atom, quoted: false });
    } else {
      verbatim += atom;
    }
    i = j;
  }

  flush();
  return segments;
}

/**
 * Characters that have no canonical decomposition, so NFD leaves them intact
 * and the "drop anything still non-ASCII" pass would delete them outright.
 *
 * This matters far more than it looks. The Norwegian o-slash and ae-ligature
 * are exactly this class, and dropping them turns "Bjorn" into "Bjrn" and
 * "Maelstrom" into "Mlstrom", which is not an approximation of the user's term,
 * it is a different word. Handling them explicitly is what makes the fallback
 * worth having for the user base that hit this bug in the first place. Kept
 * small and Latin-only on purpose: a general transliteration table is a
 * library, and a script we cannot approximate honestly (Greek, Cyrillic, CJK)
 * is supposed to fail loudly rather than be guessed at.
 */
const ASCII_FOLD_MAP: Record<string, string> = {
  "Æ": "AE",
  "æ": "ae",
  "Ø": "O",
  "ø": "o",
  "Đ": "D",
  "đ": "d",
  "Ð": "D",
  "ð": "d",
  "Þ": "TH",
  "þ": "th",
  "ß": "ss",
  "Ł": "L",
  "ł": "l",
  "Œ": "OE",
  "œ": "oe",
};

/**
 * Fold a single operand to a searchable ASCII approximation: expand the
 * characters NFD cannot help with, decompose the rest so accents become
 * combining marks, drop the combining marks, then drop whatever is still
 * non-ASCII. An accented "cafe" comes back as "cafe"; a purely CJK or emoji
 * term comes back empty, which is the caller's signal to refuse.
 */
function foldOperandToAscii(value: string): string {
  let mapped = "";
  for (const ch of value) mapped += ASCII_FOLD_MAP[ch] ?? ch;
  return mapped
    .normalize("NFD")
    // Combining Diacritical Marks.
    .replace(/[\u0300-\u036f]/g, "")
    // deno-lint-ignore no-control-regex
    .replace(/[^\x00-\x7F]/g, "");
}

/**
 * Rewrite a criteria string so every operand is ASCII, for the one retry we
 * allow after a server has refused CHARSET UTF-8.
 *
 * `lost` names every operand that folded away to nothing. It is not a warning:
 * the caller is expected to abandon the search entirely when it is non-empty,
 * because a search for the surviving half of the user's criteria is a different
 * search wearing the same result shape, and returning it silently is how a user
 * ends up trusting an answer nobody asked for.
 */
export function foldSearchCriteriaToAscii(
  criteria: string,
): { criteria: string; lost: string[] } {
  const lost: string[] = [];
  let out = "";
  for (const segment of splitSearchLiterals(criteria)) {
    if (segment.kind === "verbatim") {
      out += segment.text;
      continue;
    }
    const folded = foldOperandToAscii(segment.value);
    if (folded.trim() === "") {
      lost.push(segment.value);
      // Never actually shipped (the caller throws on a non-empty `lost`), but
      // the string stays syntactically valid so a future caller that decides to
      // report-and-continue cannot emit a broken command line.
      out += segment.quoted ? '""' : "";
      continue;
    }
    out += segment.quoted ? `"${escapeQuoted(folded)}"` : folded;
  }
  return { criteria: out, lost };
}

/**
 * Does this tagged failure mean "I do not do that charset"?
 *
 * [BADCHARSET] is the RFC 3501 response code for it and is what Yahoo sends. A
 * bare BAD is the other shape it takes: a server that does not implement the
 * optional CHARSET clause rejects the command form rather than the charset, the
 * way ex4.mail.ovh.net answers "Command Error. 11". A NO without the marker is
 * an ordinary search failure and deliberately does not match, because folding
 * and retrying on one of those would change what the user searched for in
 * response to something that had nothing to do with encoding.
 */
export function isCharsetRejection(status: "OK" | "NO" | "BAD", text: string): boolean {
  if (status === "OK") return false;
  if (/badcharset/i.test(text)) return true;
  return status === "BAD";
}

/**
 * Pull the UID list out of a SEARCH response's untagged lines.
 *
 * BUGFIX (2026-09-01): this used to take the FIRST `* SEARCH` line and ignore
 * the rest. Nothing in RFC 3501 promises a server puts its whole answer on one
 * line, and servers do split large result sets across several untagged SEARCH
 * lines. Every continuation line was being dropped, and dropping them does not
 * raise anything: the caller gets a short UID list, an under-reported match
 * total, and a candidate pool that was quietly truncated. That failure gets
 * worse exactly as the mailbox gets bigger, which is the worst possible place
 * to lose results without saying so. Accumulate across every line instead.
 *
 * ESEARCH (RFC 4731) is deliberately NOT parsed here. A server may only answer
 * with the untagged `* ESEARCH` form when the client asked for it, and there
 * are exactly two ways to ask: issue `SEARCH RETURN (...)`, or negotiate
 * IMAP4rev2 with `ENABLE IMAP4rev2` (RFC 9051 replaces the `* SEARCH` response
 * outright). This client does neither. It never sends a RETURN clause, it never
 * sends ENABLE at all, and every criteria string reaching uidSearch is plain
 * RFC 3501 search-key syntax. Speculative ESEARCH parsing would therefore be
 * dead code that no test could exercise honestly. If a RETURN clause or an
 * ENABLE is ever added, this function is the thing that has to change with it.
 *
 * Order is left exactly as the server sent it (servers answer ascending, and
 * callers that care about ordering sort for themselves), so this stays a
 * transcription of the response rather than an interpretation of it.
 */
function parseSearchUids(untagged: string[]): number[] {
  const uids: number[] = [];
  for (const line of untagged) {
    if (!/^\* SEARCH\b/.test(line)) continue;
    for (const token of line.replace(/^\* SEARCH/, "").trim().split(/\s+/)) {
      if (token === "") continue;
      const uid = Number(token);
      if (Number.isFinite(uid)) uids.push(uid);
    }
  }
  return uids;
}

/**
 * The 0x80-0x9F slots of windows-1252, in order. The "latin1" label resolves
 * to windows-1252 under the WHATWG encoding standard that Deno implements, so
 * an octet of 0x85 decoded that way comes back as U+2026 rather than U+0085.
 * Inverting the byte→character mapping is the only way back to the octet.
 *
 * The read path no longer decodes that way (see `readExact`, 2026-10-04): it
 * returns exact byte strings, for which the two functions below never reach
 * this table. It stays so they keep accepting a string that WAS read through
 * TextDecoder("latin1"), which tests and other callers still build.
 */
const CP1252_HIGH: Map<number, number> = (() => {
  const bytes = new Uint8Array(0x20);
  for (let i = 0; i < 0x20; i++) bytes[i] = 0x80 + i;
  // Built from the decoder itself, so the inverse is exact by construction
  // rather than a hand-copied table that could drift from it.
  const chars = new TextDecoder("latin1").decode(bytes);
  const map = new Map<number, number>();
  for (let i = 0; i < chars.length; i++) map.set(chars.charCodeAt(i), 0x80 + i);
  return map;
})();

/**
 * The octets a single-byte read produced, exactly.
 *
 * Accepts both kinds of single-byte string: the exact byte string the read
 * path returns now (every code unit is its octet), and one decoded with
 * TextDecoder("latin1"), which is windows-1252 and maps 0x80-0x9F to other
 * code points (0x85 reads as U+2026). `charCodeAt(i) & 0xff` on the latter
 * silently corrupts those bytes: every UTF-8 continuation byte in 0x80-0x9F,
 * so "…" (E2 80 A6) came back as E2 26 A6. Either way a raw message read as a
 * string and turned back into bytes is the message that was on the wire.
 */
export function singleByteTextToBytes(text: string): Uint8Array {
  // A whole message (an .eml download, a forward): when every character is
  // one octet, node:buffer's native latin1 copy does in a few ms what the loop
  // below takes a few hundred on the edge for 50 MB (MCPE-34).
  if (text.length > 64 * 1024 && !ABOVE_ONE_OCTET_TEXT.test(text)) {
    const buf = Buffer.from(text, "latin1");
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
  }
  const octets = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code <= 0xff) {
      octets[i] = code;
      continue;
    }
    const mapped = CP1252_HIGH.get(code);
    if (mapped === undefined) {
      throw new Error(`not a single-byte character: U+${code.toString(16).toUpperCase()}`);
    }
    octets[i] = mapped;
  }
  return octets;
}

/**
 * Text a server wrote for a person: the reason after a tagged NO / BAD, a
 * greeting, a refused continuation. These reach error messages, and from
 * there tool results, so they must be text and not a byte string. ASCII (all
 * but a few localised servers) is returned as is; raw 8-bit text is read as
 * UTF-8 when it is valid UTF-8 and as windows-1252 otherwise, which for
 * non-UTF-8 text is exactly what the old TextDecoder("latin1") reader gave.
 */
function serverText(line: string): string {
  return decodeRawHeaderOctets(line);
}

/** What the reader used to return for these octets: see {@link repairRawUtf8Name}. */
const LEGACY_SINGLE_BYTE = new TextDecoder("latin1");

/** `trim()` for a byte string: ASCII blanks only, never the octet 0xA0. */
function trimAsciiBlanks(value: string): string {
  return trimChars(value, " \t");
}

/**
 * Undo the byte-per-character reading of a mailbox name that a non-compliant
 * server sent as raw UTF-8 octets instead of modified UTF-7.
 *
 * Protocol lines are decoded as single-byte text, which is right for IMAP:
 * RFC 3501 mailbox names are 7-bit, so nothing above 0x7F should ever appear.
 * When a server ignores 5.1.3 and puts UTF-8 octets on the wire anyway, that
 * decode turns "مجلد" into mojibake before any codec can look at it. Mapping
 * the characters back to the octets they were and decoding those as UTF-8 —
 * strictly, so anything that is not valid UTF-8 is left exactly as it arrived —
 * recovers the real name.
 */
function repairRawUtf8Name(name: string): string {
  let eightBit = false;
  const octets = new Uint8Array(name.length);
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i);
    let octet: number;
    if (code <= 0x7f) {
      octet = code;
    } else if (code <= 0xff) {
      octet = code;
      eightBit = true;
    } else {
      const mapped = CP1252_HIGH.get(code);
      // Not a character any single-byte read could have produced: leave it be.
      if (mapped === undefined) return name;
      octet = mapped;
      eightBit = true;
    }
    octets[i] = octet;
  }
  if (!eightBit) return name;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(octets);
  } catch {
    // Not UTF-8: a raw single-byte name. A folder name is an id a client was
    // given earlier and hands back, so it has to stay the string it was when
    // the reader decoded as windows-1252 (0x80 as "€", not as U+0080).
    return LEGACY_SINGLE_BYTE.decode(octets);
  }
}

/**
 * The capability list a server sent with its answer to the authentication: a
 * `[CAPABILITY ...]` code on the tagged OK (Dovecot, Cyrus) or an untagged
 * `* CAPABILITY` line ahead of it (Gmail). Null when it sent neither.
 */
export function capabilitiesAfterAuth(
  reply: { text: string; untagged?: readonly string[] },
): Set<string> | null {
  return parseImapCapabilities([...(reply.untagged ?? []), reply.text]);
}

/** Read a mailbox name as it appears in a LIST or STATUS reply. */
function decodeWireMailboxName(token: string): string {
  // ASCII blanks only: `trim()` also strips U+00A0, which in a byte string is
  // the last octet of a raw UTF-8 name ending in "à" (C3 A0).
  let name = trimAsciiBlanks(token);
  if (name.startsWith('"')) {
    name = name.slice(1, -1).replace(/\\(.)/g, "$1");
  }
  // The wire form is modified UTF-7 (RFC 3501 5.1.3). Decoding here, at
  // the one place a mailbox name is read off the socket, is what makes
  // the name a caller sees the same string the caller may pass back in.
  return decodeModifiedUtf7(repairRawUtf8Name(name));
}

/** The mailboxes named by the `* LIST` lines of a reply, sorted by name. */
function parseListLines(untagged: string[]): ImapMailboxInfo[] {
  const mailboxes: ImapMailboxInfo[] = [];
  for (const line of untagged) {
    // Format: * LIST (\Attr …) "delimiter" mailbox-name-or-quoted
    const m = /^\* LIST \(([^)]*)\) ("[^"]*"|NIL) (.+)$/.exec(line);
    if (!m) continue;
    const flags = m[1].split(/\s+/).filter(Boolean);
    const delimiter = m[2] === "NIL" ? "/" : m[2].slice(1, -1);
    mailboxes.push({ name: decodeWireMailboxName(m[3]), delimiter, flags });
  }
  mailboxes.sort((a, b) => a.name.localeCompare(b.name));
  return mailboxes;
}

/** The figures on a `* STATUS` line; zero for any the line does not carry. */
function statusFromLine(line: string | undefined): ImapMailboxStatus {
  const pick = (key: string): number => {
    if (!line) return 0;
    const m = new RegExp(`\\b${key}\\b\\s+(\\d+)`).exec(line);
    return m ? Number(m[1]) : 0;
  };
  return {
    messages: pick("MESSAGES"),
    unseen: pick("UNSEEN"),
    recent: pick("RECENT"),
    uidNext: pick("UIDNEXT"),
    uidValidity: pick("UIDVALIDITY"),
  };
}

/**
 * The mailbox a `* STATUS <mailbox> (...)` line is about, decoded the way a
 * LIST name is, or null when the line is not shaped like one. The attribute
 * list is the LAST parenthesised group, so a name with parentheses in it
 * still reads correctly.
 */
function statusLineMailbox(line: string): string | null {
  const m = /^\* STATUS (.+) \([^()]*\)\s*$/.exec(line);
  return m ? decodeWireMailboxName(m[1]) : null;
}

/** Mailbox names are case-sensitive, except INBOX (RFC 3501 5.1). */
function sameMailboxName(a: string, b: string): boolean {
  return a === b || (a.toUpperCase() === "INBOX" && b.toUpperCase() === "INBOX");
}

/**
 * Quote a string as an IMAP quoted-string. NOT a mailbox-name helper: it does
 * no modified-UTF-7 encoding, so every mailbox name must reach it through
 * {@link quoteMailbox} (or {@link quoteListPattern} for a LIST pattern) rather
 * than directly. There are exactly two callers for that reason.
 */
function quoteImapString(s: string): string {
  // SECURITY: reject CR/LF and other control chars before quoting. These flow
  // into raw IMAP command lines (SELECT/CREATE/RENAME/DELETE/COPY/MOVE/APPEND/
  // LIST/STATUS); a folder name containing CRLF would break out of the command
  // line and inject arbitrary IMAP commands.
  // deno-lint-ignore no-control-regex
  if (/[\x00-\x1F\x7F]/.test(s)) {
    throw new Error("Invalid folder name: control characters are not allowed");
  }
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/**
 * Encode a mailbox NAME to the wire and quote it. The single chokepoint every
 * mailbox-name argument goes through: SELECT, APPEND, UID COPY, UID MOVE,
 * STATUS, CREATE, DELETE and both halves of RENAME.
 *
 * The control-character guard runs on the name the CALLER gave us, before
 * encoding, because modified UTF-7 would otherwise launder a CRLF into an
 * innocent-looking BASE64 run and the injection guard would never see it.
 */
function quoteMailbox(name: string): string {
  // deno-lint-ignore no-control-regex
  if (/[\x00-\x1F\x7F]/.test(name)) {
    throw new Error("Invalid folder name: control characters are not allowed");
  }
  return quoteImapString(encodeModifiedUtf7(name));
}

/**
 * Encode and quote a LIST *pattern*, which is not a mailbox name: "*" and "%"
 * are the IMAP wildcards and must survive to the server intact.
 *
 * Both are printable US-ASCII, so `encodeModifiedUtf7` already leaves them
 * alone — but relying on that would make the wildcards a silent consequence of
 * the encoder's rules rather than a stated requirement of this call site, so
 * the split is explicit: wildcards are held out, everything between them is
 * encoded as a name would be.
 */
function quoteListPattern(pattern: string): string {
  // deno-lint-ignore no-control-regex
  if (/[\x00-\x1F\x7F]/.test(pattern)) {
    throw new Error("Invalid folder name: control characters are not allowed");
  }
  const encoded = pattern
    .split(/([*%])/)
    .map((part) => (part === "*" || part === "%" ? part : encodeModifiedUtf7(part)))
    .join("");
  return quoteImapString(encoded);
}

function escapeQuoted(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * The single sentence a caller sees when its command lost a race and something
 * called {@link ImapClient.destroy} underneath it. One factory so the abandoned
 * command reads the same whether it died at a write, at a read, or waiting for
 * a literal continuation, and so a caller can match on it if it ever needs to.
 */
function destroyedError(): Error {
  return new Error("IMAP connection was destroyed while a command was in flight");
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("IMAP read timeout")), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

// ── FETCH / ENVELOPE parsing ────────────────────────────────────────────────────

type Token = string | Token[];

/**
 * Everything a preview needs to be decoded again from a longer source: the
 * prefix the summary FETCH returned and what BODYSTRUCTURE says part one is.
 */
interface PreviewCut {
  source: string;
  part: PreviewPartInfo | null;
}

/**
 * How far into part one a preview may look, in octets, when its prefix held no
 * text: the bounded scan window of `extendCutPreviewsUnlocked`. 32 KB covers
 * the stylesheet of the newsletter templates seen in real mail (Mailchimp,
 * Klaviyo, HubSpot: 6-25 KB) and caps a page of 25 such rows at 800 KB.
 */
export const PREVIEW_EXTENDED_BYTES = 32 * 1024;

/**
 * `* N FETCH (UID u BODY[1]<offset> {n} ...)`: the continuation of a cut
 * preview, or null when the line carries no UID or no body string.
 */
function parseContinuationLine(line: string): { uid: number; source: string } | null {
  const open = line.indexOf("(");
  if (open === -1) return null;
  const tokens = tokenize(line.slice(open));
  const attrs = Array.isArray(tokens[0]) ? tokens[0] : tokens;
  let uid = 0;
  let source: string | null = null;
  for (let i = 0; i < attrs.length; i++) {
    const key = attrs[i];
    if (key === "UID" && typeof attrs[i + 1] === "string") uid = Number(attrs[++i]);
    else if (typeof key === "string" && key.startsWith("BODY[") && typeof attrs[i + 1] === "string") {
      source = attrs[++i] as string;
    }
  }
  return uid > 0 && source !== null ? { uid, source } : null;
}

const INTERNALDATE_MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** RFC 3501 date-time ("17-Jul-1996 02:44:25 -0700") as ISO 8601, or null. */
export function parseInternalDate(value: string): string | null {
  const m = /^\s*(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})\s*$/.exec(value);
  if (!m) {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  }
  const month = INTERNALDATE_MONTHS[m[2].toLowerCase()];
  if (month === undefined) return null;
  const offsetMin = (Number(m[8]) * 60 + Number(m[9])) * (m[7] === "-" ? -1 : 1);
  const ms = Date.UTC(Number(m[3]), month, Number(m[1]), Number(m[4]), Number(m[5]), Number(m[6])) -
    offsetMin * 60_000;
  return new Date(ms).toISOString();
}

/**
 * One `* N FETCH (UID u FLAGS (...) INTERNALDATE "..." BODY[HEADER.FIELDS
 * (...)] {n} ...)` line as a {@link ImapHeaderFieldsRow}, or null without a
 * UID. Items may come in any order. Exported for subscription-scan.test.ts.
 */
export function parseHeaderFieldsFetchLine(line: string): ImapHeaderFieldsRow | null {
  const open = line.indexOf("(");
  if (open === -1) return null;
  const tokens = tokenize(line.slice(open));
  const attrs = Array.isArray(tokens[0]) ? tokens[0] : tokens;
  let replyEnvelope: ImapHeaderFieldsRow["replyEnvelope"];
  let uid = 0;
  let flags: string[] = [];
  let internalDate: string | null = null;
  let headers = "";
  let sizeBytes: number | undefined;
  for (let i = 0; i < attrs.length; i++) {
    const key = attrs[i];
    if (key === "UID" && typeof attrs[i + 1] === "string") {
      uid = Number(attrs[++i]);
    } else if (key === "ENVELOPE" && Array.isArray(attrs[i + 1])) {
      const env = attrs[++i] as Token[];
      replyEnvelope = { from: parseAddressList(env[2]).map((a) => a.email), inReplyTo: asStr(env[8]) };
    } else if (key === "RFC822.SIZE" && typeof attrs[i + 1] === "string") {
      const size = Number(attrs[++i]);
      if (Number.isSafeInteger(size) && size >= 0) sizeBytes = size;
    } else if (key === "FLAGS" && Array.isArray(attrs[i + 1])) {
      flags = (attrs[++i] as Token[]).filter((t): t is string => typeof t === "string");
    } else if (key === "INTERNALDATE" && typeof attrs[i + 1] === "string") {
      internalDate = parseInternalDate(attrs[++i] as string);
    } else if (
      // Tokenizes as the atom "BODY[HEADER.FIELDS", the field list, the atom
      // "]", then the value (see the same branch in parseFetchLine).
      typeof key === "string" && key.toUpperCase() === "BODY[HEADER.FIELDS" && Array.isArray(attrs[i + 1]) && attrs[i + 2] === "]" &&
      typeof attrs[i + 3] === "string"
    ) {
      const value = attrs[i + 3] as string;
      headers = value === "NIL" ? "" : decodeRawHeaderOctets(value);
      i += 3;
    }
  }
  return Number.isInteger(uid) && uid > 0 ? { uid, flags, internalDate, headers, ...(replyEnvelope ? { replyEnvelope } : {}), ...(sizeBytes === undefined ? {} : { sizeBytes }) } : null;
}

/**
 * Parse a single "* N FETCH (...)" line into a summary.
 *
 * `previewCut`, when given, collects the rows whose preview came out "" from a
 * prefix the fetch cut (exactly `prefixBytes` octets of a longer text part),
 * for `extendCutPreviewsUnlocked` to look further into.
 */
function parseFetchLine(
  line: string,
  includeCc = false,
  previewCut?: { prefixBytes: number; cut: Map<number, PreviewCut> },
  rank?: { part: PreviewPartInfo | null },
  ranked?: Map<number, ImapMessageSummary>,
  parts?: WeakMap<ImapMessageSummary, { part: PreviewPartInfo | null }>,
): ImapMessageSummary | null {
  const open = line.indexOf("(");
  if (open === -1) return null;
  const tokens = tokenize(line.slice(open));
  // tokens[0] is the parenthesised attribute list.
  const attrs = Array.isArray(tokens[0]) ? tokens[0] : tokens;

  let uid = 0;
  let flags: string[] = [];
  let envelope: ImapEnvelope = {
    subject: "(no subject)",
    from: [],
    to: [],
    date: new Date().toISOString(),
    messageId: "",
  };
  let hasAttachments = false;
  let preview = "";
  // The preview is decoded after the loop, from what BODYSTRUCTURE (in the
  // same reply, in either order) says part one is.
  let structure: Token[] | null = null;
  let previewSource: string | null = null;
  let referencesHeader: string | undefined;
  // Gmail items: only ever in a reply to a client-api FETCH that asked for them.
  let gm: { gmThreadId?: string; gmMessageId?: string; gmLabels?: string[] } | null = null;

  for (let i = 0; i < attrs.length; i++) {
    const key = attrs[i];
    if (key === "UID" && typeof attrs[i + 1] === "string") {
      uid = Number(attrs[i + 1]);
    } else if (key === "X-GM-THRID" && typeof attrs[i + 1] === "string") {
      (gm ??= {}).gmThreadId = attrs[i + 1] as string;
      i++;
    } else if (key === "X-GM-MSGID" && typeof attrs[i + 1] === "string") {
      (gm ??= {}).gmMessageId = attrs[i + 1] as string;
      i++;
    } else if (key === "X-GM-LABELS" && Array.isArray(attrs[i + 1])) {
      (gm ??= {}).gmLabels = (attrs[i + 1] as Token[]).filter((t): t is string => typeof t === "string");
      i++;
    } else if (key === "FLAGS" && Array.isArray(attrs[i + 1])) {
      flags = (attrs[i + 1] as Token[]).filter((t): t is string => typeof t === "string");
    } else if (key === "ENVELOPE" && Array.isArray(attrs[i + 1])) {
      envelope = parseEnvelope(attrs[i + 1] as Token[], includeCc);
    } else if (key === "BODYSTRUCTURE" && Array.isArray(attrs[i + 1])) {
      hasAttachments = bodyStructureHasAttachment(attrs[i + 1] as Token[]);
      structure = attrs[i + 1] as Token[];
    } else if (
      // `BODY[HEADER.FIELDS (REFERENCES)] <string>` tokenizes as the atom
      // "BODY[HEADER.FIELDS", the list, the atom "]", then the value. Only a
      // client-api FETCH asks for it; without this branch the value is ignored
      // exactly as before (it is never mistaken for the preview: the token
      // after "BODY[HEADER.FIELDS" is a list, not a string).
      key === "BODY[HEADER.FIELDS" && Array.isArray(attrs[i + 1]) && attrs[i + 2] === "]" &&
      typeof attrs[i + 3] === "string"
    ) {
      // The reader hands back exact octets (byte-string.ts). A header value is
      // text, so it takes the same decoding every ENVELOPE string takes
      // (`asStr`): no byte string reaches `references`, `thread_key` or JSON.
      referencesHeader = decodeRawHeaderOctets(attrs[i + 3] as string);
      i += 3;
    } else if (
      typeof key === "string" && key.startsWith("BODY[") &&
      typeof attrs[i + 1] === "string"
    ) {
      previewSource = attrs[i + 1] as string;
    }
  }
  // A server that ignored `<0.N>` sent the whole part: keep the N octets a
  // compliant one would have, so the preview and the cut test below see the
  // same input either way and the decoder never walks a whole body.
  if (previewSource !== null && previewCut !== undefined && previewSource.length > previewCut.prefixBytes) {
    previewSource = previewSource.slice(0, previewCut.prefixBytes);
  }
  const original = ranked?.get(uid);
  if (ranked && !original) return null;
  if (original) {
    envelope = original.envelope;
    hasAttachments = original.hasAttachments;
  }
  if (rank && structure) rank.part = partOneOfStructure(structure);
  if (previewSource !== null) {
    const part = structure ? partOneOfStructure(structure) : (original && parts?.get(original)?.part) ?? null;
    preview = cleanPreviewFromBodyPart(previewSource, part);
    if (
      preview === "" && uid && previewCut !== undefined && previewSource.length >= previewCut.prefixBytes &&
      // A text part, or a nested multipart (part null), that goes on past the prefix.
      (part === null ? structure !== null : part.type === "text" && (part.size == null || part.size > previewSource.length))
    ) {
      previewCut.cut.set(uid, { source: previewSource, part });
    }
  }

  if (!uid) return null;
  if (referencesHeader !== undefined) {
    return { uid, flags, envelope, hasAttachments, preview, referencesHeader, ...(gm ?? {}) };
  }
  return { uid, flags, envelope, hasAttachments, preview, ...(gm ?? {}) };
}

// The preview generator is `cleanPreviewFromBodyPart` in text-extract.ts, for
// every caller. It is given the part's source and what BODYSTRUCTURE says the
// part is, and it descends through a nested multipart using mime.ts, the same
// parser the `read` path uses. Do not grow a second one here: a private decoder
// in this file is what once shipped MIME framing as a preview (F-03,
// 2026-09-20), and a guessing one beside it is what shipped CSS (2026-10-04).

/** Parse an IMAP ENVELOPE token list into structured fields. */
function parseEnvelope(env: Token[], includeCc = false): ImapEnvelope {
  const date = asStr(env[0]);
  const subject = asStr(env[1]);
  const from = parseAddressList(env[2]);
  const to = parseAddressList(env[5]);
  const messageId = asStr(env[9]);

  return {
    subject: subject || "(no subject)",
    from,
    to,
    date: date ? normalizeDate(date) : new Date().toISOString(),
    messageId: messageId || "",
    // client-api only; an MCP call's envelope object has the keys it always had.
    ...(wantsThreadHeaders() ? { inReplyTo: asStr(env[8]) || "" } : {}),
    // ENVELOPE is (date subject from sender reply-to to cc bcc in-reply-to
    // message-id): cc is field 6. Opt-in, see `ImapEnvelope.cc`.
    ...(includeCc ? { cc: parseAddressList(env[6]) } : {}),
  };
}

/** IMAP address list: list of (name adl mailbox host). */
function parseAddressList(token: Token | undefined): ImapAddress[] {
  if (!Array.isArray(token)) return [];
  const out: ImapAddress[] = [];
  for (const entry of token) {
    if (!Array.isArray(entry)) continue;
    const name = asStr(entry[0]);
    const mailbox = asStr(entry[2]);
    const host = asStr(entry[3]);
    const email = host ? `${mailbox}@${host}` : mailbox;
    if (email) out.push({ name, email });
  }
  return out;
}

/**
 * What a BODYSTRUCTURE says about the part `BODY[1]` addresses: the message
 * itself when it is not a multipart, otherwise its first child. Null when that
 * child is a multipart too (its source then carries its own part headers).
 */
function partOneOfStructure(structure: Token[]): PreviewPartInfo | null {
  let part: Token[] = structure;
  if (Array.isArray(part[0])) part = part[0];
  if (Array.isArray(part[0])) return null;
  const type = asStr(part[0]).toLowerCase();
  if (!type) return null;
  let charset: string | null = null;
  const params = part[2];
  if (Array.isArray(params)) {
    for (let i = 0; i + 1 < params.length; i += 2) {
      if (asStr(params[i]).toLowerCase() === "charset") charset = asStr(params[i + 1]) || null;
    }
  }
  return {
    type,
    subtype: asStr(part[1]).toLowerCase(),
    charset,
    encoding: asStr(part[5]).toLowerCase() || null,
    // body-fld-octets: lets the preview tell a whole part from a cut prefix.
    size: typeof part[6] === "string" && /^\d+$/.test(part[6]) ? Number(part[6]) : null,
  };
}

/** Heuristic: a BODYSTRUCTURE contains an attachment disposition. */
function bodyStructureHasAttachment(token: Token[]): boolean {
  let found = false;
  const walk = (t: Token): void => {
    if (found) return;
    if (typeof t === "string") {
      if (t.toLowerCase() === "attachment") found = true;
      return;
    }
    for (const child of t) walk(child);
  };
  for (const t of token) walk(t);
  return found;
}

/**
 * An ENVELOPE string. Envelope fields are header values, and a sender that
 * puts raw 8-bit octets in a header (a UTF-8 or windows-1252 subject with no
 * RFC 2047 encoding) gets them decoded here; anything 7-bit is returned as is.
 */
function asStr(t: Token | undefined): string {
  if (typeof t !== "string") return "";
  if (t === "NIL") return "";
  return decodeRawHeaderOctets(t);
}

/** Convert an RFC 5322 date string to an ISO 8601 timestamp; fall back to now. */
function normalizeDate(raw: string): string {
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? new Date().toISOString() : new Date(ms).toISOString();
}

/**
 * Tokenize an IMAP parenthesised response into nested arrays of atoms/strings.
 * Handles quoted strings (with escapes), NIL atoms, numbers, and nesting.
 */
function tokenize(input: string): Token[] {
  let i = 0;

  function parseList(): Token[] {
    const list: Token[] = [];
    // assumes input[i] === '('
    i++; // consume '('
    while (i < input.length) {
      const ch = input[i];
      if (ch === ")") {
        i++;
        return list;
      }
      if (ch === " ") {
        i++;
        continue;
      }
      if (ch === "(") {
        list.push(parseList());
        continue;
      }
      if (ch === '"') {
        list.push(parseQuoted());
        continue;
      }
      list.push(parseAtom());
    }
    return list;
  }

  function parseQuoted(): string {
    let start = ++i;
    let value = "";
    while (i < input.length) {
      const ch = input[i++];
      if (ch === '"') return value + input.slice(start, i - 1);
      if (ch === "\\" && i < input.length) {
        value += input.slice(start, i - 1) + input[i++];
        start = i;
      }
    }
    return value + input.slice(start);
  }

  function parseAtom(): string {
    const start = i;
    while (i < input.length) {
      const ch = input[i];
      if (ch === " " || ch === "(" || ch === ")" || ch === '"') break;
      i++;
    }
    return input.slice(start, i);
  }

  const result: Token[] = [];
  while (i < input.length) {
    const ch = input[i];
    if (ch === "(") {
      result.push(parseList());
    } else if (ch === " ") {
      i++;
    } else if (ch === '"') {
      result.push(parseQuoted());
    } else if (ch === ")") {
      return []; // Unmatched close. parseAtom would consume zero characters.
    } else {
      result.push(parseAtom());
    }
  }
  return result;
}

export interface SectionBatch {
  uids: number[];
  selection?: number;
  missing?: Set<number>;
  small?: Set<number>;
  failedProbe?: boolean;
  client?: ImapClient;
  plans?: Map<number, number[]>;
}

function validUid(uid: number) {
  return Number.isSafeInteger(uid) && uid > 0 && uid <= 0xffffffff;
}

function sectionAttributes(line: string) {
  const attrs = new Map<string, Token>();
  if (!/^\* \d+ FETCH \(/i.test(line)) return attrs;
  const list = tokenize(line.slice(line.indexOf("(")))[0];
  if (Array.isArray(list)) {
    for (let i = 0; i + 1 < list.length; i += 2) {
      const name = list[i];
      if (typeof name === "string") attrs.set(name.toUpperCase(), list[i+1]);
    }
  }
  return attrs;
}

function sectionPlan(attrs: Map<string, Token>) {
  const size = Number(attrs.get("RFC822.SIZE"));
  const tree = attrs.get("BODYSTRUCTURE");
  if (!Number.isSafeInteger(size) || size > DEFAULT_MAX_LITERAL_BYTES ||
      !Array.isArray(tree) || !Array.isArray(tree[0])) return null;
  const count = tree.findIndex(t => !Array.isArray(t));
  if (count < 2 || count > 16 || !/^(mixed|related)$/i.test(String(tree[count]))) return null;
  const bytes: number[] = [];
  for (const part of tree.slice(1, count)) {
    if (!Array.isArray(part) || typeof part[0] !== "string" ||
        /^(multipart|message)$/i.test(part[0]) || String(part[5]).toUpperCase() !== "BASE64") return null;
    // Text leaves include a line count before the extension fields.
    const disposition = part[/^text$/i.test(part[0]) ? 9 : 8];
    if (!Array.isArray(disposition) || !/^(attachment|inline)$/i.test(String(disposition[0]))) return null;
    const n = Number(part[6]);
    if (!Number.isSafeInteger(n) || n <= 0) return null;
    bytes.push(n);
  }
  const total = bytes.reduce((a,b) => a+b, 0);
  return total >= 1024 * 1024 && total < size ? bytes : null;
}
