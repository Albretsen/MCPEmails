import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { policy, regionUnavailable, STAGING_ORIGIN } from "../mcp-server/staging-region.ts";
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import { BRAKE_ALERT_REPEAT_ERROR, type BrakeAlertDb, isRepeatBrakeAlert, digestOnly, renderDigest } from "./brake-alert.ts";
import { type CheckoutFeedbackContext, renderCheckoutFeedbackEmail } from "./checkout-feedback.ts";
import { renderEmailSendFailedEmail } from "./email-send-failed.ts";
import { renderEurLaunchEmail } from "./eur-launch.ts";

const PUBLIC_MCP_ENDPOINT = policy.staging
  ? `${STAGING_ORIGIN}/api/mcp`
  : Deno.env.get("SYSTEM_NOTIFY_MCP_ENDPOINT") ?? "https://mcpemails.com/api/mcp";
// The connected/authenticated inbox we send FROM (must be a real inbox_list entry with credentials).
// Self-send, so this matches NOTIFY_TO_EMAIL below. It was an OAuth Gmail API
// connection until 2026-09-01 and is now Gmail over IMAP with an app password;
// the send path is whatever that inbox is connected as on the day, which is
// exactly the assumption resolveThreadAnchor exists to stop this file making.
// ALERT_SENDER overrides it (staging points it at a test inbox).
const SEND_FROM_INBOX_EMAIL = Deno.env.get("ALERT_SENDER")?.trim() || (policy.staging ? "" : "bjellanda@gmail.com");
// Where the notification is delivered TO. ALERT_RECIPIENT overrides it.
const NOTIFY_TO_EMAIL = Deno.env.get("ALERT_RECIPIENT")?.trim() || (policy.staging ? "" : "bjellanda@gmail.com");

// Signup emails are disabled indefinitely at the owner's request. Remove the
// entry to turn them back on.
const MUTED_EVENT_TYPES = new Set(["user.signup"]);
const REQUEST_TIMEOUT_MS = 30_000;

// Events that move a number on /admin/growth and the kiosk. Their reads are
// cached for ten minutes on the web app; this asks it to drop them now.
const GROWTH_EVENT_TYPES = new Set(["user.signup"]);
const GROWTH_EXPIRE_URL = policy.staging
  ? `${STAGING_ORIGIN}/api/internal/growth-expire`
  : Deno.env.get("GROWTH_EXPIRE_URL") ?? "https://mcpemails.com/api/internal/growth-expire";

/** Best effort and bounded: a slow or failed expiry must never hold up or fail the event. */
async function expireGrowthCache(eventType: string): Promise<void> {
  const secret = Deno.env.get("DISPATCH_SECRET");
  if (!secret) return;
  try {
    const response = await fetch(GROWTH_EXPIRE_URL, {
      method: "POST",
      ...(policy.staging ? { redirect: "error" as const } : {}),
      headers: { "x-dispatch-secret": secret, "x-growth-reason": eventType },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) console.warn("growth cache expiry refused", response.status);
    await response.body?.cancel();
  } catch (error) {
    console.warn("growth cache expiry failed", error instanceof Error ? error.message : error);
  }
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type EventBody = { event_id?: unknown; event_type?: unknown; payload?: unknown };
type McpResponse = {
  result?: {
    isError?: boolean;
    structuredContent?: {
      inboxes?: Array<{ inbox_id?: unknown; email_address?: unknown }>;
      message_id?: unknown;
      messages?: Array<{ id?: unknown }>;
    };
    // The MCP server reports a monthly action-cap rejection as an isError tool
    // result carrying this namespaced block, not as a JSON-RPC error. Named
    // here so an alert that dies because the notifier's own workspace ran out
    // of actions says so, instead of collapsing into "mcp_protocol".
    _meta?: { "com.mcpemails/usage_limit"?: { error_code?: unknown } };
  };
  error?: { code?: unknown; data?: unknown };
};
type Template = { subject: string; body: string };

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

// Best-effort growth snapshot for the user.signup notification. Every query is
// independently guarded so a single failed count doesn't sink the whole email;
// callers see `null` for anything that couldn't be computed and render it as
// "unknown" rather than throwing.
type GrowthStats = {
  totalUsers: number | null;
  last24h: number | null;
  last7d: number | null;
  recentWorkspaces: number | null;
  recentWorkspacesConnected: number | null;
};

async function fetchGrowthStats(supabase: SupabaseClient): Promise<GrowthStats> {
  const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  // PromiseLike, not Promise: a PostgREST builder is thenable but not a Promise.
  const count = async (query: PromiseLike<{ count: number | null; error: unknown }>) => {
    try {
      const { count: value, error } = await query;
      return error ? null : value;
    } catch {
      return null;
    }
  };

  // THE headline number, and the only place it is defined: signup_scoreboard()
  // counts rows in `users` whose address is not one of ours. This used to be
  // three raw head counts, which is why the email said 422 while the growth
  // board said 412 -- the email was counting our own ten accounts as
  // customers, and had no way not to, because the list of them lived in the
  // Next.js app's environment where an edge function cannot see it. It lives
  // in public.internal_accounts now. See the 20260907 canonical-signup-count
  // migration.
  const scoreboard = await (async () => {
    try {
      const { data, error } = await supabase.rpc("signup_scoreboard").single();
      return error ? null : (data as { total: number; last_24h: number; last_7d: number } | null);
    } catch {
      return null;
    }
  })();

  const totalUsers = scoreboard?.total ?? null;
  const last24h = scoreboard?.last_24h ?? null;
  const last7d = scoreboard?.last_7d ?? null;

  // Of the workspaces created in the last 7 days, how many have connected an
  // inbox yet -- a cheap read of the existing analytics_first_inbox_connected_at
  // column on workspaces, no join required.
  //
  // Both numbers are exact head counts rather than data.length over a fetched
  // page: PostgREST caps a row-returning select at db-max-rows (1000) with no
  // error, so counting the rows we were handed would quietly flatten out at
  // 1000 once a week's signups got that far, and the connected ratio with it.
  const [recentWorkspaces, recentWorkspacesConnected] = await Promise.all([
    count(
      supabase.from("workspaces").select("*", { count: "exact", head: true })
        .gte("created_at", since7d).is("deleted_at", null),
    ),
    count(
      supabase.from("workspaces").select("*", { count: "exact", head: true })
        .gte("created_at", since7d).is("deleted_at", null)
        .not("analytics_first_inbox_connected_at", "is", null),
    ),
  ]);

  return { totalUsers, last24h, last7d, recentWorkspaces, recentWorkspacesConnected };
}

// Everything the checkout.feedback email says. The event payload carries ids
// and the fixed reason only; what the user typed and who they are live in their
// own tables and are read HERE, at send time, never in the payload. Every lookup is guarded
// on its own, so one failed query costs one "unknown" line, not the email.
async function fetchCheckoutFeedbackContext(
  supabase: SupabaseClient,
  feedbackId: string,
  workspaceId: string,
  payloadReason: string | null,
): Promise<CheckoutFeedbackContext> {
  const out: CheckoutFeedbackContext = {
    feedbackId,
    reason: payloadReason,
    detail: null,
    target: null,
    answeredAt: null,
    ownerEmail: null,
    workspaceId,
    workspaceName: null,
    plan: null,
    signedUpAt: null,
    emailSegment: null,
    acquisitionSource: null,
    marketingOptIn: null,
    inboxCount: null,
    inboxProviders: [],
    clients: [],
    actionsTotal: null,
    lastActionAt: null,
    inboxGateHits: null,
    checkoutStarts: null,
    lastCheckoutStartedAt: null,
    earlierAnswers: null,
  };
  if (!UUID_RE.test(feedbackId) || !UUID_RE.test(workspaceId)) return out;

  const guarded = async (step: () => Promise<void>) => {
    try {
      await step();
    } catch { /* best-effort: the answer is worth sending without this line */ }
  };
  const count = async (query: PromiseLike<{ count: number | null; error: unknown }>) => {
    try {
      const { count: value, error } = await query;
      return error ? null : value;
    } catch {
      return null;
    }
  };

  await guarded(async () => {
    const { data } = await supabase
      .from("checkout_cancel_feedback")
      .select("reason, detail, target, created_at")
      .eq("id", feedbackId)
      .maybeSingle();
    if (!data) return;
    if (typeof data.reason === "string") out.reason = data.reason;
    out.detail = typeof data.detail === "string" ? data.detail : null;
    out.target = typeof data.target === "string" ? data.target : null;
    out.answeredAt = typeof data.created_at === "string" ? data.created_at : null;
  });

  await guarded(async () => {
    const { data } = await supabase
      .from("workspaces")
      .select("display_name, owner_id, plan, acquisition_source, acquisition_email_segment")
      .eq("id", workspaceId)
      .maybeSingle();
    if (!data) return;
    out.workspaceName = typeof data.display_name === "string" ? data.display_name : null;
    out.plan = typeof data.plan === "string" ? data.plan : null;
    out.acquisitionSource = typeof data.acquisition_source === "string" ? data.acquisition_source : null;
    out.emailSegment = typeof data.acquisition_email_segment === "string" ? data.acquisition_email_segment : null;
    if (typeof data.owner_id !== "string") return;
    const { data: owner } = await supabase
      .from("users")
      .select("email, created_at, marketing_consent_at, unsubscribed_at")
      .eq("id", data.owner_id)
      .maybeSingle();
    if (!owner) return;
    out.ownerEmail = typeof owner.email === "string" ? owner.email : null;
    out.signedUpAt = typeof owner.created_at === "string" ? owner.created_at : null;
    out.marketingOptIn = owner.marketing_consent_at !== null && owner.unsubscribed_at === null;
  });

  await guarded(async () => {
    const { data } = await supabase
      .from("inboxes")
      .select("provider")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .limit(50);
    if (!data) return;
    out.inboxCount = data.length;
    out.inboxProviders = [...new Set(data.map((row) => row.provider).filter((p): p is string => typeof p === "string"))];
  });

  await guarded(async () => {
    const { data } = await supabase
      .from("mcp_client_capabilities")
      .select("client_name")
      .eq("workspace_id", workspaceId)
      .limit(200);
    if (!data) return;
    out.clients = [...new Set(data.map((row) => row.client_name).filter((c): c is string => typeof c === "string"))];
  });

  await guarded(async () => {
    const { data } = await supabase
      .from("action_usage")
      .select("occurred_at")
      .eq("workspace_id", workspaceId)
      .order("occurred_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    out.lastActionAt = data && typeof data.occurred_at === "string" ? data.occurred_at : null;
  });

  await guarded(async () => {
    const { data } = await supabase
      .from("product_funnel_events")
      .select("occurred_at")
      .eq("workspace_id", workspaceId)
      .eq("stage", "checkout_started")
      .eq("outcome", "success")
      .order("occurred_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    out.lastCheckoutStartedAt = data && typeof data.occurred_at === "string" ? data.occurred_at : null;
  });

  // Exact head counts, never data.length: same db-max-rows trap fetchGrowthStats
  // documents.
  const [actionsTotal, inboxGateHits, checkoutStarts, answers] = await Promise.all([
    count(supabase.from("action_usage").select("*", { count: "exact", head: true }).eq("workspace_id", workspaceId)),
    count(
      supabase.from("product_funnel_events").select("*", { count: "exact", head: true })
        .eq("workspace_id", workspaceId).eq("stage", "paywall_reached").eq("connection_type", "first_connect"),
    ),
    count(
      supabase.from("product_funnel_events").select("*", { count: "exact", head: true })
        .eq("workspace_id", workspaceId).eq("stage", "checkout_started").eq("outcome", "success"),
    ),
    count(supabase.from("checkout_cancel_feedback").select("*", { count: "exact", head: true }).eq("workspace_id", workspaceId)),
  ]);
  out.actionsTotal = actionsTotal;
  out.inboxGateHits = inboxGateHits;
  out.checkoutStarts = checkoutStarts;
  // The count includes the answer this email is about.
  out.earlierAnswers = answers === null ? null : Math.max(0, answers - 1);
  return out;
}

// New event types just need a new entry here -- an event_type with no matching entry is a no-op, not a
// transport failure (see the unmatched-template branch below). buildTemplate
// is async and receives the service-role supabase client so entries can pull
// live stats at send-time instead of trusting the trigger's payload.
async function buildTemplate(eventType: string, payload: Record<string, unknown>, supabase: SupabaseClient): Promise<Template | null> {
  if (eventType === "user.signup") {
    const email = typeof payload.email === "string" ? payload.email : "unknown";
    const workspaceId = typeof payload.workspace_id === "string" ? payload.workspace_id : "unknown";
    const stats = await fetchGrowthStats(supabase);

    const fmt = (n: number | null) => (n === null ? "unknown" : String(n));
    const plural = (n: number | null, word: string) => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;

    const activation =
      stats.recentWorkspaces === null || stats.recentWorkspacesConnected === null
        ? "unknown"
        : `${stats.recentWorkspacesConnected} of ${stats.recentWorkspaces}`;

    // "people", not "users", and the same word the growth board and the kiosk
    // print above the same number. The three surfaces disagreed for weeks
    // because they counted three different things under one word; they now
    // read one function and say one thing.
    const subject =
      stats.totalUsers === null
        ? `New signup: ${email}`
        : `New signup - that's ${stats.totalUsers} people`;

    // The first line is the whole email as far as a phone is concerned: a
    // notification preview shows the subject and roughly the first two lines
    // of the body and nothing else. So the numbers go FIRST, on one dense
    // line, and the prose that used to open the mail ("Nice, another one...")
    // moves below them. Everything after this line is for when the mail is
    // actually opened.
    const digest = [
      stats.totalUsers === null ? null : `${stats.totalUsers} people`,
      stats.last24h === null ? null : `+${stats.last24h} today`,
      stats.last7d === null ? null : `+${stats.last7d} this week`,
      stats.recentWorkspaces === null || stats.recentWorkspacesConnected === null
        ? null
        : `${stats.recentWorkspacesConnected}/${stats.recentWorkspaces} activated`,
    ].filter((part): part is string => part !== null).join(" | ");

    const body = [
      digest || "Growth stats unavailable.",
      `${email} just signed up.`,
      "",
      "THE HEADLINE",
      stats.totalUsers === null
        ? "Signed up: unknown"
        : `${stats.totalUsers} people have signed up. That is the number on the kiosk and on /admin/growth: everyone except the accounts we run ourselves.`,
      "",
      "MOMENTUM",
      `Last 24 hours: ${plural(stats.last24h, "new signup")}`,
      `Last 7 days: ${plural(stats.last7d, "new signup")}`,
      "",
      "ACTIVATION",
      `New workspaces (last 7 days) with an inbox connected: ${activation}`,
      "",
      "DETAILS",
      `email: ${email}`,
      `workspace_id: ${workspaceId}`,
      `signed up: ${new Date().toISOString()}`,
      "",
      "Full picture: https://mcpemails.com/admin/growth",
    ].join("\n");

    return { subject, body };
  }

  // automation.auto_disabled deliberately has no template: the rule still
  // records disabled_reason and the system_events row is still written, but
  // the operator email was noise (one per rule, so a dead mailbox with 48
  // rules sent 48 of them) and nobody acted on it.
  if (eventType === "outbound.brake_digest") return renderDigest(payload);
  if (eventType === "outbound.brake_tripped") {
    // The operator reads these in Norway; a bare UTC stamp next to the mail
    // client's local time read as "paused until right now".
    const osloTime = (value: unknown) => {
      const ms = typeof value === "string" ? Date.parse(value) : NaN;
      if (!Number.isFinite(ms)) return "unknown";
      const oslo = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Europe/Oslo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
      }).format(new Date(ms));
      return `${oslo} Oslo (${new Date(ms).toISOString().slice(11, 16)} UTC)`;
    };
    // An outbound abuse brake in mcp-server (outbound-brakes.ts) just tripped
    // for an inbox. Ids only: the payload never carries content or addresses.
    const text = (value: unknown) => (typeof value === "string" && value.length > 0 ? value : "unknown");
    const brake = text(payload.brake);
    const what = brake === "schedule_overdue"
      ? "An overdue scheduled message moved to Approvals. Check the queue and confirm the timing with the sender."
      : payload.category === "abuse"
      ? "The provider reported possible abuse. Check recent activity and credentials immediately."
      : payload.category === "rate"
      ? "Repeated provider pauses with a sending limit response. Check sending pace and provider limits."
      : "The provider refused messages. Check the provider policy and recent sending activity.";
    return {
      subject: "Send brake: " + brake + (payload.category ? " (" + payload.category + ")" : ""),
      body: [
        what,
        "workspace_id: " + text(payload.workspace_id),
        "inbox_id: " + text(payload.inbox_id),
        ...(payload.until ? ["Paused until " + osloTime(payload.until)] : []),
        "If compromise is suspected, freeze workspace sending while investigating.",
      ].join("\n"),
    };
  }
  if (eventType === "checkout.feedback") {
    // Someone answered the "what held you back?" card after abandoning a
    // Stripe checkout. Wording lives in ./checkout-feedback.ts, which is pure
    // so it can be tested without this runtime.
    const feedbackId = typeof payload.feedback_id === "string" ? payload.feedback_id : "";
    const workspaceId = typeof payload.workspace_id === "string" ? payload.workspace_id : "";
    const reason = typeof payload.reason === "string" ? payload.reason : null;
    return renderCheckoutFeedbackEmail(await fetchCheckoutFeedbackContext(supabase, feedbackId, workspaceId, reason));
  }
  if (eventType === "gmail.oauth_cap_closed") {
    // apps/web/src/lib/oauth/gmail-oauth-gate.ts: the unverified Google OAuth
    // client is close to Google's 100-user lifetime cap, so the web app has
    // stopped offering Gmail sign-in for NEW connections. Counts only.
    const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? String(value) : "unknown");
    return {
      subject: `Gmail sign-in closed to new connections (${num(payload.used)}/${num(payload.cap)})`,
      body: [
        `Gmail OAuth grants counted: ${num(payload.used)} of ${num(payload.cap)} (${num(payload.remaining)} left, reserve ${num(payload.reserve)}).`,
        "The dashboard no longer offers Google sign-in for new Gmail inboxes, and /auth/gmail refuses new connections. Reconnects of existing Gmail inboxes still work. App password stays the Gmail path.",
        "",
        "Our count is a floor. To use the real Cloud Console figure, insert it into admin_oauth_cap_snapshots (provider 'gmail').",
        "",
        "Board: https://mcpemails.com/admin/growth",
      ].join("\n"),
    };
  }
  if (eventType === "billing.eur_launch") {
    // The EUR launch dispatcher on the web app: a failed preflight (once a
    // day), a launch that stopped part way, the launch going live, or legacy
    // swap failures. Wording comes from the dispatcher; see ./eur-launch.ts.
    return renderEurLaunchEmail(payload);
  }
  if (eventType === "email.send_failed") {
    // Resend refused a send from the web app; see ./email-send-failed.ts.
    return renderEmailSendFailedEmail(payload);
  }
  return null;
}

async function callMcp(apiKey: string, id: number, method: string, params?: Record<string, unknown>) {
  const response = await fetch(PUBLIC_MCP_ENDPOINT, {
    method: "POST",
    ...(policy.staging ? { redirect: "error" as const } : {}),
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const body = await response.json().catch(() => null) as McpResponse | null;
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "authentication" : "public_endpoint");
  if (!body) throw new Error("mcp_protocol");
  if (body.result?._meta?.["com.mcpemails/usage_limit"]?.error_code === "usage_limit_reached") {
    throw new Error("usage_limit_reached");
  }
  if (body.error || body.result?.isError) throw new Error("mcp_protocol");
  return body;
}

function sendFromInboxId(response: McpResponse): string | null {
  const inbox = response.result?.structuredContent?.inboxes?.find((candidate) => candidate.email_address === SEND_FROM_INBOX_EMAIL);
  return typeof inbox?.inbox_id === "string" && /^[0-9a-f-]{36}$/i.test(inbox.inbox_id) ? inbox.inbox_id : null;
}

// One row per event_type, holding the message_id of the most recent
// notification sent for that event_type -- see the system_notify_threads
// migration for details. Absence of a row (or a lookup failure) just means
// "start a fresh thread", never a hard error.
async function getThreadMessageId(supabase: SupabaseClient, eventType: string): Promise<string | null> {
  try {
    const { data, error } = await supabase
      .from("system_notify_threads")
      .select("message_id")
      .eq("event_type", eventType)
      .maybeSingle();
    if (error || !data) return null;
    return typeof data.message_id === "string" ? data.message_id : null;
  } catch {
    return null;
  }
}

async function saveThreadMessageId(supabase: SupabaseClient, eventType: string, messageId: string): Promise<void> {
  await supabase
    .from("system_notify_threads")
    .upsert({ event_type: eventType, message_id: messageId, updated_at: new Date().toISOString() }, { onConflict: "event_type" });
}

function extractMessageId(response: McpResponse): string | null {
  const messageId = response.result?.structuredContent?.message_id;
  return typeof messageId === "string" && messageId.length > 0 ? messageId : null;
}

/**
 * Turn a stored thread anchor into an id `email_compose` action 'reply' can
 * actually address.
 *
 * The two providers this notifier has run on hand back different things from a
 * send. The Gmail API returns its own message id, which every other tool
 * accepts, so threading worked for as long as the notify inbox was an OAuth
 * Gmail connection. An IMAP inbox returns the RFC 5322 Message-ID it minted for
 * the outgoing MIME header ("<uuid@mcpemails.com>"), but every IMAP tool
 * addresses a message as "<folder>:<uid>". Replying with the header value makes
 * the uid parse as NaN, so the reply fails message_not_found before it opens a
 * socket, sendSystemEmail falls back to a fresh send, and the fallback then
 * stores another unaddressable id -- which is why the signup mails stopped
 * threading the moment bjellanda@gmail.com was reconnected over IMAP with an
 * app password on 2026-09-01, and why they could never recover on their own.
 *
 * An anchor in angle brackets is a Message-ID header, never a provider id, so
 * that shape alone decides whether a lookup is needed. A Gmail API id is
 * returned untouched and costs nothing. Everything else is resolved with one
 * HEADER search, which IMAP SEARCH supports natively and email_search passes
 * through verbatim via its raw `query` escape hatch.
 *
 * The lookup deliberately happens HERE, when the NEXT notification is being
 * sent, rather than straight after the send that produced the id: by then the
 * message has long since been delivered, so there is no race with the provider
 * still filing it. Search with no include_folders covers INBOX, which is where
 * this notification lands because it is addressed to the inbox that sends it.
 *
 * Returns null when the anchor cannot be resolved, which the caller already
 * treats as "start a fresh thread".
 */
async function resolveThreadAnchor(
  apiKey: string,
  inboxId: string,
  anchor: string,
): Promise<string | null> {
  if (!(anchor.startsWith("<") && anchor.endsWith(">"))) return anchor;
  try {
    const found = await callMcp(apiKey, 4, "tools/call", {
      name: "email_read",
      arguments: {
        action: "search",
        inbox_id: inboxId,
        query: `HEADER Message-ID "${anchor}"`,
        limit: 1,
      },
    });
    const id = found.result?.structuredContent?.messages?.[0]?.id;
    return typeof id === "string" && id.length > 0 ? id : null;
  } catch (error) {
    console.warn(
      "resolveThreadAnchor: could not resolve the stored anchor to a provider id",
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

// Replies into the thread anchored by `replyToMessageId` when one is given
// (subject/threading headers are derived server-side from that message), and
// falls back to a brand-new "send" -- with the caller-supplied subject -- if
// there's no prior thread yet, or if the reply attempt fails (e.g. the
// anchor message was since deleted or moved). Returns the message_id of
// whichever email actually went out, so the caller can persist it as the
// new thread anchor. Reply and send use distinct idempotency keys since
// they're different operations with different arguments -- reusing one key
// across both would trip the "reused with different arguments" conflict
// check on the fallback attempt.
async function sendSystemEmail(
  apiKey: string,
  subject: string,
  body: string,
  idempotencyKey: string,
  to: string,
  replyToMessageId: string | null,
): Promise<string> {
  const inboxes = await callMcp(apiKey, 1, "tools/call", { name: "inbox_list", arguments: {} });
  const inboxId = sendFromInboxId(inboxes);
  if (!inboxId) throw new Error("notify_inbox_not_found");

  const replyAnchor = replyToMessageId
    ? await resolveThreadAnchor(apiKey, inboxId, replyToMessageId)
    : null;

  if (replyAnchor) {
    try {
      const replyResponse = await callMcp(apiKey, 2, "tools/call", {
        name: "email_compose",
        arguments: {
          action: "reply",
          inbox_id: inboxId,
          message_id: replyAnchor,
          body,
          idempotency_key: `${idempotencyKey}-reply`,
        },
      });
      const messageId = extractMessageId(replyResponse);
      if (messageId) return messageId;
    } catch (error) {
      console.warn(
        "sendSystemEmail: reply into existing thread failed, falling back to a new email",
        error instanceof Error ? error.message : error,
      );
    }
  }

  const sendResponse = await callMcp(apiKey, 3, "tools/call", {
    name: "email_compose",
    arguments: { action: "send", inbox_id: inboxId, to: [to], subject, body, idempotency_key: `${idempotencyKey}-send` },
  });
  const messageId = extractMessageId(sendResponse);
  if (!messageId) throw new Error("missing_message_id");
  return messageId;
}

Deno.serve(async (request) => {
  if (!policy.allowed) return regionUnavailable();
  const expectedToken = Deno.env.get("SYSTEM_NOTIFY_TOKEN");
  if (!expectedToken || request.headers.get("x-system-notify-token") !== expectedToken) return json(401, { error: "unauthorized" });

  const input = await request.json().catch(() => null) as EventBody | null;
  const eventId = typeof input?.event_id === "string" ? input.event_id : "";
  const eventType = typeof input?.event_type === "string" ? input.event_type : "";
  const payload = (input?.payload && typeof input.payload === "object" ? input.payload : {}) as Record<string, unknown>;
  if (!UUID_RE.test(eventId) || eventType.length === 0) return json(400, { error: "invalid_event" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) return json(503, { error: "notify_not_configured" });
  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  const markProcessed = async (status: "sent" | "failed", error: string | null) => {
    await supabase.from("system_events").update({ status, error, processed_at: new Date().toISOString() }).eq("id", eventId);
  };

  // Before the mute check: signup emails are muted, but the board still has
  // to count the signup.
  if (!policy.restricted && GROWTH_EVENT_TYPES.has(eventType)) await expireGrowthCache(eventType);

  // Event types whose email is switched off. The system_events row is still
  // written (growth analytics read it); only the notification is skipped.
  if (policy.restricted || MUTED_EVENT_TYPES.has(eventType)) {
    await markProcessed("failed", "muted");
    return json(200, { event_id: eventId, status: "muted" });
  }

  let threadKey = eventType;
  if (eventType === "outbound.brake_tripped") {
    const db = supabase as unknown as BrakeAlertDb;
    const previousPause = payload.category === "rate" && await isRepeatBrakeAlert(db, eventId, payload, "any");
    if (digestOnly(payload, previousPause)) {
      await markProcessed("failed", "daily_digest");
      return json(200, { event_id: eventId, status: "digest" });
    }
    if (await isRepeatBrakeAlert(db, eventId, payload)) {
      await markProcessed("failed", BRAKE_ALERT_REPEAT_ERROR);
      return json(200, { event_id: eventId, status: "muted" });
    }
    threadKey += "." + payload.brake + "." + (payload.category ?? "default");
  }

  try {
    const template = await buildTemplate(eventType, payload, supabase);
    if (!template) {
      await markProcessed("failed", "unknown_event_type");
      return json(200, { event_id: eventId, status: "failed" });
    }

    const apiKey = Deno.env.get("NOTIFY_MCP_API_KEY");
    if (!apiKey) {
      await markProcessed("failed", "notify_not_configured");
      return json(200, { event_id: eventId, status: "failed" });
    }

    try {
      const replyToMessageId = await getThreadMessageId(supabase, threadKey);
      const sentMessageId = await sendSystemEmail(
        apiKey,
        template.subject,
        template.body,
        `system-event-${eventId}`,
        NOTIFY_TO_EMAIL,
        replyToMessageId,
      );
      await saveThreadMessageId(supabase, threadKey, sentMessageId);
      await markProcessed("sent", null);
      return json(200, { event_id: eventId, status: "sent" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "send_failed";
      await markProcessed("failed", message);
      return json(200, { event_id: eventId, status: "failed" });
    }
  } catch (error) {
    try {
      await markProcessed("failed", "internal_error");
    } catch { /* best-effort; the row may already reflect an earlier attempt */ }
    return json(500, { error: "internal_error", event_id: eventId, message: error instanceof Error ? error.message : String(error) });
  }
});
