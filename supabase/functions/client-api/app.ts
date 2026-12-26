// ---------------------------------------------------------------------------
// client-api: the request handler.
//
//   GET  /session         one round trip to boot the app
//   POST /mail            { op, inbox_id, args } -> the executor's result JSON
//   POST /mail/batch      { calls: [...] } (<= 12) -> { results: [...] }
//   GET  /allowance       the assistant allowance
//   POST /assistant/run   text/event-stream (handled by ./assistant/mod.ts)
//   *    /push/...        web push: subscribe, preferences, test, and the cron
//                         dispatcher (see ./push/routes.ts for the list and
//                         for which of them take no user token)
//   OPTIONS *             CORS preflight
//
// Order of work on every request, cheapest refusal first:
//   CORS -> route -> bearer token (verified locally) -> workspace membership
//   and the web_client_enabled gate (cached) -> rate limit (in memory) ->
//   the hidden workspace key (cached) -> the handler.
// A warm request therefore reaches its handler with ZERO database queries.
//
// LOGGING. One structured line per request: ids, the route, the op name,
// status, error code, timings, counts. Never a subject, an address, a body, a
// folder name, a search query or an error message from a provider. The line is
// built from a fixed set of fields below; nothing request-supplied is spread
// into it.
// ---------------------------------------------------------------------------

import type { AssistantAllowance, HandleAssistantRun, Inbox } from "./assistant-deps.ts";
import { buildAssistantDeps } from "./assistant-wiring.ts";
import { type AuthedUser, bearerToken, canWrite, type JwtVerifier, type Membership, type WorkspaceGate } from "./auth.ts";
import { corsHeaders, preflightResponse } from "./cors.ts";
import { ApiError, forbidden, invalidRequest, toApiError, unauthenticated } from "./errors.ts";
import type { ImapPool, PoolableClient } from "./imap-pool.ts";
import { parseBatch, runMailBatch } from "./mail/batch.ts";
import { type HealthRow, InboxHealth, type InboxState } from "./mail/health.ts";
import { OPS } from "./mail/ops.ts";
import { ThreadMemory } from "./mail/thread.ts";
import { DRAFT_OPS, draftOp } from "./mobile-drafts.ts";
import { InboxRowCache, type MailEnv, type MailRequest, type OpTimings, resultJson, runExecutor, runMailOp } from "./mail/run.ts";
import { settleAfterResponse } from "../mcp-server/request-pipeline.ts";
import { type DispatchSummary, gmailPushStub } from "./push/dispatch.ts";
import {
  handlePushUserRoute,
  handleResubscribe,
  isDispatchAuthorized,
  PUSH_ROUTES,
  type PushMethod,
  type PushRoutesDeps,
} from "./push/routes.ts";
import type { LimitClass, RateLimiter } from "./rate-limit.ts";
import type { ApiKeyRow, McpSeam } from "./seam.ts";
import { planSlug, type Store, toAssistantAllowance } from "./store.ts";
import { type InboxScope, keyInboxIds, keySendInboxIds, scopeAccess, scopeAllows, scopeAllowsSend } from "./visibility.ts";

export interface AppDeps {
  review?: ReturnType<typeof import("./inbox-review.ts").createInboxReview>;
  mcp: McpSeam;
  store: Store;
  verifier: JwtVerifier;
  gate: WorkspaceGate;
  limiter: RateLimiter;
  pool: ImapPool<PoolableClient>;
  /** Tests only: stands in for the IMAP socket dial (see MailEnv.imapDial). */
  imapDial?: MailEnv["imapDial"];
  inboxes?: InboxRowCache;
  /** Tests only: the inbox health map (see mail/health.ts). */
  health?: InboxHealth;
  /** Tests only: the `thread` op's memory (see mail/thread.ts). */
  threads?: ThreadMemory;
  /** Loads ./assistant/mod.ts. Kept lazy so mail routes never pay for it. */
  assistant?: () => Promise<HandleAssistantRun>;
  /** Web push (push/). Absent: the /push routes answer 404. */
  push?: PushRoutesDeps & { dispatch: () => Promise<DispatchSummary> };
  env?: (name: string) => string | undefined;
  log?: (event: string, fields: Record<string, unknown>) => void;
  now?: () => number;
  /** Is this request from our own server (the service key)? Absent: /mobile-drafts answers 404. */
  isServer?: (bearer: string) => Promise<boolean>;
}

const MAX_BODY_BYTES = 12 * 1024 * 1024;
const KEY_TTL_MS = 10 * 60_000;
const INBOX_LIST_TTL_MS = 60_000;
/** Same as the membership cache (auth.ts): visibility changes land within it. */
const SCOPE_TTL_MS = 60_000;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const VIEWER_SCOPES = ["read:email", "search:email"];

interface Timing {
  auth: number;
  db: number;
  provider: number;
}

// Which isolate answered, and how many requests it has answered. Random per
// isolate, carries nothing about the caller. It is what makes "was this warm?"
// and "did the IMAP pool get a chance?" answerable from the outside.
const ISOLATE_ID = crypto.randomUUID().slice(0, 8);
const ISOLATE_STARTED = performance.now();
let isolateSeq = 0;

function serverTiming(t: Timing, total: number, seq: number, fields: Record<string, unknown>): string {
  const f = (n: number) => (Math.round(n * 10) / 10).toString();
  // On a mail route: how many IMAP connections this request dialled and how
  // many it took from the pool, and the time spent dialling (part of provider).
  const imap = typeof fields["imap_dials"] === "number"
    ? `, connect;dur=${f(Number(fields["connect_ms"] ?? 0))}, imap;desc="${fields["imap_dials"]}:${fields["imap_reuses"] ?? 0}"` +
      (typeof fields["imap_calls"] === "string" ? `, calls;desc="${fields["imap_calls"]}"` : "")
    : "";
  return `auth;dur=${f(t.auth)}, db;dur=${f(t.db)}, provider;dur=${f(t.provider)}, total;dur=${f(total)}` +
    `${imap}, isolate;desc="${ISOLATE_ID}:${seq}"`;
}

function routeOf(pathname: string): string {
  const at = pathname.lastIndexOf("/client-api");
  const rest = at === -1 ? pathname : pathname.slice(at + "/client-api".length);
  const trimmed = rest.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

const ROUTES: Record<string, "GET" | "POST"> = {
  "/session": "GET",
  "/mail": "POST",
  "/mail/batch": "POST",
  "/allowance": "GET",
  "/assistant/run": "POST",
  "/inbox-review": "GET",
  "/inbox-review/settings": "POST",
};

/**
 * In-isolate hand-off between the socket (ws.ts) and this handler, so a frame
 * is not serialised and parsed twice on its way through:
 *
 *   PARSED_BODIES  the frame's `body`, already parsed by the socket (and
 *                  already inside the same size limit as an HTTP body). The
 *                  handler uses it instead of stringifying it into a Request
 *                  and parsing it back.
 *   JSON_TEXTS     the JSON text of a response this handler built, so the
 *                  socket splices it into the reply frame without reading it
 *                  back out of the Response stream (UTF-8 encode + decode).
 *
 * Both are keyed by the object itself in a WeakMap: nothing an HTTP caller
 * sends can populate either.
 */
const PARSED_BODIES = new WeakMap<Request, unknown>();
const JSON_TEXTS = new WeakMap<Response, string>();

/** Socket only: a request whose JSON body is `body`, with no body stream. */
export function requestWithParsedBody(url: string, headers: Record<string, string>, body: unknown): Request {
  const req = new Request(url, { method: "POST", headers });
  PARSED_BODIES.set(req, body);
  return req;
}

/** Socket only: the JSON text of a response this handler produced, or null. */
export function jsonTextOf(response: Response): string | null {
  return JSON_TEXTS.get(response) ?? null;
}

async function readJson(req: Request): Promise<unknown> {
  if (PARSED_BODIES.has(req)) return PARSED_BODIES.get(req);
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    throw new ApiError(413, "invalid_request", "Request body is too large.");
  }
  let text: string;
  try {
    text = await req.text();
  } catch {
    throw invalidRequest("Could not read the request body.");
  }
  if (text.length > MAX_BODY_BYTES) throw new ApiError(413, "invalid_request", "Request body is too large.");
  try {
    return JSON.parse(text);
  } catch {
    throw invalidRequest("Request body must be JSON.");
  }
}

/** RFC 6266 / 5987: an ASCII fallback plus the UTF-8 name. Never trusts the stored filename. */
export function contentDisposition(filename: string): string {
  const clean = filename.replace(/[\u0000-\u001f\u007f"\\/]/g, "_").slice(0, 200) || "attachment";
  const ascii = clean.replace(/[^\x20-\x7e]/g, "_");
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}

/** Types a browser would render or run are served as an opaque download instead. */
function safeDownloadType(contentType: string): string {
  const base = contentType.split(";")[0].trim().toLowerCase();
  if (!/^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/.test(base)) return "application/octet-stream";
  if (base === "text/html" || base === "application/xhtml+xml" || base === "image/svg+xml" || base.endsWith("script")) {
    return "application/octet-stream";
  }
  return base;
}

export function createApp(deps: AppDeps): (req: Request) => Promise<Response> {
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? ((event, fields) => console.log(`[client-api] ${event}`, fields));
  const readEnv = deps.env ?? ((name) => Deno.env.get(name));
  const inboxRows = deps.inboxes ?? new InboxRowCache();
  const health = deps.health ?? new InboxHealth(now);
  const threads = deps.threads ?? new ThreadMemory();
  const keys = new Map<string, { row: ApiKeyRow; at: number }>();
  // Keyed by workspace AND user: two members of one workspace can see
  // different inboxes (visibility.ts), so a list is never shared between them.
  const inboxLists = new Map<string, { inboxes: Inbox[]; at: number }>();
  const listKey = (workspaceId: string, userId: string) => `${workspaceId}:${userId}`;
  const scopes = new Map<string, { scope: InboxScope; at: number }>();

  const workspaceKey = async (workspaceId: string, timing: Timing): Promise<ApiKeyRow> => {
    const hit = keys.get(workspaceId);
    if (hit && now() - hit.at < KEY_TTL_MS) return hit.row;
    const started = performance.now();
    try {
      const row = await deps.store.ensureWebClientKey(workspaceId);
      if (row.workspace_id !== workspaceId) throw new Error("web_client_key_workspace_mismatch");
      if (keys.size > 5000) keys.clear();
      keys.set(workspaceId, { row, at: now() });
      return row;
    } finally {
      timing.db += performance.now() - started;
    }
  };

  /** Fill the key cache from a membership load that carried it (store.ts). Inbox rows: `seedInboxRows`. */
  const seeded = new WeakSet<Membership[]>();
  const seedFromMemberships = (rows: Membership[]): void => {
    // Once per load, not per request: the gate hands back the same array until
    // it reloads, and re-seeding from it would keep restarting the caches'
    // own clocks with rows that are getting older. (A speculative load has
    // already landed in the gate's cache by the time its request asks, so
    // "was it cached" cannot be the test.)
    if (seeded.has(rows)) return;
    seeded.add(rows);
    for (const m of rows) {
      const key = m.web_client_key;
      if (key && key.workspace_id === m.workspace_id) {
        if (keys.size > 5000) keys.clear();
        keys.set(m.workspace_id, { row: key, at: now() });
      }
    }
  };

  /**
   * Fill the inbox-row and health caches from the membership's rows, once per
   * load, and only with rows this member may see. (store.ts already cut them
   * down; this is the second check, because both caches are shared by every
   * user of the isolate and are read by inbox id.)
   */
  const seededRows = new WeakSet<Membership>();
  const seedInboxRows = (m: Membership, scope: InboxScope): void => {
    if (seededRows.has(m)) return;
    seededRows.add(m);
    for (const inbox of m.inbox_rows ?? []) {
      if (inbox.workspace_id !== m.workspace_id || !scopeAllows(scope, inbox.id)) continue;
      // Every row, whatever its status: a row in 'error' is exactly what
      // `/session` has to report and what a mail call must not dial.
      health.observe(inbox as unknown as HealthRow);
      if (inbox.status === "active") inboxRows.remember(inbox);
    }
  };

  /**
   * The inboxes this member may see in this workspace. From the membership
   * load when it carried the ACL, else one RPC, cached per (workspace, user).
   * A failed read refuses the request: never "everything".
   */
  const inboxScope = async (membership: Membership, userId: string, timing: Timing): Promise<InboxScope> => {
    if (membership.inbox_scope) return membership.inbox_scope;
    const key = listKey(membership.workspace_id, userId);
    const hit = scopes.get(key);
    if (hit && now() - hit.at < SCOPE_TTL_MS) return hit.scope;
    const started = performance.now();
    try {
      const scope = await deps.store.inboxScope(membership.workspace_id, userId);
      if (scopes.size > 5000) scopes.clear();
      scopes.set(key, { scope, at: now() });
      return scope;
    } catch {
      throw new ApiError(503, "internal_error", "Could not check which inboxes you can use. Try again.", {
        retryable: true,
      });
    } finally {
      timing.db += performance.now() - started;
    }
  };

  /**
   * The key row an executor sees for this caller. `human` adds the send-gate
   * marker. It acts as the signed-in person: `created_by` is them (the stored
   * row's is null, it belongs to nobody), and `inbox_ids` is what they may see,
   * so every executor's own allow-list check (resolveInbox, inbox_list, the
   * selectors, the workspace-wide lists) applies the visibility rule.
   */
  const callerKey = (row: ApiKeyRow, membership: Membership, scope: InboxScope, userId: string, human: boolean): ApiKeyRow => ({
    ...row,
    created_by: userId,
    scopes: canWrite(membership.role) ? row.scopes : row.scopes.filter((s) => VIEWER_SCOPES.includes(s)),
    inbox_ids: keyInboxIds(scope),
    // "Can read" mailboxes (MCPE-3): the executors refuse every send-level
    // operation outside this list (mcp-server/mailbox-access.ts).
    send_inbox_ids: keySendInboxIds(scope),
    ...(human ? { firstPartyHuman: true as const } : {}),
    // Owners and admins decide held sends on company mailboxes, so their own
    // Send press is that decision; everyone else's send is held like an
    // agent's (mcp-server sendWillBeHeld).
    ...(human && (membership.role === "owner" || membership.role === "admin") ? { firstPartyApprover: true as const } : {}),
  });

  const mailEnvFor = (
    row: ApiKeyRow,
    membership: Membership,
    scope: InboxScope,
    userId: string,
    requestId: string,
    arrival: number,
  ): MailEnv => ({
    mcp: deps.mcp,
    pool: deps.pool,
    arrival,
    imapDial: deps.imapDial,
    inboxes: inboxRows,
    threads,
    apiKey: callerKey(row, membership, scope, userId, true),
    canSee: (inboxId) => scopeAllows(scope, inboxId),
    canWrite: canWrite(membership.role),
    canSend: (inboxId) => scopeAllowsSend(scope, inboxId),
    health,
    // Both writes happen after the response (EdgeRuntime.waitUntil when the
    // runtime has it), and neither can fail the request that noticed.
    onLoginRefused: (inboxId) => {
      log("imap_login_refused", { request_id: requestId, workspace_id: membership.workspace_id, inbox_id: inboxId });
      void settleAfterResponse(
        [["login_refused_mark", () => deps.store.markLoginRefused(inboxId, membership.workspace_id, now())]],
        (name, error) =>
          log("background_failed", { request_id: requestId, task: name, error_name: error instanceof Error ? error.name : "error" }),
      );
    },
    onLoginAccepted: (inboxId) => {
      void settleAfterResponse(
        [["login_refused_clear", () => deps.store.clearLoginRefused(inboxId, membership.workspace_id)]],
        (name, error) =>
          log("background_failed", { request_id: requestId, task: name, error_name: error instanceof Error ? error.name : "error" }),
      );
    },
    onBackgroundError: (name, error) =>
      log("background_failed", {
        request_id: requestId,
        task: name,
        error_name: error instanceof Error ? error.name : "error",
      }),
    // A disconnected inbox must not stay in this workspace's cached inbox
    // list for the rest of its TTL. Other isolates still hold theirs for up to
    // INBOX_LIST_TTL_MS; there is no cross-isolate signal.
    onInboxGone: () => {
      const prefix = `${membership.workspace_id}:`;
      for (const key of [...inboxLists.keys()]) if (key.startsWith(prefix)) inboxLists.delete(key);
    },
    now,
  });

  const listInboxes = async (env: MailEnv, workspaceId: string, userId: string, timings: OpTimings): Promise<Inbox[]> => {
    const key = listKey(workspaceId, userId);
    const hit = inboxLists.get(key);
    if (hit && now() - hit.at < INBOX_LIST_TTL_MS) return hit.inboxes;
    const outcome = await runExecutor(env, { tool: "inbox_list", args: {} }, { inboxId: null, flow: {}, timings });
    const body = resultJson(outcome.result) as { inboxes?: Inbox[] };
    // `inbox_list` also lists parked inboxes (status "parked", outside the
    // plan's inbox cap, see mcp-server/parked-inbox.ts) so an assistant can
    // explain them. The web client cannot use one, so it never sees one.
    // The key's inbox_ids already narrowed the listing to what this person
    // may see; `canSee` is the same rule applied once more to what came back.
    const inboxes = Array.isArray(body.inboxes)
      ? body.inboxes.filter((inbox) =>
        (inbox as { status?: unknown }).status !== "parked" &&
        typeof inbox.inbox_id === "string" && (env.canSee?.(inbox.inbox_id) ?? false)
      )
      : [];
    if (outcome.logStatus === "success") {
      if (inboxLists.size > 2000) inboxLists.clear();
      inboxLists.set(key, { inboxes, at: now() });
    }
    return inboxes;
  };

  /**
   * THE `/session` INBOX LIST, FOR THE CLIENT ENGINEER.
   *
   * Every entry is the `inbox_list` row it always was, plus two fields:
   *
   *   status         "ok" | "reconnect_required" | "error"
   *   status_reason  null when status is "ok", otherwise one of
   *                  "password_refused"  the mail server refused the stored
   *                                      password / app password
   *                  "access_revoked"    Gmail / Outlook grant expired or revoked
   *                  "sender_identity"   mail WORKS; only the Gmail send-as list
   *                                      needs a reconnect (same fact as
   *                                      sender_identity_status)
   *                  "no_mailbox"        Outlook account without a mailbox;
   *                                      status "error": reconnecting cannot help
   *                  "unavailable"       status "error": unknown row state
   *
   * The client can trust it without making a mail call: it is derived from
   * the inbox row (`inboxes.status`, the refused-login marker in `last_error`),
   * the tool layer's `sender_identity_status`, and what this isolate has seen
   * refused. No mailbox connection is opened to compute it.
   *
   * With `reconnect_required` for "password_refused" or "access_revoked", and
   * with "error", every mail op for that inbox answers 409 `reconnect_required`
   * without contacting the mail host, so there is nothing to gain by polling
   * it: show the reconnect notice from this field and skip the inbox in list,
   * status and search fan-outs until a later `/session` says "ok". The field
   * is at most about a minute behind a reconnect done in the dashboard.
   *
   * NEW ROWS. An inbox whose row is in `error` (revoked Gmail / Outlook
   * grant, or a password the dashboard's "Check connection" rejected) used to
   * be ABSENT from this list, because `inbox_list` only returns active rows.
   * It is now present, after the active ones, with status set as above,
   * `sender_identity_status: "unavailable"` and its primary address as the
   * only sender identity.
   */
  /**
   * `access`: "send" or "read" (MCPE-3). With "read" the person can read,
   * search and save drafts, and every send-level op on the inbox answers 403
   * with `tool_code: "mailbox_read_only"`: hide Send, Reply, Forward, Schedule
   * and the move/delete/flag actions instead of offering them.
   */
  type SessionInbox = Inbox & InboxState & { access: "read" | "send" };
  const sessionInboxList = (listed: Inbox[], membership: Membership, scope: InboxScope): SessionInbox[] => {
    const workspaceId = membership.workspace_id;
    const out: SessionInbox[] = listed.map((inbox) => ({
      ...inbox,
      ...health.state(inbox.inbox_id, workspaceId, inbox.sender_identity_status),
      access: scopeAccess(scope, inbox.inbox_id) ?? "read",
    }));
    const seen = new Set(listed.map((inbox) => inbox.inbox_id));
    for (const raw of membership.inbox_rows ?? []) {
      const row = raw as unknown as HealthRow;
      if (row.workspace_id !== workspaceId || row.status !== "error" || seen.has(row.id)) continue;
      if (!scopeAllows(scope, row.id)) continue;
      const address = row.email_address ?? "";
      const name = row.display_name || address;
      out.push({
        inbox_id: row.id,
        email_address: address,
        display_name: name,
        provider: row.provider as Inbox["provider"],
        service: row.service ?? null,
        sender_identities: [{ email_address: address, display_name: name, is_default: true }],
        sender_identity_status: "unavailable",
        ...health.state(row.id, workspaceId),
        access: scopeAccess(scope, row.id) ?? "read",
      });
    }
    return out;
  };

  const emptyAllowance = (plan: string): AssistantAllowance => {
    const start = new Date(now());
    const monthStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    // The allowance could not be read: report nothing left rather than
    // inventing headroom. The assistant refuses; mail is unaffected.
    return {
      plan: planSlug(plan),
      used: 0,
      cap: 0,
      remaining: 0,
      period_start: monthStart.toISOString(),
      resets_at: monthEnd.toISOString(),
    };
  };

  const readAllowance = async (membership: Membership, timing: Timing, requestId: string): Promise<AssistantAllowance> => {
    const started = performance.now();
    try {
      const row = await deps.store.allowance(membership.workspace_id);
      return row ? toAssistantAllowance(row) : emptyAllowance(membership.plan);
    } catch (error) {
      log("allowance_failed", {
        request_id: requestId,
        workspace_id: membership.workspace_id,
        error_name: error instanceof Error ? error.name : "error",
      });
      return emptyAllowance(membership.plan);
    } finally {
      timing.db += performance.now() - started;
    }
  };

  return async function handle(req: Request): Promise<Response> {
    const startedAt = performance.now();
    // Taken before the first await: on a socket this is the order the frames
    // arrived in, which is the order one inbox's IMAP queue serves them in.
    const arrival = deps.pool.arrival();
    const origin = req.headers.get("origin");
    const given = req.headers.get("x-request-id");
    const requestId = given && REQUEST_ID_RE.test(given) ? given : crypto.randomUUID();
    const timing: Timing = { auth: 0, db: 0, provider: 0 };
    const url = new URL(req.url);
    const route = routeOf(url.pathname);

    const fields: Record<string, unknown> = { request_id: requestId, method: req.method, route };

    // Set by ws.ts on the requests it builds. A fixed word, never the header's value.
    if (req.headers.get("x-client-transport") === "ws") fields["transport"] = "ws";
    fields["isolate"] = ISOLATE_ID;
    fields["isolate_seq"] = ++isolateSeq;
    fields["isolate_age_s"] = Math.round((performance.now() - ISOLATE_STARTED) / 1000);

    const finish = (response: Response, extra: Record<string, string> = {}, jsonText?: string): Response => {
      const total = performance.now() - startedAt;
      const headers = new Headers(response.headers);
      for (const [key, value] of Object.entries(corsHeaders(origin))) headers.set(key, value);
      for (const [key, value] of Object.entries(extra)) headers.set(key, value);
      headers.set("X-Request-Id", requestId);
      headers.set("Server-Timing", serverTiming(timing, total, fields["isolate_seq"] as number, fields));
      headers.set("Cache-Control", "no-store");
      headers.set("X-Content-Type-Options", "nosniff");
      log("request", {
        ...fields,
        status: response.status,
        auth_ms: Math.round(timing.auth),
        db_ms: Math.round(timing.db),
        provider_ms: Math.round(timing.provider),
        total_ms: Math.round(total),
      });
      const out = new Response(response.body, { status: response.status, headers });
      if (jsonText !== undefined) JSON_TEXTS.set(out, jsonText);
      return out;
    };

    const json = (body: unknown, status = 200, extra: Record<string, string> = {}): Response => {
      const text = JSON.stringify(body);
      return finish(new Response(text, { status, headers: { "Content-Type": "application/json" } }), extra, text);
    };

    const fail = (error: unknown): Response => {
      const api = toApiError(error);
      if (!(error instanceof ApiError)) {
        fields["error_name"] = error instanceof Error ? error.name : "error";
      }
      fields["error_code"] = api.body.code;
      if (api.body.tool_code) fields["tool_code"] = api.body.tool_code;
      return json(
        { error: api.body, ...(api.extra ?? {}) },
        api.status,
        api.body.retry_after !== undefined ? { "Retry-After": String(api.body.retry_after) } : {},
      );
    };

    try {
      if (req.method === "OPTIONS") return finish(preflightResponse(origin));

      // The push routes (push/routes.ts). Three of them take no user token and
      // are answered here, before the bearer check: the cron dispatcher (its
      // own secret header), the service worker's subscription rotation (the
      // old subscription's auth secret) and the unbuilt Gmail push stub.
      if (route.startsWith("/inbox-review")) {
        if (!deps.review) throw new ApiError(404, "not_found", "No such route.");
        if (route === "/inbox-review/dispatch") {
          if (req.method !== "POST") throw invalidRequest("Use POST.");
          if (!await isDispatchAuthorized(req, readEnv)) throw unauthenticated("Invalid or missing dispatch secret.");
          return json(await deps.review.dispatch());
        }
      }
      // The phone app's Drafts tab (mobile-drafts.ts). Only our own mobile API
      // may call it, for a person it has verified, and it answers for drafts
      // alone: the web client's own routes stay behind `web_client_enabled`.
      if (route === "/mobile-drafts" && deps.isServer) {
        if (req.method !== "POST") throw new ApiError(405, "invalid_request", "Use POST for this route.");
        if (!await deps.isServer(bearerToken(req))) throw unauthenticated("Invalid or missing service key.");
        const call = draftOp(await readJson(req));
        Object.assign(fields, { op: `drafts_${call.op}`, user_id: call.userId, workspace_id: call.workspaceId });
        const { run, limit } = DRAFT_OPS[call.op];
        const taken = deps.limiter.take(call.userId, limit);
        if (!taken.ok) {
          throw new ApiError(429, "rate_limited", "Too many requests. Slow down and try again.", {
            retryable: true,
            retryAfter: taken.retryAfter,
          });
        }
        // Read now, never from the gate's cache: access that ended a moment ago has ended.
        const loading = performance.now();
        const own = (await deps.store.memberships(call.userId)).find((m) => m.workspace_id === call.workspaceId);
        if (!own) throw forbidden("Not a member of this workspace.");
        const scope = own.inbox_scope ?? await deps.store.inboxScope(own.workspace_id, call.userId);
        timing.db += performance.now() - loading;
        const env = mailEnvFor(await workspaceKey(own.workspace_id, timing), own, scope, call.userId, requestId, arrival);
        const timings: OpTimings = { providerMs: 0, connectMs: 0, imapDials: 0, imapReuses: 0 };
        const answer = await run({ env, role: own.role, timings, now }, call.args);
        if ("status" in answer) fields["outcome"] = answer.status;
        if ("failed" in answer) fields["mailboxes_failed"] = answer.failed.length;
        // A file goes out as it is. As JSON it would be a third larger and be held in memory three times.
        if ("bytes" in answer) {
          return finish(new Response(answer.bytes as Uint8Array<ArrayBuffer>, {
            headers: { "Content-Type": "application/octet-stream", "Content-Length": String(answer.bytes.length) },
          }));
        }
        return json(answer);
      }
      const pushRoute = deps.push && Object.hasOwn(PUSH_ROUTES, route) ? PUSH_ROUTES[route] : undefined;
      if (pushRoute && deps.push) {
        if (!pushRoute.methods.includes(req.method as PushMethod)) {
          throw new ApiError(405, "invalid_request", `Use ${pushRoute.methods.join(" or ")} for this route.`);
        }
        if (route === "/push/dispatch") {
          // A valid user token is NOT a way in: only the secret header is read.
          if (!await isDispatchAuthorized(req, readEnv)) throw unauthenticated("Invalid or missing dispatch secret.");
          const summary = await deps.push.dispatch();
          Object.assign(fields, { push: "dispatch", ...summary });
          return json(summary);
        }
        if (route === "/push/resubscribe") {
          const decision = deps.limiter.take("push:resubscribe", "write");
          if (!decision.ok) {
            throw new ApiError(429, "rate_limited", "Too many requests. Slow down and try again.", {
              retryable: true,
              retryAfter: decision.retryAfter,
            });
          }
          fields["push"] = "resubscribe";
          return json(await handleResubscribe(deps.push, await readJson(req)));
        }
        if (pushRoute.auth === "none") {
          const stub = gmailPushStub();
          throw new ApiError(stub.status, "not_found", "Gmail push delivery is not set up.", { toolCode: stub.code });
        }
      }

      const method = ROUTES[route];
      if (!method && !pushRoute) throw new ApiError(404, "not_found", "No such route.");
      if (method && req.method !== method) throw new ApiError(405, "invalid_request", `Use ${method} for this route.`);

      // ── who ────────────────────────────────────────────────────────────────
      const authStarted = performance.now();
      let user: AuthedUser;
      try {
        const token = bearerToken(req);
        // Cold isolate only: the signing keys are about to be fetched, so the
        // membership query runs beside that fetch instead of after it.
        const speculative = deps.verifier.speculativeSubject(token);
        if (speculative) deps.gate.prefetch(speculative);
        const claims = await deps.verifier.verify(token);
        user = { id: claims.sub.toLowerCase(), email: typeof claims.email === "string" ? claims.email : "" };
      } finally {
        timing.auth += performance.now() - authStarted;
        fields["verify_ms"] = Math.round(performance.now() - authStarted);
      }
      fields["user_id"] = user.id;

      // ── where, and whether ────────────────────────────────────────────────
      const gateStarted = performance.now();
      let memberships: Membership[];
      let membership: Membership;
      try {
        const resolved = await deps.gate.resolve(user.id, req.headers.get("x-workspace-id"));
        memberships = resolved.memberships;
        membership = resolved.workspace;
        if (!resolved.cached) timing.db += performance.now() - gateStarted;
        else timing.auth += performance.now() - gateStarted;
        seedFromMemberships(memberships);
        fields["gate_ms"] = Math.round(performance.now() - gateStarted);
        fields["gate_cached"] = resolved.cached;
      } catch (error) {
        timing.db += performance.now() - gateStarted;
        throw error;
      }
      fields["workspace_id"] = membership.workspace_id;

      // ── how often ─────────────────────────────────────────────────────────
      let body: unknown = undefined;
      let limitClass: LimitClass = "read";
      let cost = 1;
      if (route === "/mail" || route === "/mail/batch") {
        body = await readJson(req);
        if (route === "/mail") {
          const op = (body as MailRequest | null)?.op;
          if (typeof op === "string" && Object.hasOwn(OPS, op)) {
            fields["op"] = op;
            limitClass = OPS[op].kind;
          }
        } else {
          const calls = parseBatch(body);
          cost = calls.length;
          fields["calls"] = calls.length;
          for (const call of calls) {
            const kind = typeof call.op === "string" && Object.hasOwn(OPS, call.op) ? OPS[call.op].kind : "read";
            if (kind === "send") limitClass = "send";
            else if (kind === "write" && limitClass === "read") limitClass = "write";
          }
        }
      } else if (route === "/assistant/run") {
        limitClass = "assistant";
      } else if (pushRoute) {
        if (req.method !== "GET") body = await readJson(req);
        // A test push leaves this server for a third party: the strictest bucket.
        limitClass = route === "/push/test" ? "send" : req.method === "GET" ? "read" : "write";
      }
      const decision = deps.limiter.take(user.id, limitClass, cost);
      if (!decision.ok) {
        throw new ApiError(429, "rate_limited", "Too many requests. Slow down and try again.", {
          retryable: true,
          retryAfter: decision.retryAfter,
        });
      }

      if (deps.review && (route === "/inbox-review" || route === "/inbox-review/settings")) {
        const result = membership.role === "owner"
          ? await deps.review.settings(user.id, membership.workspace_id, req.method === "POST" ? await readJson(req) : undefined)
          : null;
        if (!result) throw new ApiError(404, "not_found", "No such route.");
        return json(result, 200, { "Cache-Control": "private, no-store" });
      }
      const keyStarted = performance.now();
      const keyRow = await workspaceKey(membership.workspace_id, timing);
      fields["key_ms"] = Math.round(performance.now() - keyStarted);
      // Which inboxes this person may see here. Every inbox the handlers
      // below touch is checked against it (MailEnv.canSee, the key's inbox_ids).
      const scope = await inboxScope(membership, user.id, timing);
      if (scope.restricted) fields["inbox_scope"] = scope.ids.length;
      seedInboxRows(membership, scope);
      const env = mailEnvFor(keyRow, membership, scope, user.id, requestId, arrival);

      // ── routes ────────────────────────────────────────────────────────────
      if (pushRoute && deps.push) {
        const outcome = await handlePushUserRoute(deps.push, route, req.method, body, {
          userId: user.id,
          workspaceId: membership.workspace_id,
          userAgent: req.headers.get("user-agent"),
          inboxIds: async () =>
            (await listInboxes(env, membership.workspace_id, user.id, { providerMs: 0, connectMs: 0, imapDials: 0, imapReuses: 0 }))
              .map((inbox) => inbox.inbox_id),
        });
        Object.assign(fields, outcome.fields);
        return json(outcome.body);
      }

      if (route === "/allowance") {
        return json(await readAllowance(membership, timing, requestId));
      }

      if (route === "/session") {
        const timings: OpTimings = { providerMs: 0, connectMs: 0, imapDials: 0, imapReuses: 0 };
        const profileStarted = performance.now();
        const [profile, inboxes, allowance, review] = await Promise.all([
          deps.store.userProfile(user.id).catch(() => null),
          listInboxes(env, membership.workspace_id, user.id, timings),
          readAllowance(membership, { auth: 0, db: 0, provider: 0 }, requestId),
          membership.role === "owner" && deps.review?.eligible(user.id, membership.workspace_id).catch(() => false),
        ]);
        // Three database reads side by side (the inbox list is one too: no
        // mail provider is contacted), so the phase is their shared wall time.
        // Adding each one's own duration reported more "db" than the request took.
        timing.db += performance.now() - profileStarted;
        fields["inboxes"] = inboxes.length;
        const sessionInboxes = sessionInboxList(inboxes, membership, scope);
        fields["inboxes_attention"] = sessionInboxes.filter((i) => i.status !== "ok").length;
        return json({
          ...(review ? { inbox_review: true } : {}),
          user: { id: user.id, email: user.email, display_name: profile?.display_name ?? null },
          workspaces: memberships.map((m) => ({
            id: m.workspace_id,
            display_name: m.display_name,
            role: m.role,
            plan: planSlug(m.plan),
            web_client_enabled: m.web_client_enabled,
          })),
          workspace_id: membership.workspace_id,
          role: membership.role,
          inboxes: sessionInboxes,
          allowance,
        });
      }

      if (route === "/mail") {
        const request = body as MailRequest;
        if (!request || typeof request !== "object" || Array.isArray(request)) {
          throw invalidRequest("Request body must be an object.");
        }
        if (typeof request.inbox_id === "string") fields["inbox_id"] = request.inbox_id.slice(0, 36);
        // Created here so a failed op still reports the time it spent.
        const opTimings: OpTimings = { providerMs: 0, connectMs: 0, imapDials: 0, imapReuses: 0 };
        let outcome: Awaited<ReturnType<typeof runMailOp>>;
        try {
          outcome = await runMailOp(env, request, {}, opTimings);
        } finally {
          timing.provider += opTimings.providerMs;
          fields["imap_dials"] = opTimings.imapDials;
          fields["imap_reuses"] = opTimings.imapReuses;
          fields["connect_ms"] = Math.round(opTimings.connectMs);
          if (opTimings.imapCalls?.length) fields["imap_calls"] = opTimings.imapCalls.join(",");
        }
        if (outcome.type === "binary") {
          fields["bytes"] = outcome.body.byteLength;
          return finish(
            new Response(outcome.body, {
              status: 200,
              headers: {
                "Content-Type": safeDownloadType(outcome.contentType),
                "Content-Length": String(outcome.body.byteLength),
                "Content-Disposition": contentDisposition(outcome.filename),
              },
            }),
          );
        }
        return json(outcome.result);
      }

      if (route === "/mail/batch") {
        const calls = parseBatch(body);
        const outcome = await runMailBatch(env, calls, membership.workspace_id);
        timing.provider += outcome.timings.providerMs;
        fields["imap_dials"] = outcome.timings.imapDials;
        fields["imap_reuses"] = outcome.timings.imapReuses;
        fields["connect_ms"] = Math.round(outcome.timings.connectMs);
        if (outcome.timings.imapCalls?.length) fields["imap_calls"] = outcome.timings.imapCalls.join(",");
        fields["ops"] = outcome.summary.map((s) => `${s.op}:${s.status}`).join(",");
        return json({ results: outcome.results });
      }

      // /assistant/run
      if (!deps.assistant) {
        throw new ApiError(503, "provider_error", "The assistant is not available.", { retryable: true });
      }
      let run: HandleAssistantRun;
      try {
        run = await deps.assistant();
      } catch (error) {
        fields["error_name"] = error instanceof Error ? error.name : "error";
        throw new ApiError(503, "provider_error", "The assistant is not available.", { retryable: true });
      }
      const timings: OpTimings = { providerMs: 0, connectMs: 0, imapDials: 0, imapReuses: 0 };
      const inboxes = await listInboxes(env, membership.workspace_id, user.id, timings);
      const assistantDeps = buildAssistantDeps({
        mcp: deps.mcp,
        store: deps.store,
        mailEnv: env,
        assistantKey: callerKey(keyRow, membership, scope, user.id, false),
        canWrite: canWrite(membership.role),
        user,
        workspaceId: membership.workspace_id,
        inboxes,
        fallbackAllowance: emptyAllowance(membership.plan),
        env: readEnv,
        log: (event, extra) => log(event, { request_id: requestId, workspace_id: membership.workspace_id, ...extra }),
        timings,
      });
      const response = await run(req, assistantDeps);
      timing.provider += timings.providerMs;
      return finish(response);
    } catch (error) {
      return fail(error);
    }
  };
}
