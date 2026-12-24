// ---------------------------------------------------------------------------
// outlook-graph.ts — the Microsoft Graph transport for the Outlook connector.
//
// ── Why this is a module ───────────────────────────────────────────────────
// Until 2026-09-25 every Outlook call in index.ts was a hand-rolled `fetch`
// against graph.microsoft.com, forty-one of them, and none of that code had
// ever run against real Graph (zero Outlook inboxes in prod, ever). A pre-launch
// audit found the same handful of mistakes repeated across those call sites:
//
//   * no Retry-After handling, so one 429 from Exchange's per-mailbox throttle
//     failed the whole tool call;
//   * no `Prefer: IdType="ImmutableId"`, so every message id we handed out died
//     the moment the message was moved (and a sent draft's id was useless);
//   * 403 read as "reconnect", which sends a user whose tenant policy blocks an
//     operation around an OAuth loop that can never fix it;
//   * `$search` double-quoted, `$filter` + `$orderby` in an order Graph rejects
//     with InefficientFilter, folder names concatenated raw into URL paths;
//   * a reply built with custom `In-Reply-To` / `References` headers, which
//     Graph refuses outright (only `x-` headers are settable);
//   * no upload session, so any attachment past ~3 MB broke sendMail.
//
// Everything below is either the one wrapper those call sites now share
// ({@link graphFetch}) or a pure/injectable helper for the flows that need more
// than one request. index.ts calls `Deno.serve` at module load and exports
// nothing, so logic that only lives there can be pinned by a source scan and
// nothing more; here it can be run for real by outlook-graph.test.ts with a
// stubbed `globalThis.fetch`.
//
// ── Doc sources (checked 2026-09-25) ───────────────────────────────────────
//   Throttling + Retry-After, 4 concurrent requests per mailbox:
//     https://learn.microsoft.com/en-us/graph/throttling
//     https://learn.microsoft.com/en-us/graph/throttling-limits#outlook-service-limits
//   Immutable ids (and "the draft's immutable id IS the Sent Items copy"):
//     https://learn.microsoft.com/en-us/graph/outlook-immutable-id
//   $filter + $orderby rules (InefficientFilter):
//     https://learn.microsoft.com/en-us/graph/api/user-list-messages
//   $search syntax (whole value in double quotes, inner quotes backslashed):
//     https://learn.microsoft.com/en-us/graph/search-query-parameter
//   internetMessageHeaders only accepts `x-` headers; createReply / send:
//     https://learn.microsoft.com/en-us/graph/api/message-createreply
//     https://learn.microsoft.com/en-us/graph/api/message-send
//   Large attachments (upload session, 320 KiB-multiple chunks, no auth header
//   on the PUT):
//     https://learn.microsoft.com/en-us/graph/outlook-large-attachments
//   Token refresh rotates the refresh token:
//     https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow#refresh-the-access-token
// ---------------------------------------------------------------------------

import { bindMailbox, mailboxPath, outlookCredential, SHARED_SCOPES } from "./outlook-identity.ts";
import { currentByteTicket } from "./byte-budget.ts";
import { publishGraphCooldown, waitGraphCooldown } from "./graph-cooldown.ts";
import { graphQueue } from "./graph-mailbox.ts";
import { assertOutboundRecipientsAllowed, outboundAllowlist } from "./outbound-allowlist.ts";

export const GRAPH_BASE = "https://graph.microsoft.com/v1.0";

/**
 * Sent on EVERY Graph request. Messages and attachments come back with ids that
 * survive a move between folders, and a draft keeps its id after it is sent
 * (the id then names the copy in Sent Items). Containers (mailFolders) ignore
 * it; their ids were always stable. Graph only honours the header on the
 * request that carries it, so it cannot be set once and forgotten.
 */
export const IMMUTABLE_ID_PREFER = 'IdType="ImmutableId"';

// ─────────────────────────────────────────────────────────────────────────────
// Retry policy
// ─────────────────────────────────────────────────────────────────────────────

export interface GraphRetryPolicy {
  /** Retries after the first attempt. 2 means at most 3 requests. */
  maxRetries: number;
  /** The most any single Retry-After wait may be. A longer ask is not honoured. */
  maxSingleWaitMs: number;
  /** The most all waits of one call may add up to. */
  maxTotalWaitMs: number;
}

/**
 * Two retries, never more than 8 seconds of waiting in total.
 *
 * The edge function's tool budget is 30 seconds and a search already spends
 * most of it on the request itself. A throttle that wants us gone for longer
 * than this is answered with the 429 it sent, which every caller already turns
 * into an honest error, rather than with a worker that dies of wall-clock.
 */
export const DEFAULT_GRAPH_RETRY: GraphRetryPolicy = {
  maxRetries: 2,
  maxSingleWaitMs: 5_000,
  maxTotalWaitMs: 8_000,
};

/**
 * 429 is Graph's throttle; 503 is "service unavailable", which Graph also sends
 * with a Retry-After when a backend is shedding load. Both mean the request was
 * NOT processed, so repeating it cannot duplicate a send. 504 is deliberately
 * absent: a gateway timeout says nothing about whether the work happened.
 */
const RETRYABLE_STATUS = new Set([429, 503]);

let sleepImpl: (ms: number) => Promise<void> = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Test seam: replace the sleeper so retry tests do not actually wait. */
export function setGraphSleepForTests(fn: ((ms: number) => Promise<void>) | null): void {
  sleepImpl = fn ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
}

/**
 * Milliseconds a Retry-After header asks for, or null when absent/unreadable.
 * The header is either delta-seconds or an HTTP date (RFC 9110 §10.2.3).
 */
export function parseRetryAfterMs(value: string | null, nowMs = Date.now()): number | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const at = Date.parse(trimmed);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, at - nowMs);
}

/**
 * `fetch` with Graph's throttling contract: on 429/503 wait what Retry-After
 * asks (1s, then 2s, when it asks nothing) and try again, within the policy's
 * bounds. The response that could not be retried is returned as it is, so the
 * caller's own status handling still decides what the failure means.
 *
 * `init.body` must be re-sendable (a string or bytes), which every caller here
 * satisfies; a stream would be consumed by the first attempt.
 */
export async function fetchWithGraphRetry(
  url: string,
  init: RequestInit,
  policy: GraphRetryPolicy = DEFAULT_GRAPH_RETRY,
  mailbox?: string,
): Promise<Response> {
  let waited = 0;
  for (let attempt = 0;; attempt++) {
    const batch = url.endsWith("/$batch");
    if (mailbox && (batch || (init.method ?? "GET") === "GET")) {
      await waitGraphCooldown(mailbox, sleepImpl);
    }
    const resp = mailbox
      ? await graphQueue.run(mailbox, batch, () => fetch(url, init),
        (response) => (init.method ?? "GET") === "GET" && response.ok)
      : await fetch(url, init);
    const t = currentByteTicket();
    if (t) {
      t.graphAttempts++;
      const size = resp.headers.get("content-length");
      if (size && /^\d+$/.test(size)) t.graphResponseBytes += Number(size);
      else t.graphUnknownSizes++;
    }
    if (!RETRYABLE_STATUS.has(resp.status)) return resp;
    const asked = parseRetryAfterMs(resp.headers.get("retry-after"));
    const wait = asked ?? 1000 * 2 ** attempt;
    await publishGraphCooldown(mailbox, wait);
    const retry = attempt < policy.maxRetries && wait <= policy.maxSingleWaitMs && waited + wait <= policy.maxTotalWaitMs;
    console.info("[mcp-server] graph_backoff", {
      batch, status: resp.status, attempt: attempt + 1, wait_ms: retry ? wait : 0, retry,
    });
    if (!retry) return resp;
    // The discarded response's body must be released, or Deno holds the
    // connection (and warns about a leaked resource in tests).
    await resp.body?.cancel().catch(() => {});
    if (t) t.graphRetryMs += wait;
    waited += wait;
    await sleepImpl(wait);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// graphFetch — the one door to Graph
// ─────────────────────────────────────────────────────────────────────────────

export interface GraphRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Uint8Array | ArrayBuffer | null;
  /** Extra `Prefer` tokens, e.g. `outlook.body-content-type="text"`. */
  prefer?: string[];
  /** Override the retry policy (e.g. `{ ...DEFAULT_GRAPH_RETRY, maxRetries: 0 }`). */
  retry?: GraphRetryPolicy;
}

/**
 * An absolute Graph URL for a `/me/...` path; absolute URLs (nextLinks) pass
 * through untouched.
 *
 * In a path we built, `+` in the query can only be URLSearchParams'
 * form-encoding of a space (a literal plus is `%2B`), and it is rewritten to
 * `%20`: Graph's OData parser is documented with `%20`, and a `$search` or
 * `$filter` is exactly where a mis-decoded space turns into a 400.
 */
export function graphUrl(pathOrUrl: string): string {
  if (/^https:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const q = pathOrUrl.indexOf("?");
  const path = q === -1 ? pathOrUrl : `${pathOrUrl.slice(0, q)}?${pathOrUrl.slice(q + 1).replace(/\+/g, "%20")}`;
  return `${GRAPH_BASE}${path.startsWith("/") ? "" : "/"}${path}`;
}

/**
 * Every Graph call goes through here: bearer auth, `Prefer: IdType=
 * "ImmutableId"` (merged with any other Prefer tokens), and the bounded
 * Retry-After retry. Status handling stays with the caller; see
 * {@link graphErrorFromResponse} for the shared mapping.
 */
export async function graphFetch(
  accessToken: string,
  pathOrUrl: string,
  init: GraphRequestInit = {},
): Promise<Response> {
  const target = outlookCredential(accessToken).delegation?.target;
  const batch = pathOrUrl === "/$batch";
  const url = graphUrl(batch ? pathOrUrl : mailboxPath(pathOrUrl, target));
  let body: BodyInit | null | undefined;
  if (init.body instanceof Uint8Array) {
    // A plain ArrayBuffer view: Deno's fetch typings reject a Uint8Array over
    // ArrayBufferLike, and this makes the octets a BodyInit.
    body = init.body.slice().buffer as ArrayBuffer;
  } else {
    body = init.body;
  }
  if (batch) {
    const payload = JSON.parse(String(body));
    for (const request of payload.requests) {
      if (request.method !== "GET") throw new Error("Only Graph reads may be batched");
      request.url = mailboxPath(request.url, target);
    }
    body = JSON.stringify(payload);
  }
  const send = (token: string): Promise<Response> => {
    const credential = outlookCredential(token);
    if (credential.delegation?.target !== target) throw new Error("Outlook mailbox changed");
    const headers: Record<string, string> = { ...(init.headers ?? {}) };
    headers["Authorization"] = `Bearer ${credential.token}`;
    const prefer = [IMMUTABLE_ID_PREFER, ...(init.prefer ?? [])];
    const callerPrefer = headers["Prefer"];
    if (callerPrefer) prefer.push(callerPrefer);
    headers["Prefer"] = prefer.join(", ");
    return fetchWithGraphRetry(url, { method: init.method ?? "GET", headers, body, redirect: "error" }, init.retry, graphAuthRecovery.get(token)?.mailbox);
  };
  // A token an earlier 401 in this isolate already replaced is not sent again:
  // the caller may still hold the old string for the rest of its request.
  const token = replacedGraphTokens.get(accessToken) ?? accessToken;
  const resp = await send(token);
  return await recoverGraphAuth(token, url, resp, send);
}

/** `graphFetch` with a JSON body and Content-Type set. */
export function graphJson(
  accessToken: string,
  pathOrUrl: string,
  method: string,
  payload: unknown,
  extra: Omit<GraphRequestInit, "method" | "body"> = {},
): Promise<Response> {
  return graphFetch(accessToken, pathOrUrl, {
    ...extra,
    method,
    headers: { ...(extra.headers ?? {}), "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A Graph failure that is not "sign in again".
 *
 * `name` is set so provider-error.ts can classify by name without importing
 * this module, the same convention the IMAP error classes follow. The message
 * keeps the `<context> error <status>` shape, which is what
 * `classifyProviderError` reads as an `http_error` and `providerErrorSignals`
 * turns into an `http_<status>` signal.
 */
export class OutlookGraphError extends Error {
  readonly status: number;
  readonly code: string | null;
  constructor(message: string, status: number, code: string | null) {
    super(message);
    this.name = "OutlookGraphError";
    this.status = status;
    this.code = code;
  }
}

/** Graph's `{ error: { code, message } }` envelope, tolerating anything else. */
export async function readGraphError(
  resp: Response,
): Promise<{ code: string | null; message: string }> {
  let text = "";
  try {
    text = await resp.text();
  } catch {
    /* body already consumed or unreadable */
  }
  try {
    const parsed = JSON.parse(text) as { error?: { code?: string; message?: string } };
    return {
      code: parsed.error?.code ?? null,
      message: parsed.error?.message ?? (resp.statusText || `HTTP ${resp.status}`),
    };
  } catch {
    return { code: null, message: text.trim().slice(0, 300) || resp.statusText || `HTTP ${resp.status}` };
  }
}

/**
 * The shared status mapping for a failed Graph response.
 *
 *   401                 → Error("outlook_auth_failed"). For a token from
 *                         outlookAccessTokenForGraph a caller never sees a
 *                         401: graphFetch has already refreshed and retried,
 *                         and turned a persistent 401 into OutlookNoMailboxError
 *                         (see "401 recovery" below). Only a failed refresh
 *                         (invalid_grant) means reconnect.
 *   403                 → OutlookGraphError naming a PERMISSION refusal. This
 *                         is tenant policy, a missing consent on a shared
 *                         mailbox, or an operation the account type does not
 *                         allow — none of which a reconnect repairs, so it
 *                         must never be reported as "reconnect".
 *   404 folder missing  → a message containing "does not exist", which both
 *                         FOLDER_MISSING_RE in index.ts and provider-error.ts
 *                         already read as folder_missing.
 *   anything else       → OutlookGraphError with Graph's own code and words.
 *
 * Call sites map their own 404 (message_not_found / draft_not_found) and 429
 * (quota_exceeded on the send paths) BEFORE calling this, because those depend
 * on what the call was addressing.
 */
export async function graphErrorFromResponse(resp: Response, context: string): Promise<Error> {
  if (resp.status === 401) {
    await resp.body?.cancel().catch(() => {});
    return new Error("outlook_auth_failed");
  }
  const { code, message } = await readGraphError(resp);
  const tag = code ? ` (${code})` : "";
  if (resp.status === 403) {
    return new OutlookGraphError(
      `${context} error 403${tag}: Microsoft refused this request for lack of permission: ` +
        `${message} This is a mailbox permission or organisation policy, not an expired ` +
        `sign-in, so reconnecting the inbox will not change it.`,
      403,
      code,
    );
  }
  if (resp.status === 404 && code === "ErrorFolderNotFound") {
    return new OutlookGraphError(
      `${context} error 404${tag}: the folder does not exist in this mailbox.`,
      404,
      code,
    );
  }
  return new OutlookGraphError(`${context} error ${resp.status}${tag}: ${message}`, resp.status, code);
}

// ─────────────────────────────────────────────────────────────────────────────
// Send refusals: a Graph 4xx on sendMail / send / forward means NOT SENT
// ─────────────────────────────────────────────────────────────────────────────
//
// Found live on 2026-09-25 against an outlook.com mailbox Microsoft had blocked
// from sending: every /send answered 403 ErrorAccountSuspend, and every one was
// reported as "delivery status unknown — it may or may not have been
// delivered". It was not delivered, and saying otherwise sends the caller off to
// reconcile Sent Items for mail that never existed.
//
// sendMail, /send and /forward are synchronous submissions: Graph validates
// the request and hands the message to the transport before it answers, and a
// 4xx is the submission being refused. So a 4xx is a definite "not sent". A
// 5xx (and 504 in particular), a dropped connection and a timeout stay
// "unknown": the request may have been processed before the failure.

/**
 * Graph error codes that refuse the ACCOUNT rather than the message: every
 * other message in the same batch would be refused the same way, so a batch
 * stops at the first one instead of trying the rest.
 */
const ACCOUNT_LEVEL_SEND_CODES = new Set([
  "ErrorAccountSuspend",
  "ErrorAccountDisabled",
  "ErrorMessageSubmissionBlocked",
  "ErrorSubmissionQuotaExceeded",
  "ErrorQuotaExceeded",
  "ErrorSendAsDenied",
  "ErrorAccessDenied",
  "ErrorExceededMessageLimit",
  "MailboxNotEnabledForRESTAPI",
]);

/** A remedy the agent can pass on, for the codes where one is known. */
export function graphSendRefusalHint(code: string | null): string | null {
  switch (code) {
    case "ErrorAccountSuspend":
    case "ErrorMessageSubmissionBlocked":
    case "ErrorAccountDisabled":
      return "Microsoft has blocked sending from this account. The user must sign in at " +
        "outlook.com (or Outlook on the web) to unblock it; Microsoft usually asks them to " +
        "verify the account there. Nothing can be sent from this inbox until they do.";
    case "ErrorSubmissionQuotaExceeded":
    case "ErrorExceededMessageLimit":
      return "The account has reached Microsoft's sending limit. It resets on Microsoft's " +
        "schedule (usually within 24 hours); sending again before then will be refused the same way.";
    case "ErrorQuotaExceeded":
      return "The mailbox is full, so Microsoft cannot store the sent copy. The user must free " +
        "up space in the mailbox before anything can be sent.";
    case "ErrorSendAsDenied":
      return "This account is not permitted to send as that address.";
    case "ErrorInvalidRecipients":
      return "Check the recipient addresses.";
    default:
      return null;
  }
}

/**
 * A send Microsoft refused with a 4xx: the message was NOT sent. Carries
 * Graph's own code and words so the agent can tell the user what Microsoft
 * said, and `accountLevel` so a batch knows to stop.
 */
export class GraphSendRefusedError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly graphMessage: string;
  readonly accountLevel: boolean;
  readonly hint: string | null;
  constructor(context: string, status: number, code: string | null, graphMessage: string) {
    const tag = code ? ` (${code})` : "";
    super(`${context} refused ${status}${tag}: ${graphMessage}`);
    this.name = "GraphSendRefusedError";
    this.status = status;
    this.code = code;
    this.graphMessage = graphMessage;
    this.accountLevel = status === 403 || (code !== null && ACCOUNT_LEVEL_SEND_CODES.has(code));
    this.hint = graphSendRefusalHint(code);
  }
}

/**
 * The error for a failed send request (sendMail, /send, /forward).
 *
 *   401       → Error("outlook_auth_failed"), as everywhere else.
 *   429       → Error("quota_exceeded"): throttled even after the bounded
 *               Retry-After retries. Not sent; the batch stops.
 *   other 4xx → {@link GraphSendRefusedError}: definitely not sent.
 *   5xx       → {@link graphErrorFromResponse}'s OutlookGraphError, which the
 *               handlers keep reporting as "unknown".
 *
 * Callers map a 404 on /send (draft_not_found) themselves, BEFORE this.
 */
export async function graphSendFailure(resp: Response, context: string): Promise<Error> {
  if (resp.status === 401) {
    await resp.body?.cancel().catch(() => {});
    return new Error("outlook_auth_failed");
  }
  if (resp.status === 429) {
    await resp.body?.cancel().catch(() => {});
    return new Error("quota_exceeded");
  }
  if (resp.status >= 400 && resp.status < 500) {
    const { code, message } = await readGraphError(resp);
    return new GraphSendRefusedError(context, resp.status, code, message);
  }
  return await graphErrorFromResponse(resp, context);
}

// ─────────────────────────────────────────────────────────────────────────────
// Immutable ids for $search results
// ─────────────────────────────────────────────────────────────────────────────
//
// Found live on 2026-09-25: `$search` on /messages hands back default REST ids
// (AQMkAD…, 136 chars on outlook.com) even though the request carries
// `Prefer: IdType="ImmutableId"` and Graph answers `Preference-Applied:
// IdType=ImmutableId`. Those ids 404 once the message is moved. A plain list or
// a `$filter` query with the same header returns immutable ids (AAkALg…, 68
// chars). Same on /beta and on a folder-scoped search.
//
// The first fix re-read each hit by id (GET /me/messages/{AQMk…} with the
// header, 20 per $batch). That is a no-op, checked live the same day: the
// batch legs DID carry the header (every leg answered Preference-Applied, the
// responses came back out of order and were mapped by id correctly), but a GET
// by id echoes the id it was addressed with. The Prefer header governs ids
// Graph GENERATES in a collection, not the key you looked a message up by.
//
// translateExchangeIds is the documented converter, but it needs User.Read,
// which this app does not request (Mail.ReadWrite + Mail.Send only).
//
// What works with our scopes, verified live: look each hit up again as a
// COLLECTION query, `/me/mailFolders/{parentFolderId}/messages?$filter=
// internetMessageId eq '…'`, which returns the immutable id. Scoping to the
// hit's own folder keeps a copy of the same message in another folder (a
// self-sent mail in Sent Items and Inbox) from being picked; two matches in
// one folder are told apart by receivedDateTime, and anything still ambiguous
// keeps its search id rather than risk naming a different message.

/** Graph's JSON batching limit: 20 requests per $batch. */
export const GRAPH_BATCH_MAX = 20;

/** The fields of a `$search` hit {@link graphImmutableMessageIds} needs. */
export interface GraphSearchHit {
  id: string;
  internetMessageId?: string | null;
  parentFolderId?: string | null;
  receivedDateTime?: string | null;
}

/** The re-lookup for one hit: a $filter collection query, which honours Prefer. */
export function graphImmutableLookupUrl(hit: GraphSearchHit): string | null {
  const imid = hit.internetMessageId;
  if (!imid) return null;
  const base = hit.parentFolderId
    ? `/me/mailFolders/${encodeURIComponent(hit.parentFolderId)}/messages`
    : "/me/messages";
  const filter = encodeURIComponent(`internetMessageId eq '${imid.replace(/'/g, "''")}'`);
  return `${base}?$filter=${filter}&$select=id,receivedDateTime&$top=5`;
}

/** The one immutable id a lookup's rows name for `hit`, or null when unsure. */
function pickImmutableId(
  hit: GraphSearchHit,
  rows: { id?: string; receivedDateTime?: string }[],
): string | null {
  const withId = rows.filter((r) => typeof r.id === "string" && r.id);
  if (withId.length === 1) return withId[0].id!;
  if (withId.length > 1 && hit.receivedDateTime) {
    const same = withId.filter((r) => r.receivedDateTime === hit.receivedDateTime);
    if (same.length === 1) return same[0].id!;
  }
  return null;
}

/**
 * Map each search hit's id to its immutable form. A hit that could not be
 * looked up (no internetMessageId, a message deleted since the search, an
 * ambiguous match, a throttled leg that still failed) maps to itself: a
 * mutable id is still a working id until the message moves, while dropping
 * the row would hide a real match.
 */
export async function graphImmutableMessageIds(
  accessToken: string,
  hits: readonly GraphSearchHit[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const byId = new Map<string, GraphSearchHit>();
  for (const h of hits) if (h.id && !byId.has(h.id)) byId.set(h.id, h);
  const todo: { hit: GraphSearchHit; url: string }[] = [];
  for (const hit of byId.values()) {
    const url = graphImmutableLookupUrl(hit);
    if (url) todo.push({ hit, url });
    else out.set(hit.id, hit.id);
  }
  const retry: { hit: GraphSearchHit; url: string }[] = [];
  let retryAt = 0;
  // A throttled batch must not be immediately replayed as twenty GETs.
  // Honour the longest delay once for the group, even across batch chunks.
  let remainingWait = DEFAULT_GRAPH_RETRY.maxTotalWaitMs;
  const waitUntilReady = async () => {
    const ms = Math.max(0, retryAt - Date.now());
    if (ms > DEFAULT_GRAPH_RETRY.maxSingleWaitMs || ms > remainingWait) return false;
    if (ms) {
      const ticket = currentByteTicket();
      if (ticket) ticket.graphRetryMs += ms;
      remainingWait -= ms;
      await sleepImpl(ms);
    }
    retryAt = 0;
    return true;
  };
  for (let i = 0; i < todo.length; i += GRAPH_BATCH_MAX) {
    if (retryAt && !await waitUntilReady()) {
      for (const { hit } of todo.slice(i)) out.set(hit.id, hit.id);
      break;
    }
    const chunk = todo.slice(i, i + GRAPH_BATCH_MAX);
    const resp = await graphJson(accessToken, "/$batch", "POST", {
      requests: chunk.map(({ url }, j) => ({
        id: String(j),
        method: "GET",
        url,
        headers: { Prefer: IMMUTABLE_ID_PREFER },
      })),
    });
    if (!resp.ok) {
      await resp.body?.cancel().catch(() => {});
      if (RETRYABLE_STATUS.has(resp.status)) {
        retryAt = Date.now() + (parseRetryAfterMs(resp.headers.get("retry-after")) ?? 1000);
      }
      retry.push(...chunk);
      continue;
    }
    const data = (await resp.json()) as {
      responses?: {
        id?: string;
        status?: number;
        headers?: Record<string, string>;
        body?: { value?: { id?: string; receivedDateTime?: string }[] };
      }[];
    };
    const seen = new Set<number>();
    // Batch responses arrive in any order (seen live): map by request id.
    for (const r of data.responses ?? []) {
      const j = Number(r.id);
      if (!Number.isInteger(j) || j < 0 || j >= chunk.length || seen.has(j)) continue;
      seen.add(j);
      const { hit } = chunk[j];
      if (r.status === 200) {
        out.set(hit.id, pickImmutableId(hit, r.body?.value ?? []) ?? hit.id);
      } else if (r.status === 429 || r.status === 503) {
        const raw = Object.entries(r.headers ?? {}).find(([k]) => k.toLowerCase() === "retry-after")?.[1];
        const delay = parseRetryAfterMs(raw == null ? null : String(raw)) ?? 1000;
        retryAt = Math.max(retryAt, Date.now() + delay);
        console.info("[mcp-server] graph_batch_throttle", { status: r.status, retry_after_ms: delay });
        retry.push(chunk[j]);
      } else {
        out.set(hit.id, hit.id);
      }
    }
    if (retryAt) {
      await publishGraphCooldown(graphAuthRecovery.get(accessToken)?.mailbox, retryAt - Date.now());
    }
    chunk.forEach((c, j) => {
      if (!seen.has(j)) retry.push(c);
    });
  }
  // A throttled or failed batch leg: one plain GET each, which carries the
  // shared Retry-After handling. Sequential, since throttling is why we are here.
  if (retryAt && !await waitUntilReady()) {
    for (const { hit } of retry) out.set(hit.id, hit.id);
    return out;
  }
  for (const { hit, url } of retry) {
    try {
      const r = await graphFetch(accessToken, url);
      if (r.ok) {
        const body = (await r.json()) as { value?: { id?: string; receivedDateTime?: string }[] };
        out.set(hit.id, pickImmutableId(hit, body.value ?? []) ?? hit.id);
      } else {
        await r.body?.cancel().catch(() => {});
        out.set(hit.id, hit.id);
      }
    } catch (e) {
      if (e instanceof OutlookNoMailboxError) throw e;
      out.set(hit.id, hit.id);
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// Folder labels for message rows
// ─────────────────────────────────────────────────────────────────────────────

type FolderPathNode = { name: string; parent: string | null };

/** One mailbox, one list/search operation. Share successful lookups between
 * fan-out planning and row labelling, never across requests or mailboxes. */
export class GraphFolderLookup {
  readonly wellKnownIds = new Map<string, string>();
  readonly nodes = new Map<string, FolderPathNode>();

  remember(segment: string, folder: Partial<RawGraphFolder>): void {
    if (!folder.id) return;
    const alias = segment.toLowerCase();
    if (GRAPH_WELL_KNOWN_FOLDERS.has(alias)) this.wellKnownIds.set(alias, folder.id);
    // Partial responses must still fall through to the ordinary path lookup.
    if (typeof folder.displayName === "string" && typeof folder.parentFolderId === "string") {
      this.nodes.set(folder.id, { name: folder.displayName, parent: folder.parentFolderId });
    }
  }

  async resolveAlias(accessToken: string, name: string): Promise<string | null> {
    const known = this.wellKnownIds.get(name);
    if (known) return known;
    try {
      // The root terminates a path. Other aliases, including the localized
      // Inbox when it is an ancestor, can contribute a visible segment.
      const fields = name === "msgfolderroot" ? "id" : "id,displayName,parentFolderId";
      const r = await graphFetch(accessToken, `/me/mailFolders/${encodeURIComponent(name)}?$select=${fields}`);
      if (!r.ok) {
        await r.body?.cancel().catch(() => {});
        return null;
      }
      const folder = await r.json() as Partial<RawGraphFolder>;
      this.remember(name, folder);
      return folder.id ?? null;
    } catch (e) {
      if (e instanceof OutlookNoMailboxError) throw e;
      return null;
    }
  }
}

/**
 * The `folder` label for each of `folderIds` (a message's parentFolderId): the
 * folder's path the way folder_list names it ("Arkiver", "Innboks/Kvitteringer"),
 * except the Inbox itself, which is "INBOX" on every provider and is what
 * resolveFolderId short-circuits. Only the folders actually present on a page
 * are looked up, walking up parentFolderId to the mailbox root, memoised within
 * the call. A folder that cannot be read keeps its id as its label, which
 * resolveFolderId still accepts, so a label is never invented.
 *
 * Until 2026-09-25 a whole-mailbox Outlook search labelled every row "INBOX",
 * wherever the message actually was, though `parentFolderId` was selected.
 */
export async function graphFolderLabels(
  accessToken: string,
  folderIds: readonly string[],
  lookup = new GraphFolderLookup(),
): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const wanted = [...new Set(folderIds.filter((f) => !!f))];
  if (wanted.length === 0) return labels;

  // A list by Inbox already returned the Inbox id alongside its counts.
  if (wanted.length === 1 && wanted[0] === lookup.wellKnownIds.get("inbox")) {
    return labels.set(wanted[0], "INBOX");
  }
  const [inboxId, rootId] = await Promise.all([
    lookup.resolveAlias(accessToken, "inbox"),
    lookup.resolveAlias(accessToken, "msgfolderroot"),
  ]);

  const fetchNode = async (id: string): Promise<FolderPathNode | null> => {
    try {
      const r = await graphFetch(
        accessToken,
        `/me/mailFolders/${encodeURIComponent(id)}?$select=id,displayName,parentFolderId`,
      );
      if (r.ok) {
        const d = (await r.json()) as { displayName?: string; parentFolderId?: string };
        const node = { name: d.displayName ?? id, parent: d.parentFolderId ?? null };
        lookup.nodes.set(id, node);
        return node;
      } else {
        await r.body?.cancel().catch(() => {});
      }
    } catch (e) {
      if (e instanceof OutlookNoMailboxError) throw e;
    }
    return null;
  };

  // Siblings in the same parallel batch may reach their parent before its
  // GET finishes. Share even an unsuccessful result for this walk only.
  const reads = new Map<string, Promise<FolderPathNode | null>>();
  const readNode = (id: string) => {
    const known = lookup.nodes.get(id) ?? reads.get(id);
    if (known) return known;
    const read = fetchNode(id);
    reads.set(id, read);
    return read;
  };

  const pathOf = async (id: string): Promise<string> => {
    if (inboxId && id === inboxId) return "INBOX";
    const names: string[] = [];
    let cur: string | null = id;
    for (let depth = 0; cur && depth < OUTLOOK_FOLDER_WALK_LIMITS.maxDepth; depth++) {
      if (rootId && cur === rootId) break;
      const node = await readNode(cur);
      if (!node) {
        // The folder itself is unreadable: its id is the honest label. An
        // unreadable ANCESTOR leaves the path starting at the part we know.
        if (names.length === 0) return id;
        break;
      }
      names.unshift(node.name);
      cur = node.parent;
    }
    return names.join("/") || id;
  };

  // Graph's per-mailbox concurrency limit is 4.
  for (let i = 0; i < wanted.length; i += OUTLOOK_FOLDER_WALK_LIMITS.concurrency) {
    const batch = wanted.slice(i, i + OUTLOOK_FOLDER_WALK_LIMITS.concurrency);
    const paths = await Promise.all(batch.map(pathOf));
    batch.forEach((id, j) => labels.set(id, paths[j]));
  }
  return labels;
}

/**
 * Graph's well-known folder names (mailFolder resource). resolveFolderId answers
 * an alias ("trash") with one of these, and a display name ("Slettede
 * elementer") with the folder's id — two spellings of one folder.
 *   https://learn.microsoft.com/en-us/graph/api/resources/mailfolder
 */
const GRAPH_WELL_KNOWN_FOLDERS = new Set([
  "archive", "clutter", "conflicts", "conversationhistory", "deleteditems", "drafts",
  "inbox", "junkemail", "localfailures", "msgfolderroot", "outbox",
  "recoverableitemsdeletions", "scheduled", "searchfolders", "sentitems",
  "serverfailures", "syncissues",
]);

/**
 * The folder set an Outlook multi-folder search fans out over: every entry as
 * its real folder id, duplicates dropped (first occurrence keeps its place),
 * plus each id's path for the caller-visible note.
 *
 * Well-known names are turned into ids (one cheap GET each, only when the list
 * has more than one entry and contains one) so "trash" and "Slettede elementer"
 * collapse into ONE leg instead of taking two of the four fan-out slots and
 * returning every Deleted Items row twice. A name Graph will not resolve is
 * kept as it was; the search leg reports it. Paths are only walked when the
 * set is larger than `labelWhenOver`, i.e. when a note will actually name them.
 */
export async function graphCanonicalFanoutFolders(
  accessToken: string,
  folders: readonly string[],
  labelWhenOver: number,
  lookup = new GraphFolderLookup(),
): Promise<{ ids: string[]; labels: Map<string, string> }> {
  const labels = new Map<string, string>();
  if (folders.length <= 1) return { ids: [...folders], labels };
  const wellKnown = [...new Set(folders.map((f) => f.toLowerCase()).filter((f) => GRAPH_WELL_KNOWN_FOLDERS.has(f)))];
  for (let i = 0; i < wellKnown.length; i += OUTLOOK_FOLDER_WALK_LIMITS.concurrency) {
    const batch = wellKnown.slice(i, i + OUTLOOK_FOLDER_WALK_LIMITS.concurrency);
    await Promise.all(batch.map((name) => lookup.resolveAlias(accessToken, name)));
  }
  const ids = [...new Set(folders.map((f) => lookup.wellKnownIds.get(f.toLowerCase()) ?? f))];
  if (ids.length > labelWhenOver) {
    for (const [id, label] of await graphFolderLabels(accessToken, ids, lookup)) labels.set(id, label);
  }
  return { ids, labels };
}

// ─────────────────────────────────────────────────────────────────────────────
// 401 recovery and "this account has no mailbox"
// ─────────────────────────────────────────────────────────────────────────────
//
// A Graph 401 used to mean one thing here: "the token is dead, reconnect". That
// is wrong for a Microsoft account with NO Exchange Online mailbox behind it
// (an Entra admin account without an Exchange licence, a tenant whose mail is
// hosted elsewhere). Found live on 2026-09-25: such an account signs in, gets a
// perfectly valid token (scp "email Mail.ReadWrite Mail.Send openid profile"),
// and Graph answers /me/mailFolders/inbox and /me/messages with 401 and an
// EMPTY body, even straight after a refresh. Every tool call then marked the
// inbox 'error' and told the user to reconnect, which produced the same token
// and the same 401, forever.
//
// The rule now, applied in graphFetch so all ~60 Graph call sites share it:
//
//   * A 401 on a token that was NOT minted during this request: force one
//     refresh and send the request again with the new token.
//       - the refresh fails with invalid_grant / interaction_required: that is
//         the real "reconnect" case, and refreshOnce already throws
//         "outlook_auth_failed" after marking the inbox;
//       - the retry succeeds: it was a stale token, carry on;
//       - the retry is still 401: a freshly minted token being refused can only
//         mean there is no mailbox, so → no mailbox.
//   * A 401 on a token that WAS just minted: → no mailbox, without a second
//     pointless refresh.
//   * MailboxNotEnabledForRESTAPI / MailboxNotSupportedForRESTAPI /
//     ErrorMailboxNotFound with any status, or a 404 on a mailbox ROOT
//     (/me/messages, /me/mailFolders, /me/mailFolders/inbox — which exist in
//     every real mailbox): → no mailbox, directly.
//
// "No mailbox" marks the inbox 'error' with {@link OUTLOOK_NO_MAILBOX_MESSAGE}
// (the inbox cannot work, and the dashboard is where the user reads why) and
// throws {@link OutlookNoMailboxError}, whose message says the opposite of
// "reconnect". It is NOT "outlook_auth_failed", so none of the auth-failure
// branches in index.ts turn it back into a reconnect link.
//
// Recovery only runs for tokens registered through
// {@link outlookAccessTokenForGraph}; a bare graphFetch with an unregistered
// token behaves exactly as before, which keeps the request-shape tests honest.

/** The words shown to the agent, stored in `last_error`, and thrown. */
export const OUTLOOK_NO_MAILBOX_MESSAGE =
  "This Microsoft account has no Outlook / Exchange Online mailbox that Microsoft Graph can reach. " +
  "Microsoft accepted the sign-in, but there is no mailbox behind it: typically an administrator " +
  "account without an Exchange Online licence, or an organisation whose mail is hosted somewhere " +
  "else. Reconnecting will not change this. If the address's mail is hosted on another server, " +
  "remove this inbox and connect the address with IMAP instead.";

/** Thrown by graphFetch when the account has no mailbox. Never "reconnect". */
export class OutlookNoMailboxError extends Error {
  constructor() {
    super(OUTLOOK_NO_MAILBOX_MESSAGE);
    this.name = "OutlookNoMailboxError";
  }
}

/** Graph error codes that mean "there is no (REST-reachable) mailbox". */
const NO_MAILBOX_CODES = new Set([
  "MailboxNotEnabledForRESTAPI",
  "MailboxNotSupportedForRESTAPI",
  "ErrorMailboxNotFound",
]);

/**
 * Whether `url` addresses the mailbox itself rather than an item in it. A 404
 * on /me/messages/{id} is a missing MESSAGE; a 404 on /me/messages is a
 * missing mailbox.
 */
export function isGraphMailboxRoot(url: string): boolean {
  const path = url.replace(/^https:\/\/graph\.microsoft\.com\/v1\.0/i, "").split("?")[0];
  return /^\/me\/(?:messages|mailFolders(?:\/inbox)?)\/?$/i.test(path);
}

/**
 * Pure verdict for one Graph response: is this "no mailbox", "unauthorized"
 * (a 401 that says nothing more), or neither.
 */
export function classifyGraphMailboxResponse(
  status: number,
  code: string | null,
  url: string,
): "no_mailbox" | "unauthorized" | "other" {
  if (code && NO_MAILBOX_CODES.has(code)) return "no_mailbox";
  if (status === 404 && isGraphMailboxRoot(url)) return "no_mailbox";
  if (status === 401) return "unauthorized";
  return "other";
}

interface GraphAuthRecovery {
  mailbox?: string;
  /** The token was minted by a refresh (or the code exchange) in this request. */
  fresh: boolean;
  /** Force one refresh; resolves to the new token. Throws outlook_auth_failed on invalid_grant. */
  refresh(): Promise<string>;
  /** Persist the no-mailbox state for the inbox. Must not throw. */
  noMailbox(): Promise<void>;
}

/** Keyed by access token: graphFetch sees only the token string. Bounded. */
const graphAuthRecovery = new Map<string, GraphAuthRecovery>();
/** Old token → the token a forced refresh replaced it with. Bounded. */
const replacedGraphTokens = new Map<string, string>();
/** One forced refresh per token, however many requests 401 at once. */
const inflightForcedRefresh = new Map<string, Promise<string>>();
const GRAPH_TOKEN_MAP_LIMIT = 500;

function rememberBounded<V>(map: Map<string, V>, key: string, value: V): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > GRAPH_TOKEN_MAP_LIMIT) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/** Attach 401 recovery to `token`. Exported for tests; production uses outlookAccessTokenForGraph. */
export function registerGraphAuthRecovery(token: string, recovery: GraphAuthRecovery): void {
  rememberBounded(graphAuthRecovery, token, recovery);
}

async function graphErrorCodeOf(resp: Response): Promise<string | null> {
  if (resp.ok) return null;
  return (await readGraphError(resp.clone())).code;
}

async function declareNoMailbox(recovery: GraphAuthRecovery, resp: Response): Promise<never> {
  await resp.body?.cancel().catch(() => {});
  await recovery.noMailbox();
  throw new OutlookNoMailboxError();
}

async function recoverGraphAuth(
  token: string,
  url: string,
  resp: Response,
  send: (token: string) => Promise<Response>,
): Promise<Response> {
  const recovery = graphAuthRecovery.get(token);
  if (!recovery || resp.ok) return resp;
  if (resp.status !== 401 && resp.status !== 404 && resp.status !== 403) return resp;

  const verdict = classifyGraphMailboxResponse(resp.status, await graphErrorCodeOf(resp), url);
  if (verdict === "no_mailbox") return await declareNoMailbox(recovery, resp);
  if (verdict !== "unauthorized") return resp;
  if (recovery.fresh) return await declareNoMailbox(recovery, resp);

  await resp.body?.cancel().catch(() => {});
  let pending = inflightForcedRefresh.get(token);
  if (!pending) {
    pending = recovery.refresh().finally(() => inflightForcedRefresh.delete(token));
    inflightForcedRefresh.set(token, pending);
  }
  const next = await pending; // outlook_auth_failed propagates: that one IS reconnect
  rememberBounded(replacedGraphTokens, token, next);

  const retried = await send(next);
  if (retried.ok) return retried;
  const again = classifyGraphMailboxResponse(retried.status, await graphErrorCodeOf(retried), url);
  if (again === "no_mailbox" || again === "unauthorized") {
    return await declareNoMailbox(graphAuthRecovery.get(next) ?? recovery, retried);
  }
  return retried;
}

// ─────────────────────────────────────────────────────────────────────────────
// Token refresh — rotation, persistence, single flight
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The Entra authority segment for the token endpoint: `OUTLOOK_TENANT_ID` when
 * it is a plain tenant GUID or a domain name, `common` otherwise. The same rule
 * the web app's connect flow applies, so a refresh is redeemed against the
 * authority that issued the token. Anything else (a path, a URL, stray
 * whitespace inside) is ignored rather than concatenated into the URL.
 */
export function outlookAuthority(tenantId: string | undefined | null): string {
  const t = (tenantId ?? "").trim();
  // The well-known aliases the web app (outlookTenant) and the cron refresher
  // also accept; without this, OUTLOOK_TENANT_ID=organizations signed users in
  // under /organizations but refreshed them under /common.
  if (/^(common|organizations|consumers)$/i.test(t)) return t.toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return t;
  if (/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(t)) return t;
  return "common";
}

/** The v2.0 token endpoint for {@link outlookAuthority}'s tenant. */
export function outlookTokenUrl(tenantId: string | undefined | null): string {
  return `https://login.microsoftonline.com/${outlookAuthority(tenantId)}/oauth2/v2.0/token`;
}
export const OUTLOOK_REFRESH_SCOPE = "https://graph.microsoft.com/Mail.ReadWrite " +
  "https://graph.microsoft.com/Mail.Send " +
  "offline_access";

/** The four inbox columns a refresh reads and writes. */
export interface OutlookTokenRow {
  email_address?: string;
  id: string;
  oauth_access_token: string | null;
  oauth_refresh_token: string | null;
  oauth_token_expires_at: string | null;
}

export interface OutlookTokenDeps {
  /** Stable across access-token rotations and different connections to this mailbox. */
  mailbox?: string;
  clientId: string | undefined;
  clientSecret: string | undefined;
  /** `OUTLOOK_TENANT_ID`; see {@link outlookAuthority}. */
  tenantId?: string | undefined;
  decrypt(stored: string): Promise<string>;
  encrypt(plain: string): Promise<string>;
  /**
   * Write the refreshed columns. AWAITED: Microsoft rotates the refresh token
   * on every refresh, and a rotation we fail to store leaves the row holding a
   * token that is one refresh older than the one Microsoft last issued.
   */
  persist(id: string, patch: Partial<OutlookTokenRow>): Promise<void>;
  /** Mark the inbox as needing a reconnect (invalid_grant / interaction_required). */
  markRevoked(id: string): Promise<void>;
  /**
   * Mark the inbox as having no Exchange Online mailbox (see
   * {@link OUTLOOK_NO_MAILBOX_MESSAGE}). Only {@link outlookAccessTokenForGraph}
   * uses it; failures are logged, never thrown.
   */
  markNoMailbox?(id: string): Promise<void>;
  /** Proactive window: refresh when the token expires sooner than this. */
  refreshThresholdMs: number;
  now?: () => number;
  log?: (event: string, detail: Record<string, unknown>) => void;
}

interface RefreshOutcome {
  accessToken: string;
  patch: Partial<OutlookTokenRow>;
}

/**
 * One refresh per inbox per isolate. Two tool calls that land in the same
 * isolate with an expired token would otherwise both redeem the SAME refresh
 * token; Microsoft answers both, rotates twice, and whichever write lands
 * second decides which rotated token the row keeps.
 */
const inflightRefresh = new Map<string, Promise<RefreshOutcome>>();

/** Test seam. */
export function resetOutlookTokenStateForTests(): void {
  inflightRefresh.clear();
  graphAuthRecovery.clear();
  replacedGraphTokens.clear();
  inflightForcedRefresh.clear();
}

/**
 * Returns a usable Outlook access token for `row`, refreshing when it is within
 * `refreshThresholdMs` of expiry.
 *
 * On refresh: the new access token, the ROTATED refresh token when Microsoft
 * sent one, and the new expiry are encrypted and persisted before this
 * returns, and the same values are written onto `row` itself so that the next
 * Graph call in this request sees a fresh token instead of refreshing again.
 *
 * @throws Error("outlook_auth_failed") on invalid_grant / interaction_required
 *   (after marking the inbox), or when the row has no tokens at all.
 */
export async function freshOutlookAccessToken(
  row: OutlookTokenRow,
  deps: OutlookTokenDeps,
): Promise<string> {
  return (await acquireOutlookAccessToken(row, deps)).token;
}

async function acquireOutlookAccessToken(
  row: OutlookTokenRow,
  deps: OutlookTokenDeps,
): Promise<{ token: string; refreshed: boolean }> {
  if (!row.oauth_access_token || !row.oauth_refresh_token) {
    throw new Error(`Outlook inbox ${row.id} is missing OAuth tokens — user must reconnect.`);
  }
  const now = (deps.now ?? Date.now)();
  const expiresAt = row.oauth_token_expires_at ? new Date(row.oauth_token_expires_at).getTime() : 0;
  if (expiresAt > now + deps.refreshThresholdMs) {
    return { token: await deps.decrypt(row.oauth_access_token), refreshed: false };
  }
  return { token: await sharedRefresh(row, deps), refreshed: true };
}

/** The single-flight refresh, used by both the proactive and the forced path. */
async function sharedRefresh(row: OutlookTokenRow, deps: OutlookTokenDeps): Promise<string> {
  let pending = inflightRefresh.get(row.id);
  if (!pending) {
    pending = refreshOnce(row, deps).finally(() => inflightRefresh.delete(row.id));
    inflightRefresh.set(row.id, pending);
  }
  const outcome = await pending;
  Object.assign(row, outcome.patch);
  return outcome.accessToken;
}

/**
 * {@link freshOutlookAccessToken}, plus 401 recovery for every Graph call made
 * with the returned token (see "401 recovery" above). This is what index.ts
 * hands to its Graph call sites.
 *
 * The token is registered as `fresh` when it was minted by a refresh just now,
 * so a 401 on it is read as "no mailbox" without refreshing a second time. A
 * forced refresh registers its own token as fresh, so the retry that follows
 * cannot trigger another one.
 */
export async function outlookAccessTokenForGraph(
  row: OutlookTokenRow,
  deps: OutlookTokenDeps,
): Promise<string> {
  const { token, refreshed } = await acquireOutlookAccessToken(row, deps);
  outlookCredential(token, row.email_address);
  registerOutlookRecovery(token, refreshed, row, deps);
  return token;
}

function registerOutlookRecovery(
  token: string,
  fresh: boolean,
  row: OutlookTokenRow,
  deps: OutlookTokenDeps,
): void {
  registerGraphAuthRecovery(token, {
    mailbox: deps.mailbox,
    fresh,
    refresh: async () => {
      if (!row.oauth_refresh_token) {
        throw new Error(`Outlook inbox ${row.id} is missing OAuth tokens — user must reconnect.`);
      }
      const next = await sharedRefresh(row, deps);
      registerOutlookRecovery(next, true, row, deps);
      deps.log?.("outlook_graph_401_forced_refresh", { inbox_id: row.id });
      return next;
    },
    noMailbox: async () => {
      deps.log?.("outlook_no_mailbox", { inbox_id: row.id });
      try {
        await deps.markNoMailbox?.(row.id);
      } catch (e) {
        deps.log?.("outlook_no_mailbox_mark_failed", {
          inbox_id: row.id,
          error: e instanceof Error ? e.message : String(e),
        });
      }
    },
  });
}

async function refreshOnce(row: OutlookTokenRow, deps: OutlookTokenDeps): Promise<RefreshOutcome> {
  if (!deps.clientId || !deps.clientSecret) {
    throw new Error(
      "OUTLOOK_CLIENT_ID or OUTLOOK_CLIENT_SECRET is not configured in Edge Function secrets.",
    );
  }
  const { token: refreshToken, delegation } = outlookCredential(
    await deps.decrypt(row.oauth_refresh_token as string), row.email_address,
  );
  const resp = await fetch(outlookTokenUrl(deps.tenantId), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: deps.clientId,
      client_secret: deps.clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
      scope: delegation ? SHARED_SCOPES.join(" ") : OUTLOOK_REFRESH_SCOPE,
    }).toString(),
  });

  if (!resp.ok) {
    let error: string | undefined;
    try {
      error = ((await resp.json()) as { error?: string }).error;
    } catch { /* non-JSON error body */ }
    if (error === "invalid_grant" || error === "interaction_required") {
      try {
        await deps.markRevoked(row.id);
      } catch (e) {
        deps.log?.("outlook_token_revoked_mark_failed", {
          inbox_id: row.id,
          error: e instanceof Error ? e.message : String(e),
        });
      }
      throw new Error("outlook_auth_failed");
    }
    throw new Error(`Outlook token refresh failed: ${error ?? resp.statusText}`);
  }

  const tokens = (await resp.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };
  const nowMs = (deps.now ?? Date.now)();
  const accessToken = bindMailbox(tokens.access_token, delegation);
  const patch: Partial<OutlookTokenRow> = {
    oauth_access_token: await deps.encrypt(accessToken),
    oauth_token_expires_at: new Date(nowMs + tokens.expires_in * 1_000).toISOString(),
  };
  if (tokens.refresh_token) {
    patch.oauth_refresh_token = await deps.encrypt(bindMailbox(tokens.refresh_token, delegation));
  }
  try {
    await deps.persist(row.id, patch);
  } catch (e) {
    // The token itself is good for this request; only the stored copy is
    // stale. Microsoft keeps the previous refresh token redeemable, so the
    // next refresh still works — log loudly and carry on.
    deps.log?.("outlook_token_persist_failed", {
      inbox_id: row.id,
      error: e instanceof Error ? e.message : String(e),
    });
  }
  return { accessToken, patch };
}

// ─────────────────────────────────────────────────────────────────────────────
// Query building: $search and $filter
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The `$search` parameter value for a KQL expression: the WHOLE expression in
 * one pair of double quotes, with any `"` or `\` inside it backslash-escaped.
 *
 *   from:alice subject:"q3 report"  →  "from:alice subject:\"q3 report\""
 *
 * URLSearchParams then percent-encodes the result. Quoting each clause and then
 * the whole again (the pre-2026-09-25 behaviour) produced `""from:a" AND …"`,
 * which Graph rejects as a syntax error.
 */
export function graphSearchParam(kql: string): string {
  return `"${kql.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Earliest instant that is still a valid Exchange date; a no-op lower bound. */
export const GRAPH_EPOCH_FILTER = "receivedDateTime ge 1900-01-01T00:00:00Z";

/**
 * A `$filter` that may be sent beside `$orderby=receivedDateTime desc`.
 *
 * Graph's rule for messages: every `$orderby` property must also appear in
 * `$filter`, in the same order, BEFORE any other property. Otherwise the
 * request fails with 400 InefficientFilter ("The restriction or sort order is
 * too complex for this operation"). So the receivedDateTime clauses move to the
 * front, and when there are none a no-op lower bound is prepended.
 *
 * Clauses are split on the top-level ` and ` only; every filter this server
 * builds is a flat conjunction (see toGraphSearch), so no parenthesis-aware
 * parsing is needed.
 */
export function graphFilterForDateOrder(filter: string | undefined | null): string {
  const clauses = (filter ?? "")
    .split(/\s+and\s+/i)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
  const dated = clauses.filter((c) => /^receivedDateTime\b/i.test(c));
  const rest = clauses.filter((c) => !/^receivedDateTime\b/i.test(c));
  const ordered = dated.length > 0 ? [...dated, ...rest] : [GRAPH_EPOCH_FILTER, ...rest];
  return ordered.join(" and ");
}

// ─────────────────────────────────────────────────────────────────────────────
// Folders: the whole tree, with paths
// ─────────────────────────────────────────────────────────────────────────────

export interface OutlookFolderNode {
  id: string;
  displayName: string;
  /** "Parent/Child" for nested folders; the display name for top-level ones. */
  path: string;
  parentFolderId: string | null;
  depth: number;
  totalItemCount: number | null;
  unreadItemCount: number | null;
}

export interface OutlookFolderTree {
  folders: OutlookFolderNode[];
  /** True when a cap stopped the walk before every folder was seen. */
  truncated: boolean;
}

/** Hard ceilings on one folder walk. Exchange mailboxes can hold thousands. */
export const OUTLOOK_FOLDER_WALK_LIMITS = {
  maxFolders: 1000,
  maxDepth: 10,
  maxRequests: 80,
  /** Graph allows 4 concurrent requests per mailbox; never exceed it. */
  concurrency: 4,
};

const FOLDER_SELECT = "id,displayName,parentFolderId,childFolderCount,totalItemCount,unreadItemCount";

interface RawGraphFolder {
  id: string;
  displayName: string;
  parentFolderId?: string;
  childFolderCount?: number;
  totalItemCount?: number;
  unreadItemCount?: number;
}

type FolderPage = { value: RawGraphFolder[]; "@odata.nextLink"?: string };

/** First pages of independent sibling branches. Keep the same logical
 * request budget and resume pagination on each branch independently. */
async function childFolderPages(token: string, urls: string[]): Promise<Map<number, FolderPage>> {
  const pages = new Map<number, FolderPage>();
  if (urls.length < 3) return pages;
  const response = await graphJson(token, "/$batch", "POST", {
    requests: urls.map((url, index) => ({
      method: "GET", id: String(index), url, headers: { Prefer: IMMUTABLE_ID_PREFER },
    })),
  });
  if (!response.ok) {
    // A tenant that rejects batching can still answer the original GETs.
    if ([400, 403, 404, 405, 501].includes(response.status)) {
      await response.body?.cancel().catch(() => {});
      return pages;
    }
    throw await graphErrorFromResponse(response, "Outlook mailFolders");
  }
  const data = await response.json() as {responses?: {
    id: string; status: number; body?: FolderPage; headers?: Record<string,string>;
  }[]};
  let delay = 0;
  let status = 429;
  for (const item of data.responses ?? []) {
    const index = Number(item.id);
    if (!Number.isInteger(index) || String(index) !== item.id || index < 0 || index >= urls.length) continue;
    if (item.status === 200 && Array.isArray(item.body?.value)) {
      pages.set(index, item.body);
    } else if (item.status === 429 || item.status === 503) {
      const raw = Object.entries(item.headers ?? {}).find(([k]) => k.toLowerCase() === "retry-after")?.[1];
      const ms = parseRetryAfterMs(raw == null ? null : String(raw)) ?? 1000;
      if (ms > delay) { delay = ms; status = item.status; }
    }
  }
  const ticket = currentByteTicket();
  if (ticket) ticket.graphFolderPages += pages.size;
  if (delay) {
    await publishGraphCooldown(graphAuthRecovery.get(token)?.mailbox, delay);
    if (delay > DEFAULT_GRAPH_RETRY.maxSingleWaitMs) {
      // Never present a throttled branch as an empty folder.
      throw await graphErrorFromResponse(new Response(null, {
        status, headers: { "retry-after": String(Math.ceil(delay / 1000)) },
      }), "Outlook mailFolders");
    }
    if (ticket) ticket.graphRetryMs += delay;
    await sleepImpl(delay);
  }
  return pages;
}

/**
 * Walk every mail folder, following `@odata.nextLink` on each page and
 * descending into `childFolders` wherever `childFolderCount > 0`.
 *
 * Until 2026-09-25 the listing was ONE page of `$top=100` top-level folders, so
 * a folder nested under Inbox — which is where most Outlook users file mail —
 * could not be listed, resolved, searched or moved into by name.
 */
export async function listOutlookFolderTree(
  accessToken: string,
  limits = OUTLOOK_FOLDER_WALK_LIMITS,
): Promise<OutlookFolderTree> {
  const folders: OutlookFolderNode[] = [];
  let requests = 0;
  let truncated = false;

  async function fetchAll(firstUrl: string, first?: FolderPage): Promise<RawGraphFolder[]> {
    const out: RawGraphFolder[] = first?.value.slice() ?? [];
    let url: string | undefined = first ? first["@odata.nextLink"] : firstUrl;
    while (url) {
      if (requests >= limits.maxRequests) {
        truncated = true;
        break;
      }
      requests++;
      const resp = await graphFetch(accessToken, url);
      if (!resp.ok) throw await graphErrorFromResponse(resp, "Outlook mailFolders");
      const data = (await resp.json()) as FolderPage;
      out.push(...(data.value ?? []));
      url = data["@odata.nextLink"];
    }
    return out;
  }

  const params = `?$top=100&$select=${FOLDER_SELECT}`;
  let level: { raw: RawGraphFolder; parentPath: string | null }[] =
    (await fetchAll(`/me/mailFolders${params}`)).map((raw) => ({ raw, parentPath: null }));

  for (let depth = 0; level.length > 0; depth++) {
    const expand: OutlookFolderNode[] = [];
    for (const { raw, parentPath } of level) {
      if (folders.length >= limits.maxFolders) {
        truncated = true;
        break;
      }
      const node: OutlookFolderNode = {
        id: raw.id,
        displayName: raw.displayName,
        path: parentPath === null ? raw.displayName : `${parentPath}/${raw.displayName}`,
        parentFolderId: raw.parentFolderId ?? null,
        depth,
        totalItemCount: raw.totalItemCount ?? null,
        unreadItemCount: raw.unreadItemCount ?? null,
      };
      folders.push(node);
      if ((raw.childFolderCount ?? 0) > 0) {
        if (depth + 1 >= limits.maxDepth) truncated = true;
        else expand.push(node);
      }
    }
    if (folders.length >= limits.maxFolders) break;

    const next: { raw: RawGraphFolder; parentPath: string | null }[] = [];
    for (let i = 0; i < expand.length;) {
      const remaining = limits.maxRequests - requests;
      if (remaining <= 0) { truncated = true; break; }
      const width = limits.concurrency >= 4 ? GRAPH_BATCH_MAX : limits.concurrency;
      const parents = expand.slice(i, i + Math.min(width, remaining));
      const urls = parents.map(parent =>
        `/me/mailFolders/${encodeURIComponent(parent.id)}/childFolders${params}`
      );
      const pages = await childFolderPages(accessToken, urls);
      requests += pages.size;
      // Missing legs, unsupported batches and next links use ordinary GETs
      // under the original concurrency bound. Preserve parent order.
      for (let j = 0; j < parents.length; j += limits.concurrency) {
        const group = parents.slice(j, j + limits.concurrency);
        const children = await Promise.all(group.map((_, k) => fetchAll(urls[j+k], pages.get(j+k))));
        group.forEach((parent, k) => {
          for (const raw of children[k]) next.push({ raw, parentPath: parent.path });
        });
      }
      i += parents.length;
    }
    level = next;
  }

  return { folders, truncated };
}

/**
 * Folder references for name resolution: every folder by its full path, plus
 * each nested folder by its bare display name WHEN that name is unique in the
 * mailbox and is not already some folder's path. "Receipts" filed under Inbox
 * then resolves by either spelling, and two "Receipts" under different parents
 * resolve only by path rather than by a coin flip.
 */
export function outlookFolderReferences(tree: OutlookFolderTree): { id: string; name: string }[] {
  const refs = tree.folders.map((f) => ({ id: f.id, name: f.path }));
  const taken = new Set(refs.map((r) => r.name.toLowerCase()));
  const leafCount = new Map<string, number>();
  for (const f of tree.folders) {
    const k = f.displayName.toLowerCase();
    leafCount.set(k, (leafCount.get(k) ?? 0) + 1);
  }
  for (const f of tree.folders) {
    if (f.depth === 0) continue;
    const k = f.displayName.toLowerCase();
    if (leafCount.get(k) === 1 && !taken.has(k)) {
      refs.push({ id: f.id, name: f.displayName });
      taken.add(k);
    }
  }
  return refs;
}

/**
 * What Outlook calls its archive folder in the mailbox languages we have seen
 * or can expect, compared case-insensitively. Order is preference: the English
 * name first, because Outlook on the web creates "Archive" in some locales
 * regardless of UI language. Found live on 2026-09-25: a Norwegian outlook.com
 * mailbox has "Arkiver", and the English-only lookup below created a second,
 * English "Archive" beside it.
 */
export const OUTLOOK_ARCHIVE_FOLDER_NAMES: readonly string[] = [
  "Archive", "Archives",
  "Arkiver", "Arkiv", // nb/nn, da, sv
  "Archiv", // de, cs
  "Archief", // nl
  "Archivio", // it
  "Archivo", "Archivar", // es
  "Arquivo", "Arquivar", // pt
  "Arkisto", // fi
  "Archiwum", // pl
  "Archívum", // hu
  "Arhivă", // ro
  "Arşiv", // tr
  "Архив", // ru, bg
  "Αρχειοθέτηση", "Αρχείο", // el
  "ארכיון", // he
  "أرشيف", // ar
  "存档", "归档", "封存", "封存檔案", // zh
  "アーカイブ", // ja
  "보관", "보관함", // ko
];

/**
 * The folder id for Outlook's `archive` role.
 *
 *   1. The well-known name `archive` (GET /me/mailFolders/archive). This is the
 *      folder Outlook's own Archive button files into, whatever it is called
 *      in the mailbox's language, so it is always tried first.
 *   2. A 404 there means the mailbox has never had the well-known folder
 *      registered (seen on consumer outlook.com mailboxes, where the folder
 *      Outlook shows as "Arkiver" can exist WITHOUT carrying the well-known
 *      role). Mail folder ids are not affected by `Prefer: IdType=
 *      "ImmutableId"` (containers ignore it, per the immutable-id doc), so the
 *      header is not why this fails. Then: an existing TOP-LEVEL folder whose
 *      name is a known localised archive name ({@link OUTLOOK_ARCHIVE_FOLDER_NAMES}).
 *   3. Otherwise {@link outlookNoArchiveFolderError}. NEVER a created folder:
 *      see the note at the end of the function.
 */
export async function resolveOutlookArchiveFolderId(accessToken: string): Promise<string> {
  const wk = await graphFetch(accessToken, "/me/mailFolders/archive?$select=id");
  if (wk.ok) return ((await wk.json()) as { id: string }).id;
  if (wk.status !== 404) throw await graphErrorFromResponse(wk, "Outlook archive folder");
  await wk.body?.cancel().catch(() => {});

  const findByName = async (): Promise<string | null> => {
    // Every top-level folder (a mailbox has tens, one or two pages), matched
    // here rather than with `displayName eq` per candidate: one request instead
    // of thirty, and no OData quoting of non-Latin names.
    const found = new Map<string, string>();
    let url: string | undefined = "/me/mailFolders?$top=100&$select=id,displayName";
    for (let page = 0; url && page < 10; page++) {
      const r = await graphFetch(accessToken, url);
      if (!r.ok) throw await graphErrorFromResponse(r, "Outlook archive folder lookup");
      const data = (await r.json()) as {
        value?: { id: string; displayName?: string }[];
        "@odata.nextLink"?: string;
      };
      for (const f of data.value ?? []) {
        const k = (f.displayName ?? "").trim().toLocaleLowerCase();
        if (k && !found.has(k)) found.set(k, f.id);
      }
      url = data["@odata.nextLink"];
    }
    for (const name of OUTLOOK_ARCHIVE_FOLDER_NAMES) {
      const id = found.get(name.toLocaleLowerCase());
      if (id) return id;
    }
    return null;
  };

  const existing = await findByName();
  if (existing) return existing;

  // Never create one. Found live on 2026-09-25: the "Archive" an earlier
  // version of this function created in a Norwegian outlook.com mailbox (beside
  // the user's own "Arkiver") was promoted by Exchange to the DISTINGUISHED
  // archive folder, so it now answers /me/mailFolders/archive, can no longer be
  // deleted, and every later archive files into it instead of into "Arkiver".
  // A create is a permanent change to the user's mailbox that a move request
  // never asked for; a clear refusal costs one retry with a named folder.
  throw outlookNoArchiveFolderError();
}

/**
 * The refusal for an archive request on a mailbox with no archive folder. The
 * message says "does not exist", which FOLDER_MISSING_RE in index.ts and
 * provider-error.ts both classify as folder_missing (permanent, not retried).
 */
export function outlookNoArchiveFolderError(): OutlookGraphError {
  return new OutlookGraphError(
    "Outlook archive folder error 404 (ErrorFolderNotFound): this mailbox has no archive folder. " +
      'The well-known "archive" folder does not exist and no top-level folder has a known archive ' +
      'name (Archive, Arkiver, Archiv, …). Nothing was moved and no folder was created: move the ' +
      "message to a named folder from folder_list instead, or create an archive folder in Outlook first.",
    404,
    "ErrorFolderNotFound",
  );
}

/**
 * The email_list total for an Outlook folder.
 *
 * The last page decides outright: nothing after it, so the total is what came
 * before it plus what it holds. Otherwise the folder counters: unread for an
 * unread list, read (total − unread) for a read list, total otherwise. They
 * are clamped so they can never claim fewer messages than the page just
 * showed. No counters and not the last page: null (unknown), never a guess.
 */
export function outlookListTotal(input: {
  counts: { total: number; unread: number } | null;
  unread: boolean | undefined;
  offset: number;
  returned: number;
  hasMore: boolean;
}): number | null {
  const seen = input.offset + input.returned;
  if (!input.hasMore && (input.returned > 0 || input.offset === 0)) return seen;
  if (!input.counts) return null;
  const counted = input.unread === true
    ? input.counts.unread
    : input.unread === false
    ? input.counts.total - input.counts.unread
    : input.counts.total;
  return Math.max(counted, input.hasMore ? seen + 1 : seen);
}

// ─────────────────────────────────────────────────────────────────────────────
// Nested folder create
// ─────────────────────────────────────────────────────────────────────────────

/**
 * "Parent/Child" → ["Parent", "Child"]. Segments are trimmed and empty ones
 * (a leading, trailing or doubled slash) dropped, the way folder_list names
 * nested Outlook folders by path. A name with no slash is one segment.
 */
export function splitOutlookFolderPath(path: string): string[] {
  return path.split("/").map((s) => s.trim()).filter((s) => s.length > 0);
}

/** An OData string literal: single quotes doubled. */
function odataString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/**
 * The id of the folder named `name` directly under `parentId` (null: top
 * level), or null when there is none. Graph string comparison on displayName
 * is case-insensitive, like Outlook's own folder names.
 */
export async function graphFindChildFolder(
  accessToken: string,
  parentId: string | null,
  name: string,
): Promise<string | null> {
  const base = parentId === null
    ? "/me/mailFolders"
    : `/me/mailFolders/${encodeURIComponent(parentId)}/childFolders`;
  const q = new URLSearchParams({ $filter: `displayName eq ${odataString(name)}`, $select: "id,displayName" });
  const r = await graphFetch(accessToken, `${base}?${q}`);
  if (!r.ok) throw await graphErrorFromResponse(r, "Outlook folder lookup");
  const data = (await r.json()) as { value?: { id: string }[] };
  return data.value?.[0]?.id ?? null;
}

/**
 * Resolve every segment of `segments` but the last to a folder id, creating
 * the missing ones, and return the id the LAST segment must be created under
 * (null: top level).
 *
 * Creating missing parents matches IMAP, where RFC 3501 CREATE of "a/b" makes
 * the superior "a" too, which is how every IMAP server this connector talks to
 * behaves. `wellKnown` lets the FIRST segment be a role ("inbox") when no
 * top-level folder literally has that name: the well-known name is a valid
 * path segment in `/me/mailFolders/{id}/childFolders`.
 */
export async function graphEnsureParentFolders(
  accessToken: string,
  segments: readonly string[],
  wellKnown: (segment: string) => string | null = () => null,
): Promise<string | null> {
  let parent: string | null = null;
  for (let i = 0; i < segments.length - 1; i++) {
    const name = segments[i];
    let id = await graphFindChildFolder(accessToken, parent, name);
    if (!id && i === 0) id = wellKnown(name);
    if (!id) {
      const url: string = parent === null
        ? "/me/mailFolders"
        : `/me/mailFolders/${encodeURIComponent(parent)}/childFolders`;
      const created = await graphJson(accessToken, url, "POST", { displayName: name });
      if (created.ok) {
        id = ((await created.json()) as { id: string }).id;
      } else if (created.status === 409) {
        // Created by someone else between our lookup and our create.
        await created.body?.cancel().catch(() => {});
        id = await graphFindChildFolder(accessToken, parent, name);
        if (!id) throw await graphErrorFromResponse(created, "Outlook parent folder create");
      } else {
        throw await graphErrorFromResponse(created, `Outlook parent folder '${name}' create`);
      }
    }
    parent = id;
  }
  return parent;
}

// ─────────────────────────────────────────────────────────────────────────────
// Composing: drafts, attachments (incl. upload sessions), send
// ─────────────────────────────────────────────────────────────────────────────

export interface GraphAttachmentInput {
  filename: string;
  mime_type: string;
  /** Standard base64 (whitespace tolerated). Ignored when `bytes` is given. */
  data?: string;
  /**
   * The raw octets, for a caller that already holds them (the forward relay's
   * 25 MB original): saves a base64 round trip of the whole file in memory.
   */
  bytes?: Uint8Array;
  isInline?: boolean;
  contentId?: string;
}

/** Standard base64 of `bytes`, 3-aligned chunks so padding only lands at the end. */
export function bytesToBase64Chunked(bytes: Uint8Array): string {
  const CHUNK = 8190; // multiple of 3
  let out = "";
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += btoa(String.fromCharCode(...bytes.subarray(i, i + CHUNK)));
  }
  return out;
}

function attachmentBase64(att: GraphAttachmentInput): string {
  if (att.bytes) return bytesToBase64Chunked(att.bytes);
  return (att.data ?? "").replace(/\s/g, "");
}

function attachmentBytes(att: GraphAttachmentInput): Uint8Array {
  return att.bytes ?? decodeBase64(att.data ?? "");
}

function attachmentSize(att: GraphAttachmentInput): number {
  return att.bytes ? att.bytes.length : base64DecodedLength(att.data ?? "");
}

/**
 * sendMail's JSON body and the attachments POST are both capped at 4 MB per
 * request. Base64 inflates by a third, so the whole-message inline path is
 * safe up to ~3 MB of encoded payload; past that the message goes through a
 * draft and each large file through an upload session.
 */
export const GRAPH_INLINE_PAYLOAD_MAX_BYTES = 3 * 1024 * 1024;

/**
 * The largest MIME message Graph's MIME sendMail can take: the body is the
 * message base64-encoded, the request is capped at 4 MB, and base64 inflates by
 * a third. Above this, a forward goes through createForward instead.
 */
export const GRAPH_MIME_SEND_MAX_BYTES = Math.floor((GRAPH_INLINE_PAYLOAD_MAX_BYTES * 3) / 4);

/** A single attachment POST is fine below this many DECODED bytes. */
export const GRAPH_SMALL_ATTACHMENT_MAX_BYTES = 3_000_000;

/** Upload-session chunk: a 320 KiB multiple, as Graph requires. 12 × 320 KiB = 3.75 MiB. */
export const GRAPH_UPLOAD_CHUNK_BYTES = 12 * 320 * 1024;

/** Decoded size of a base64 string, without decoding it. */
export function base64DecodedLength(b64: string): number {
  const clean = b64.replace(/\s/g, "");
  const pad = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - pad);
}

/** True when a message with these attachments must not be sent as one JSON request. */
export function needsDraftUpload(attachments: readonly GraphAttachmentInput[]): boolean {
  let total = 0;
  for (const a of attachments) {
    total += a.bytes ? Math.ceil(a.bytes.length / 3) * 4 : (a.data ?? "").replace(/\s/g, "").length;
  }
  return total > GRAPH_INLINE_PAYLOAD_MAX_BYTES;
}

function decodeBase64(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The Graph fileAttachment object for an inline (JSON) attachment. */
export function graphFileAttachment(att: GraphAttachmentInput): Record<string, unknown> {
  return {
    "@odata.type": "#microsoft.graph.fileAttachment",
    name: att.filename,
    contentType: att.mime_type,
    contentBytes: attachmentBase64(att),
    ...(att.isInline ? { isInline: true } : {}),
    ...(att.contentId ? { contentId: att.contentId } : {}),
  };
}

// Exchange chooses Send As or Send on Behalf. Never supply sender.
export function graphDraftFrom(accessToken: string) {
  const address = outlookCredential(accessToken).delegation?.target;
  return address ? { from: { emailAddress: { address } } } : {};
}

/**
 * Create a draft (`POST /me/messages`) and return its immutable id. The
 * message goes to Drafts; `attachments` must NOT be in `message` when any of
 * them is large — add those with {@link graphAddAttachments}.
 */
export async function graphCreateDraft(
  accessToken: string,
  message: Record<string, unknown>,
): Promise<{ id: string; conversationId: string | null; createdDateTime: string | null }> {
  const resp = await graphJson(accessToken, "/me/messages", "POST", { ...message, ...graphDraftFrom(accessToken) });
  if (!resp.ok) throw await graphErrorFromResponse(resp, "Outlook create draft");
  const data = (await resp.json()) as { id: string; conversationId?: string; createdDateTime?: string };
  return { id: data.id, conversationId: data.conversationId ?? null, createdDateTime: data.createdDateTime ?? null };
}

/** Upload one file through an upload session. Exported for the chunking test. */
export async function graphUploadLargeAttachment(
  accessToken: string,
  messageId: string,
  att: GraphAttachmentInput,
  chunkBytes = GRAPH_UPLOAD_CHUNK_BYTES,
): Promise<void> {
  if (chunkBytes % (320 * 1024) !== 0) {
    throw new Error("upload chunk size must be a multiple of 320 KiB");
  }
  const bytes = attachmentBytes(att);
  const session = await graphJson(
    accessToken,
    `/me/messages/${encodeURIComponent(messageId)}/attachments/createUploadSession`,
    "POST",
    {
      AttachmentItem: {
        attachmentType: "file",
        name: att.filename,
        size: bytes.length,
        contentType: att.mime_type,
        ...(att.isInline ? { isInline: true } : {}),
        ...(att.contentId ? { contentId: att.contentId } : {}),
      },
    },
  );
  if (!session.ok) throw await graphErrorFromResponse(session, "Outlook attachment upload session");
  const { uploadUrl } = (await session.json()) as { uploadUrl?: string };
  if (!uploadUrl) throw new Error("Outlook attachment upload session returned no uploadUrl");

  for (let start = 0; start < bytes.length; start += chunkBytes) {
    const end = Math.min(start + chunkBytes, bytes.length);
    // Send the view itself. Its backing buffer can contain other chunks or
    // unrelated data when the supplied attachment already has a byte offset.
    const chunk = bytes.subarray(start, end);
    // The uploadUrl is pre-authenticated. Sending the bearer token to it is
    // documented as a cause of 401s, so this PUT goes out WITHOUT graphFetch.
    const put = await fetchWithGraphRetry(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(chunk.length),
        "Content-Range": `bytes ${start}-${end - 1}/${bytes.length}`,
      },
      // Fetch only accepts non-shared views.
      body: chunk.buffer instanceof ArrayBuffer ? chunk as Uint8Array<ArrayBuffer> : chunk.slice(),
    }, DEFAULT_GRAPH_RETRY, graphAuthRecovery.get(accessToken)?.mailbox);
    if (!put.ok) {
      // Abandon the session so the half-written attachment does not linger.
      await fetch(uploadUrl, { method: "DELETE" }).then((r) => r.body?.cancel()).catch(() => {});
      throw await graphErrorFromResponse(put, "Outlook attachment upload");
    }
    await put.body?.cancel().catch(() => {});
  }
}

/**
 * Attach files to an existing draft: a plain POST for each small one, an
 * upload session for each large one. Sequential on purpose — each upload is
 * already several requests, and Graph meters concurrency per mailbox.
 */
export async function graphAddAttachments(
  accessToken: string,
  messageId: string,
  attachments: readonly GraphAttachmentInput[],
): Promise<void> {
  for (const att of attachments) {
    if (attachmentSize(att) <= GRAPH_SMALL_ATTACHMENT_MAX_BYTES) {
      const resp = await graphJson(
        accessToken,
        `/me/messages/${encodeURIComponent(messageId)}/attachments`,
        "POST",
        graphFileAttachment(att),
      );
      if (!resp.ok) throw await graphErrorFromResponse(resp, "Outlook add attachment");
      await resp.body?.cancel().catch(() => {});
    } else {
      await graphUploadLargeAttachment(accessToken, messageId, att);
    }
  }
}

/**
 * The compose half of a NEW message (email_send's Outlook leg): create the
 * draft and give it its attachments. Small attachments ride inside the create
 * JSON; once the encoded total passes ~3 MB (a Graph request is capped at
 * 4 MB) the draft is created bare and each file is added on its own, through
 * an upload session when large. On any failure after the draft exists it is
 * deleted again, so "not sent, safe to retry" stays true.
 *
 * Nothing is sent here; the caller sends with {@link graphSendDraft}. Lives
 * here rather than in index.ts so the live large-upload check can drive the
 * exact code the tool runs.
 */
export async function graphCreateDraftWithAttachments(
  accessToken: string,
  message: Record<string, unknown>,
  attachments: readonly GraphAttachmentInput[],
): Promise<{ id: string; conversationId: string | null; createdDateTime: string | null; separateUpload: boolean }> {
  const separateUpload = needsDraftUpload(attachments);
  const body: Record<string, unknown> = { ...message };
  delete body.attachments;
  if (attachments.length > 0 && !separateUpload) {
    body.attachments = attachments.map(graphFileAttachment);
  }
  const draft = await graphCreateDraft(accessToken, body);
  if (separateUpload) {
    try {
      await graphAddAttachments(accessToken, draft.id, attachments);
    } catch (e) {
      await graphDeleteDraftQuietly(accessToken, draft.id);
      throw e;
    }
  }
  return { ...draft, separateUpload };
}

/** `PATCH /me/messages/{id}`. */
export async function graphPatchMessage(
  accessToken: string,
  messageId: string,
  patch: Record<string, unknown>,
  context = "Outlook update message",
): Promise<void> {
  const resp = await graphJson(accessToken, `/me/messages/${encodeURIComponent(messageId)}`, "PATCH", patch);
  if (!resp.ok) throw await graphErrorFromResponse(resp, context);
  await resp.body?.cancel().catch(() => {});
}

/** The to, cc and bcc addresses on a Graph message (a draft about to be sent). */
export async function graphDraftRecipients(accessToken: string, draftId: string): Promise<string[]> {
  const target = outlookCredential(accessToken).delegation?.target;
  const resp = await graphFetch(
    accessToken,
    `/me/messages/${encodeURIComponent(draftId)}?$select=toRecipients,ccRecipients,bccRecipients${target ? ",from" : ""}`,
  );
  if (!resp.ok) throw await graphErrorFromResponse(resp, "Outlook read draft recipients");
  type Recipient = { emailAddress?: { address?: string } };
  const body = (await resp.json()) as { from?: Recipient } & Partial<Record<"toRecipients" | "ccRecipients" | "bccRecipients", Recipient[]>>;
  // Do not change an externally edited draft after the reviewer approved it.
  if (target && body.from?.emailAddress?.address?.toLowerCase() !== target) {
    throw new Error("Outlook draft From does not match the selected mailbox. Nothing was sent.");
  }
  return (["toRecipients", "ccRecipients", "bccRecipients"] as const)
    .flatMap((key) => body[key] ?? [])
    .map((r) => r.emailAddress?.address ?? "")
    .filter(Boolean);
}

/**
 * `POST /me/messages/{id}/send`. Returns the raw response so the caller keeps
 * its own status mapping: this is the transmission step, and what a failure
 * here means for delivery is the caller's to say.
 */
export async function graphSendDraft(accessToken: string, draftId: string): Promise<Response> {
  // Every Outlook send (new mail, reply, forward, a saved draft) ends here, so
  // this is where a test deploy's recipient allowlist is checked. Graph built
  // the recipients of a reply or forward itself, so they are read back first.
  const allowlist = outboundAllowlist();
  if (allowlist || outlookCredential(accessToken).delegation) {
    const recipients = await graphDraftRecipients(accessToken, draftId);
    if (allowlist) assertOutboundRecipientsAllowed(recipients, allowlist);
  }
  return graphFetch(accessToken, `/me/messages/${encodeURIComponent(draftId)}/send`, {
    method: "POST",
    headers: { "Content-Length": "0" },
  });
}

/**
 * `POST /me/messages/{id}/copy`. Graph answers 201 with the NEW message, whose
 * id (immutable, under our Prefer header) is returned so the caller can act on
 * the copy. Null only if Graph ever answers without a body.
 */
export async function graphCopyMessage(
  accessToken: string,
  messageId: string,
  destinationId: string,
): Promise<string | null> {
  const resp = await graphJson(
    accessToken,
    `/me/messages/${encodeURIComponent(messageId)}/copy`,
    "POST",
    { destinationId },
  );
  if (!resp.ok) {
    if (resp.status === 404) {
      await resp.body?.cancel().catch(() => {});
      throw new Error("message_not_found");
    }
    throw await graphErrorFromResponse(resp, "Outlook copy");
  }
  try {
    const data = (await resp.json()) as { id?: string };
    return typeof data.id === "string" && data.id ? data.id : null;
  } catch {
    return null;
  }
}

/** Best-effort cleanup of a draft we created and could not finish. Never throws. */
export async function graphDeleteDraftQuietly(accessToken: string, draftId: string): Promise<void> {
  try {
    const r = await graphFetch(accessToken, `/me/messages/${encodeURIComponent(draftId)}`, {
      method: "DELETE",
    });
    await r.body?.cancel().catch(() => {});
  } catch {
    /* the draft stays in Drafts; nothing was sent either way */
  }
}

/**
 * A Graph recipient's display name, or "" when it is only the address again.
 * Graph fills `name` with the address for a recipient saved without one, and
 * passing that on made every chip read "a@example.com <a@example.com>".
 */
export function graphRecipientName(
  emailAddress: { name?: string | null; address?: string | null } | null | undefined,
): string {
  const name = emailAddress?.name ?? "";
  const address = emailAddress?.address ?? "";
  return name.trim().toLowerCase() === address.trim().toLowerCase() ? "" : name;
}

/**
 * `createReply` / `createReplyAll` / `createForward` on `messageId`: a draft
 * that Graph threads natively (its own In-Reply-To / References, conversation
 * id, and the quoted original in the body).
 */
export async function graphCreateResponseDraft(
  accessToken: string,
  messageId: string,
  kind: "createReply" | "createReplyAll" | "createForward",
  /**
   * `x-` headers for the draft. Graph takes them only when the draft is created,
   * and if it refuses them here the draft is created without: a forward must not
   * fail for a marker.
   */
  customHeaders?: readonly { name: string; value: string }[],
): Promise<{
  id: string;
  conversationId: string | null;
  subject: string | null;
  body: { contentType: string; content: string };
  createdDateTime: string | null;
  toRecipients: { name: string; email: string }[];
}> {
  const path = `/me/messages/${encodeURIComponent(messageId)}/${kind}`;
  let resp = await graphJson(
    accessToken,
    path,
    "POST",
    customHeaders?.length ? { message: { internetMessageHeaders: customHeaders } } : {},
  );
  if (!resp.ok && resp.status === 400 && customHeaders?.length) {
    await resp.body?.cancel().catch(() => {});
    console.warn("[outlook-graph] custom_headers_refused", { kind });
    resp = await graphJson(accessToken, path, "POST", {});
  }
  if (!resp.ok) {
    if (resp.status === 404) {
      await resp.body?.cancel().catch(() => {});
      throw new Error("message_not_found");
    }
    throw await graphErrorFromResponse(resp, `Outlook ${kind}`);
  }
  const data = (await resp.json()) as {
    id: string;
    conversationId?: string;
    subject?: string;
    body?: { contentType?: string; content?: string };
    createdDateTime?: string;
    toRecipients?: { emailAddress?: { name?: string; address?: string } }[];
  };
  return {
    toRecipients: (data.toRecipients ?? []).map((r) => ({
      name: graphRecipientName(r.emailAddress),
      email: r.emailAddress?.address ?? "",
    })),
    id: data.id,
    conversationId: data.conversationId ?? null,
    subject: data.subject ?? null,
    body: { contentType: data.body?.contentType ?? "html", content: data.body?.content ?? "" },
    createdDateTime: data.createdDateTime ?? null,
  };
}

/**
 * The compose half of a reply or forward: create Graph's threaded response
 * draft, PATCH it (addressing plus the caller's content merged ABOVE Graph's
 * quote), and attach files. Everything here happens in the sender's Drafts
 * folder; nothing is sent. On any failure the draft is deleted again and the
 * error rethrown, so the caller's "not sent, safe to retry" stays true.
 *
 * The caller sends with {@link graphSendDraft}. The split exists because
 * send-stages.ts must be able to say which side of transmission a failure was.
 */
export async function graphPrepareResponseDraft(
  accessToken: string,
  opts: {
    messageId: string;
    kind: "createReply" | "createReplyAll" | "createForward";
    /**
     * Written as-is onto the draft: toRecipients, ccRecipients, … A patch
     * without `subject` keeps the subject Graph generated, which is in the
     * mailbox's own language ("VS: …" in a Norwegian mailbox).
     */
    patch: Record<string, unknown>;
    html?: string | null;
    text?: string | null;
    /** `html` has the quoted original already: it replaces Graph's body, quote and all. */
    ownQuote?: boolean;
    attachments?: readonly GraphAttachmentInput[];
    /** Forward with include_attachments: false — drop the original's files. */
    removeFileAttachments?: boolean;
    /**
     * Report the non-inline attachments the draft keeps (a forward's result
     * counts them). Best effort when nothing is removed: a failed listing
     * gives `fileAttachments: null`, never a failed forward.
     */
    listFileAttachments?: boolean;
    /** See {@link graphCreateResponseDraft}. */
    customHeaders?: readonly { name: string; value: string }[];
  },
): Promise<{
  id: string;
  conversationId: string | null;
  subject: string | null;
  toRecipients: { name: string; email: string }[];
  createdDateTime: string | null;
  /** Only with `listFileAttachments`: see there. */
  fileAttachments?: { name: string; size: number }[] | null;
}> {
  const draft = await graphCreateResponseDraft(accessToken, opts.messageId, opts.kind, opts.customHeaders);
  let fileAttachments: { name: string; size: number }[] | null | undefined;
  try {
    await graphPatchMessage(accessToken, draft.id, {
      ...opts.patch,
      ...graphDraftFrom(accessToken),
      body: opts.ownQuote && opts.html
        ? { contentType: "HTML", content: opts.html }
        : mergeResponseBody(draft.body, { html: opts.html, text: opts.text }),
    }, `Outlook ${opts.kind} draft`);
    if (opts.ownQuote && opts.html && !/\bcid:/i.test(opts.html)) {
      // Graph's quote brought the original's pictures. Nothing shows them now.
      for (const att of await graphListAttachmentMeta(accessToken, draft.id)) {
        if (!att.isInline) continue;
        const del = await graphFetch(
          accessToken,
          `/me/messages/${encodeURIComponent(draft.id)}/attachments/${encodeURIComponent(att.id)}`,
          { method: "DELETE" },
        );
        if (!del.ok) throw await graphErrorFromResponse(del, "Outlook attachment removal");
        await del.body?.cancel().catch(() => {});
      }
    }
    if (opts.removeFileAttachments) {
      if (opts.listFileAttachments) fileAttachments = [];
      for (const att of await graphListAttachmentMeta(accessToken, draft.id)) {
        if (att.isInline) continue;
        const del = await graphFetch(
          accessToken,
          `/me/messages/${encodeURIComponent(draft.id)}/attachments/${encodeURIComponent(att.id)}`,
          { method: "DELETE" },
        );
        if (!del.ok) throw await graphErrorFromResponse(del, "Outlook attachment removal");
        await del.body?.cancel().catch(() => {});
      }
    } else if (opts.listFileAttachments) {
      try {
        fileAttachments = (await graphListAttachmentMeta(accessToken, draft.id))
          .filter((a) => !a.isInline)
          .map((a) => ({ name: a.name, size: a.size }));
      } catch {
        fileAttachments = null;
      }
    }
    if (opts.attachments && opts.attachments.length > 0) {
      await graphAddAttachments(accessToken, draft.id, opts.attachments);
    }
  } catch (e) {
    await graphDeleteDraftQuietly(accessToken, draft.id);
    throw e;
  }
  return {
    id: draft.id,
    conversationId: draft.conversationId,
    subject: draft.subject,
    toRecipients: draft.toRecipients,
    createdDateTime: draft.createdDateTime,
    ...(fileAttachments !== undefined ? { fileAttachments } : {}),
  };
}

/**
 * Whether a Graph message is a reply or forward, from its `conversationIndex`.
 *
 * Graph exposes no In-Reply-To header on a draft (internetMessageHeaders is
 * empty until it is sent), so a draft made by createReply looked unthreaded to
 * every reader here, although Exchange threads it natively and adds the RFC
 * headers on send (persona test, 2026-10-26). The PidTagConversationIndex
 * layout is a 22-byte header for the first message of a conversation plus one
 * 5-byte block per response, so anything longer than 22 bytes answers a
 * message. Unknown or unreadable is false: never claim a thread on a guess.
 */
export function graphConversationIndexIsResponse(value: unknown): boolean {
  if (typeof value !== "string" || value.length === 0) return false;
  let bytes: number;
  try {
    bytes = atob(value).length;
  } catch {
    return false;
  }
  return bytes > 22 && (bytes - 22) % 5 === 0;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Plain text as an HTML fragment that keeps its line breaks. They are `<br>`:
 * Exchange turns a raw line break into a space when it stores the message, in
 * the HTML and in the text version it makes from it (staging, 2026-12-24). The
 * style is for runs of spaces only.
 */
export function textToHtmlFragment(text: string): string {
  return `<div style="white-space:pre-wrap">${escapeHtml(text).replace(/\r\n?|\n/g, "<br>")}</div>`;
}

/**
 * Graph's plain-text quote (the "From: … Sent: …" block and the original text
 * under it) as HTML: escaped, every line break kept as `<br>`, inside a
 * left-ruled div the way Outlook sets off a quoted original.
 */
export function textQuoteToHtml(text: string): string {
  const lines = escapeHtml(text).replace(/\r\n?/g, "\n").replace(/\n/g, "<br>");
  return `<div style="border-left:2px solid #ccc;padding-left:8px;margin-left:4px">${lines}</div>`;
}

/**
 * Put the caller's new content ABOVE the quoted original that createReply /
 * createForward generated, instead of replacing it.
 *
 * Graph returns the draft body as HTML with the quote inside `<body>`. The new
 * content is inserted right after the opening `<body…>` tag (or prepended when
 * the draft is a bare fragment). A text-typed draft body — which Graph builds
 * when the ORIGINAL was plain text — gets plain text prepended when the caller
 * gave only text, and becomes HTML (quote escaped, see textQuoteToHtml) when
 * the caller gave html_body.
 */
export function mergeResponseBody(
  draftBody: { contentType: string; content: string },
  add: { html?: string | null; text?: string | null },
): { contentType: "HTML" | "Text"; content: string } {
  const isHtml = draftBody.contentType.toLowerCase() === "html";
  const hasHtml = !!(add.html && add.html.trim());
  if (!isHtml && !hasHtml) {
    const text = add.text ?? "";
    return { contentType: "Text", content: text ? `${text}\r\n\r\n${draftBody.content}` : draftBody.content };
  }
  if (!isHtml) {
    // The caller wrote HTML and the draft Graph built is TEXT (the original
    // was plain text, so createReply / createForward quoted it as text). The
    // caller's HTML wins: the quote is converted, never the new content.
    // Until 2026-09-25 this branch stripped the caller's tags and sent the
    // reply as text/plain, silently.
    return {
      contentType: "HTML",
      content: `${add.html}<br>${textQuoteToHtml(draftBody.content)}`,
    };
  }
  const fragment = add.html && add.html.trim()
    ? add.html
    : add.text
    ? textToHtmlFragment(add.text)
    : "";
  if (!fragment) return { contentType: "HTML", content: draftBody.content };
  const bodyOpen = draftBody.content.match(/<body\b[^>]*>/i);
  if (bodyOpen && bodyOpen.index !== undefined) {
    const at = bodyOpen.index + bodyOpen[0].length;
    return {
      contentType: "HTML",
      content: `${draftBody.content.slice(0, at)}${fragment}${draftBody.content.slice(at)}`,
    };
  }
  return { contentType: "HTML", content: `${fragment}${draftBody.content}` };
}

// ─────────────────────────────────────────────────────────────────────────────
// Reading attachments without downloading them
// ─────────────────────────────────────────────────────────────────────────────

export interface GraphAttachmentMeta {
  id: string;
  name: string;
  contentType: string;
  size: number;
  isInline: boolean;
  /** file | item | reference, from `@odata.type`. */
  kind: "file" | "item" | "reference";
}

/**
 * List a message's attachments as METADATA only. Without `$select`, Graph
 * returns every fileAttachment's `contentBytes` inline, so listing a message
 * with a 20 MB attachment used to download all 20 MB just to print its name.
 */
export async function graphListAttachmentMeta(
  accessToken: string,
  messageId: string,
): Promise<GraphAttachmentMeta[]> {
  const out: GraphAttachmentMeta[] = [];
  let url: string | undefined = `/me/messages/${encodeURIComponent(messageId)}/attachments` +
    `?$select=id,name,contentType,size,isInline`;
  while (url) {
    const resp = await graphFetch(accessToken, url);
    if (!resp.ok) {
      if (resp.status === 404) {
        await resp.body?.cancel().catch(() => {});
        throw new Error("message_not_found");
      }
      throw await graphErrorFromResponse(resp, "Outlook attachments");
    }
    const data = (await resp.json()) as {
      value?: {
        id: string;
        name?: string;
        contentType?: string;
        size?: number;
        isInline?: boolean;
        "@odata.type"?: string;
      }[];
      "@odata.nextLink"?: string;
    };
    for (const a of data.value ?? []) {
      const t = (a["@odata.type"] ?? "").toLowerCase();
      const kind = t.includes("itemattachment") ? "item" : t.includes("referenceattachment") ? "reference" : "file";
      out.push({
        id: a.id,
        name: a.name ?? "attachment",
        contentType: a.contentType ?? (kind === "item" ? "message/rfc822" : "application/octet-stream"),
        size: a.size ?? 0,
        isInline: a.isInline === true,
        kind,
      });
    }
    url = data["@odata.nextLink"];
  }
  return out;
}

/**
 * Up to this many bytes in all (Graph's `size`), a draft's attachment list is
 * read a second time with `contentBytes` so each file reports its real size.
 */
export const GRAPH_DRAFT_EXACT_SIZE_MAX_BYTES = 1024 * 1024;

/**
 * A draft's attachments as the editor card and draft_read list them.
 *
 * Graph's `size` is the attachment ITEM, property overhead included: a 19-byte
 * notes.txt reads as 183 bytes, while draft_create reported the 19 it wrote.
 * So a small list is read again without `$select`, which returns each
 * fileAttachment's `contentBytes`, and the size is the decoded length of that.
 * Past the ceiling, or for an item/reference attachment (no bytes), Graph's
 * size stands: the overhead is noise there. Any failed read throws.
 */
export async function graphDraftAttachmentList(
  accessToken: string,
  draftId: string,
): Promise<{ filename: string; size_bytes: number | null; mime_type: string | null }[]> {
  type Row = { name?: string; size?: number; contentType?: string; contentBytes?: string };
  const read = async (query: string): Promise<Row[]> => {
    const resp = await graphFetch(
      accessToken,
      `/me/messages/${encodeURIComponent(draftId)}/attachments${query}`,
      { headers: {} },
    );
    if (!resp.ok) {
      await resp.body?.cancel().catch(() => {});
      throw new Error(`Outlook attachment list error: ${resp.status}`);
    }
    return ((await resp.json()) as { value?: Row[] }).value ?? [];
  };
  let rows = await read("?$select=name,size,contentType");
  const total = rows.reduce((sum, a) => sum + (typeof a.size === "number" ? a.size : 0), 0);
  // The second read only sharpens sizes; if it fails, Graph's sizes from the
  // first read are still a usable list, so the card does not fail over it.
  if (rows.length > 0 && total <= GRAPH_DRAFT_EXACT_SIZE_MAX_BYTES) {
    rows = await read("").catch(() => rows);
  }
  return rows.map((a) => ({
    filename: typeof a.name === "string" ? a.name : "attachment",
    size_bytes: typeof a.contentBytes === "string"
      ? base64DecodedLength(a.contentBytes)
      : typeof a.size === "number" ? a.size : null,
    mime_type: typeof a.contentType === "string" ? a.contentType : null,
  }));
}

/**
 * One attachment's bytes via `/$value`: the raw file for a fileAttachment, the
 * MIME of the attached item for an itemAttachment. A referenceAttachment is a
 * link to a cloud file and has no bytes to give; callers skip it.
 */
export async function graphDownloadAttachment(
  accessToken: string,
  messageId: string,
  attachmentId: string,
): Promise<Uint8Array> {
  const resp = await graphFetch(
    accessToken,
    `/me/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/$value`,
  );
  if (!resp.ok) throw await graphErrorFromResponse(resp, "Outlook attachment download");
  return new Uint8Array(await resp.arrayBuffer());
}
