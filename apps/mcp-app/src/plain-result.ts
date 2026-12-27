// ---------------------------------------------------------------------------
// A pushed tool result that is NOT an envelope, read for what it can honestly
// say in one line.
//
// Since 2026-10-27 the server lists the card on `email_compose` and `schedule`
// (per-operation: email_send, email_reply, email_forward, schedule_create) for
// every key that can send, not only for keys whose inboxes hold sends for
// approval (mcp-server/index.ts#keyCanSendOutbound). The tool list is kept for
// the whole chat, so that is the only way approvals switched on mid-chat get
// the review card. The price is that the host now mounts this card under every
// ORDINARY send too, and those results are the plain published payload, not an
// envelope. This file is what makes that price small:
//
//   plainResultReceipt  a successful send / reply / forward / schedule becomes
//                       a client-authored `receipt` envelope: one line, "Sent
//                       to Dana +2" with the subject muted beside it, or
//                       "Scheduled for Oct 28, 2026, 9:00 AM".
//   plainResultNote     anything else the card cannot stand behind (an error,
//                       a refusal such as chat_confirmation_required, a cap
//                       paywall, a held send whose envelope could not be
//                       built) gets a short neutral line. Never a warning: the
//                       host's text result above carries the facts. A batch
//                       forward gets the generic "no preview" line.
//
// Read from the RESULT only, never from `tool-input`: the arguments are what
// the agent asked for, the result is what the server did (store.ts#toolInput).
// `structuredContent` only: every one of these results is built by the
// server's `jsonOk`, which always sets it. Every string goes through
// `neutralizeDeep` because reply and forward recipients' display names come
// from third-party headers.
//
// The sent card (2026-10-27). A send, reply or forward result also carries
// `_meta["mcpemails/sent_card"]` (mcp-server/sent-card.ts), invisible to the
// model: on success the From address, Cc/Bcc, the text that went out,
// attachment names and whether a copy reached Sent, so the receipt opens as
// the read-only message (SentMessage.tsx) instead of one line; on a failure
// one sentence saying it was not sent and why, in the user's words. A host
// that drops result `_meta` gets the one-liners above, unchanged.
//
// Kept deliberately small: the bundle sits near its hard cap (codegen.mjs).
// ---------------------------------------------------------------------------

import type { ToolResultParams } from "./bridge";
import { SCHEMA_VERSION, type Envelope, type NewsletterData } from "./contract";
import { formatDateTime } from "./format";
import { neutralizeDeep } from "./sanitize";

type Plain = Record<string, any>;

const sentCard = (r: ToolResultParams | undefined): Plain | null => {
  const m = r?._meta?.["mcpemails/sent_card"];
  return m && typeof m === "object" ? (m as Plain) : null;
};
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

const plain = (r: ToolResultParams | undefined): Plain | null =>
  r && !r.isError && r.structuredContent && typeof r.structuredContent === "object"
    ? r.structuredContent
    : null;

/** "Dana Reyes", "Dana Reyes +2", or "" when the result names nobody. */
function who(to: unknown): string {
  const names = (Array.isArray(to) ? to : [])
    .map((e) => String((typeof e === "string" ? e : e?.name || e?.email) ?? "").trim().slice(0, 60))
    .filter(Boolean);
  return names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0] ?? "";
}

/**
 * A receipt envelope for a plain successful send or schedule, or null.
 *
 * Recognised by shape, not by tool name (a host may omit `toolInfo`):
 *   sent       `message_id` + `sent_at`, `status` "sent" or absent
 *              (send, reply, single forward, and a plain draft send)
 *   scheduled  `scheduled: true` + `send_at`
 * An `isError` result is never a receipt, whatever it carries.
 */
export function plainResultReceipt(result: ToolResultParams | undefined): Envelope | null {
  const p = plain(result);
  if (!p) return null;
  const to = who(p.to);
  const subject = typeof p.subject === "string" ? p.subject : "";
  let outcome: "sent" | "scheduled";
  let headline: string;
  let subline: string;
  if (p.scheduled === true && typeof p.send_at === "string") {
    outcome = "scheduled";
    headline = `Scheduled for ${formatDateTime(p.send_at)}`;
    subline = [to && `to ${to}`, subject].filter(Boolean).join(" · ");
  } else if (p.message_id && typeof p.sent_at === "string" && (p.status ?? "sent") === "sent") {
    outcome = "sent";
    headline = (p.forwarded_from ? "Forwarded" : "Sent") + (to && ` to ${to}`);
    subline = subject;
  } else {
    return null;
  }
  const m = sentCard(result);
  const full = outcome === "sent" && m?.outcome === "sent" && typeof m.body_text === "string";
  return neutralizeDeep({
    schema_version: SCHEMA_VERSION,
    card: "receipt",
    state: outcome,
    receipt: {
      outcome,
      headline,
      subline,
      // Where the copy is; SentMessage prints the detail under the message.
      detail: full
        ? m.sent_copy === false ? "No copy was saved to your Sent folder." : "A copy is in your Sent folder."
        : null,
    },
    // The shape App.tsx#endedView turns into SentMessage, open on arrival.
    ...(full
      ? {
        sent_at: p.sent_at,
        draft: {
          identity: { email_address: typeof m.from === "string" ? m.from : null },
          recipients: {
            to: (Array.isArray(p.to) ? p.to : []).map((e: any) => String((typeof e === "string" ? e : e?.email) ?? "")),
            cc: strings(m.cc),
            bcc: strings(m.bcc),
          },
          subject,
          body: { text: m.body_text || (p.forwarded_from ? "(no note added)" : ""), html: null, truncated: m.truncated === true },
          attachments: (Array.isArray(m.attachments) ? m.attachments : []).map((a: any) => ({
            filename: String(a?.filename ?? ""),
            size_bytes: Number(a?.size_bytes) || 0,
          })),
        },
      }
      : {}),
  } as Envelope);
}

/**
 * A failed send the server could word (`_meta` sent card, outcome
 * "not_sent" or "unknown"): "Not sent" and the reason, in the failure tone;
 * or one waiting for the user's OK in chat ("waiting"), in the neutral one.
 * Null for every other result, which keeps the neutral line below.
 */
export function plainResultFailure(result: ToolResultParams | undefined): Envelope | null {
  const m = sentCard(result);
  if (!result?.isError || !m || !["not_sent", "unknown", "waiting"].includes(m.outcome)) return null;
  return neutralizeDeep({
    schema_version: SCHEMA_VERSION,
    card: "receipt",
    state: "error",
    receipt: {
      // "waiting" (confirm in chat first) is not a failure: the neutral tone.
      outcome: m.outcome === "waiting" ? "rejected" : "failed",
      headline: String(m.headline || "Not sent"),
      detail: String(m.detail || ""),
    },
  } as Envelope);
}

/**
 * The words after "<Tool>: " for a non-envelope result the card cannot turn
 * into a receipt, or null for the generic "no preview for this result" (a
 * result with no `structuredContent`).
 *
 * Errors and refusals (scope, cap paywall, chat confirmation, a provider
 * failure) are deliberately not "nothing was sent": a send whose delivery is
 * unknown is an error too, and the host's text says which it is.
 */
export function plainResultNote(result: ToolResultParams | undefined): string | null {
  if (result?.isError) return "did not complete. The reply above says why.";
  const p = plain(result);
  if (!p) return null;
  if (p.status === "pending_approval") return "waiting for approval. The reply above has the link.";
  // automation_read 'list': the card is listed on it because `_meta.ui` is per tool.
  if (Array.isArray(p.automations)) {
    const on = p.automations.filter((a: Plain) => a?.enabled === true).length;
    return `${p.automations.length} ${p.automations.length === 1 ? "rule" : "rules"}, ${on} on.`;
  }
  // Listed on every draft and bulk tool since 2026-10-28 (keyReviewCardGates),
  // so an inbox with the editor hidden or bulk review off lands here too.
  return typeof p.draft_id === "string" ? "saved." : "done. The reply above has the details.";
}

/** What the automation card starts from (components/Automation.tsx). */
export interface AutomationSeed {
  /** The rule. Null for a dry run of an unsaved filter: matches only, no switch. */
  id: string | null;
  matched?: number;
  capped?: boolean;
  matches?: Array<{ from: string; subject: string }>;
}

/**
 * An `automation` / `automation_read` result the automation card can show, or
 * null. One rule (`automation.id`: create, get, update, enable, disable) or a
 * dry run (`applied: false` + `matches`). A dry run's rule id is the one thing
 * read from the arguments, because the published result does not repeat it;
 * the card only ever asks the server about that id, which re-checks it.
 */
export function automationSeed(
  result: ToolResultParams | undefined,
  input: Record<string, unknown> | null,
): AutomationSeed | null {
  const p = plain(result);
  if (typeof p?.automation?.id === "string") return { id: p.automation.id };
  if (p?.applied !== false || !Array.isArray(p.matches)) return null;
  const id = input?.automation_id;
  return neutralizeDeep({
    id: typeof id === "string" ? id : null,
    matched: Number(p.matched) || 0,
    capped: p.matched >= p.capped_at,
    matches: p.matches.slice(0, 5),
  });
}

const NEWSLETTER_STATUSES = [
  "draft", "waiting_for_approval", "scheduled", "sending", "sent",
  "rejected", "expired", "cancelled", "unknown", "gone", "done",
];

/**
 * A newsletter answer (`card: "newsletter"`, schema 1), or null. All of it is
 * hostile input: wrong types read as empty, strings and lists are capped, and
 * only https links survive. An answer without an id or a known status is null.
 */
export function newsletterData(sc: unknown): NewsletterData | null {
  const obj = (v: unknown): Plain => (v && typeof v === "object" ? (v as Plain) : {});
  const p: Plain = neutralizeDeep(obj(sc));
  if (p.card !== "newsletter" || p.schema_version !== 1) return null;
  const s = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
  const num = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
  const list = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.slice(0, max) : []);
  const url = (v: unknown) => (typeof v === "string" && v.length <= 2000 && /^https:\/\//i.test(v) ? v : "");
  const unsub = p.kind === "unsubscribe";
  const id = s(unsub ? p.request_id : p.newsletter_id, 80);
  if ((!unsub && p.kind !== "newsletter") || !id || !NEWSLETTER_STATUSES.includes(p.status)) return null;
  const l = obj(p.list);
  const a = obj(p.approval);
  const t = obj(p.test);
  const c = obj(p.checks);
  const totals = obj(p.totals);
  const can = obj(p.can);
  const hosts = new Map<string, number>();
  for (const link of list(p.links, 100)) {
    // The real destination, from the address itself where it has a host.
    let host = "";
    try {
      host = new URL(String(link?.url)).hostname;
    } catch {
      /* not an address: the server's word for it */
    }
    host = s(host || link?.host, 80);
    if (host) hosts.set(host, (hosts.get(host) ?? 0) + 1);
  }
  const from = obj(p.from);
  const persons = list(p.people, 500);
  const blocking = list(p.problems, 20).filter((x) => x?.blocks === true);
  const nums: Array<[string, number]> = [];
  for (const [key, label] of [["delivered", "Delivered"], ["clicked", "Clicked"], ["unsubscribed", "Unsubscribed"], ["bounced", "Not delivered"]]) {
    const n = num(totals[key]);
    if (n !== null) nums.push([label, n]);
  }
  return {
    kind: unsub ? "unsubscribe" : "newsletter",
    id,
    status: p.status,
    sentToList: p.sent_to_list === true,
    say: s(p.say, 600),
    checkedAt: Date.parse(s(p.checked_at, 40)) || 0,
    platform: s(obj(p.platform).name, 40) || "your platform",
    account: s(p.account_name, 80),
    list: s(l.name, 100),
    part: s(l.part_name, 100),
    audienceUnknown: l.audience_unknown === true || blocking.some((x) => x.code === "list_unclear"),
    people: num(l.people),
    asked: num(l.people_when_asked),
    from: [s(from.name, 80), s(from.email, 120)].filter(Boolean).join(" · "),
    subject: s(p.subject),
    previewText: s(p.preview_text),
    // Blank lines would use up the clamped lines.
    excerpt: s(p.excerpt, 400).replace(/\n\s*\n/g, "\n"),
    facts: list(p.facts_to_check, 100).map((f) => {
      const text = s(f?.text, 60);
      const context = s(f?.context, 120);
      return text && `Review ${f.kind === "number" ? "number " : ""}“${text}”${context && context !== text ? ` in “${context}”` : ""}`;
    }).filter(Boolean),
    hosts: [...hosts].map(([host, n]) => ({ host, n })),
    checks: p.checks
      ? { unsubscribe: c.unsubscribe_link === true, address: c.postal_address === true, sender: typeof c.verified_sender === "boolean" ? c.verified_sender : null }
      : null,
    // Side by side: the card pairs a text with its code.
    problems: blocking.map((x) => s(x.text, 240)),
    problemCodes: blocking.map((x) => s(x.code, 40)),
    warnings: list(p.problems, 20).filter((x) => x?.blocks === false).map((x) => s(x.text, 240)).filter(Boolean).slice(0, 3),
    sendAt: s(p.send_at_label, 80),
    sentAt: s(p.sent_at_label, 80),
    test: s(t.to, 120) ? { to: s(t.to, 120), at: s(t.at_label, 60), current: t.current !== false } : null,
    reviewUrl: url(unsub ? p.review_url : a.review_url),
    expires: s(unsub ? p.expires_at_label : a.expires_at_label, 80),
    decided: s(a.decided_at_label, 80),
    note: s(a.note, 240),
    cancelUntil: s(p.cancel_until_label, 80),
    totals: p.totals ? { nums, asOf: s(totals.as_of_label, 60) } : null,
    editUrl: url(p.edit_url),
    viewUrl: url(p.view_url),
    can: {
      edit: typeof can.edit === "boolean" ? can.edit : null,
      test: can.test === true, approve: can.approve === true, cancel: can.cancel === true,
    },
    editBlockedBy: s(p.edit_blocked_by, 24),
    requestWithdrawn: p.request_withdrawn === true,
    removed: p.removed === true,
    removedCount: unsub ? num(p.removed_count) : null,
    notFoundCount: (unsub && num(p.not_found_count)) || 0,
    persons: unsub
      ? persons.slice(0, 5).map((x) => ({ name: s(x?.name, 80), email: s(x?.email, 120), quote: s(x?.quote, 300) }))
      : [],
    morePersons: unsub ? Math.max(0, persons.length - 5) : 0,
  };
}
