// ---------------------------------------------------------------------------
// Unattended scheduled triage ("Automations") - the engine.
//
// WHAT MAKES THIS DIFFERENT FROM EVERY OTHER PATH IN THE SERVER
// -------------------------------------------------------------
// Every other mailbox action originates in a live MCP conversation, with a
// model that just read the user's message and a client that can raise a
// confirmation prompt. This one runs on a cron, with nobody watching. Three
// consequences shape the whole file:
//
//   1. NO LLM IS IN THE LOOP, ANYWHERE. A rule is a stored NormalizedSearch
//      plus one tagged action from a closed set. Email content is MATCHED, never
//      INTERPRETED. `renderTriageTemplate` below is the only place message-derived
//      text enters an outgoing artifact, and it substitutes four whitelisted
//      placeholders and nothing else. There is no expression evaluation, and
//      message BODIES are never interpolated at all: a body is the single most
//      attacker-controlled field in the product, and an unattended runner that
//      copied one into a reply would be a prompt-injection amplifier with no
//      human between the injection and the send.
//
//   2. EVERY ACTION IS REVERSIBLE OR HUMAN-GATED. move / label / mark_read are
//      reversible and record `undo_state`. forward is ALWAYS written through
//      send_approvals, regardless of `inboxes.send_approval_required`, because
//      the inbox-level switch expresses "a human is watching this mailbox's
//      sends", which is exactly the assumption an unattended runner breaks.
//      draft_reply creates a draft and never sends it. DELETE IS NOT AN
//      AVAILABLE ACTION and is rejected at validation time, not merely absent.
//
//   3. RETRIES ARE ROUTINE, NOT EXCEPTIONAL. A cron-driven runner overlaps
//      itself, gets re-dispatched, and dies mid-run. `triage_seen_messages` is
//      the primitive that makes that safe: a message is CLAIMED before it is
//      acted on, so a second run cannot move the same mail twice.
//
// SHAPE OF THIS MODULE
// --------------------
// Dependencies are injected (`TriageDeps`) rather than imported, the same
// pattern as mcp-app-bulk.ts and mcp-app-approvals.ts. That is not ceremony:
// the provider seams live in index.ts, and injecting them means (a) this file
// is unit-testable without a Supabase client or a mailbox, and (b) the runner
// physically cannot become a second way to move or send mail, because it has no
// provider code of its own.
//
// Related: supabase/migrations/20260819170000_create_triage_automations.sql
// (the tables and the reasoning behind each column),
// 20260819190000_schedule_triage_dispatch.sql (the cron that drives this).
// ---------------------------------------------------------------------------

import { neutralizeMaybe, neutralizeText } from "./text-safety.ts";
import { isForbiddenMoveDestination } from "./triage-forbidden-destinations.ts";
// The SAME date predicate the tool schema enforces, imported rather than
// re-expressed. A stored rule must not be allowed to hold a date shape an
// interactive search would have refused: see the note in validateTriageFilter.
// `unappliedSearchFields` and its wording helpers come from the same module for
// the same reason: a stored rule must not be allowed to hold a criterion the
// interactive search would have refused, and the list of criteria a provider
// cannot honour has to be read from the translator that drops them rather than
// restated here. See the incident note at the bottom of search-translate.ts.
import {
  buildUnappliedSearchNote,
  isIsoDateOrDateTime,
  type NormalizedSearch,
  SEARCH_DIALECT_LABELS,
  searchDialectFor,
  unappliedSearchFields,
} from "./search-translate.ts";
// Pure naming rules, no provider code: what a label is called on each provider
// and which of those names are legal. See the note on `applyAction` above about
// why the runner owns no provider code of its own.
import { labelTargetFor } from "./label-target.ts";
// Pure classification, no provider code either: turns a thrown provider error
// into one of a finite set of reasons. Imported for the same reason
// labelTargetFor is, so the runner and the interactive tools cannot drift into
// two different accounts of what went wrong.
import { classifyProviderError, isTemporaryServerRefusal, providerErrorLogCode } from "./provider-error.ts";
import { RULE_FORWARD_APPROVAL_TTL_MS } from "./mcp-app-approvals.ts";
import type { RuleQuota } from "./automation-worker.ts";

// ---------------------------------------------------------------------------
// Budgets and constants
// ---------------------------------------------------------------------------

/**
 * Rules claimed per invocation. pg_cron re-invokes every minute, and the
 * shortest cadence on the ladder is 15 minutes, so a backlog drains long before
 * any rule can miss its next slot. Small on purpose: one invocation holding
 * leases on hundreds of rules is one crash away from a large stale-lease sweep.
 */
export const MAX_RULES_PER_INVOCATION = 20;

/** The enable result's `first_run`: next_run_at there is "due now", not a finished run. */
export const ENABLE_FIRST_RUN_NOTE =
  "Due now: the first run starts within about a minute. next_run_at is when it became due; automation_read runs shows each run once it happens.";

/**
 * How many /triage-dispatch invocations pg_cron may fire in the same minute.
 * Keep in step with c_max_requests in public.dispatch_triage_rules().
 *
 * One invocation is time-bound, not count-bound: at about 2 seconds a rule it
 * gets through ten to twenty inside TRIAGE_TIME_BUDGET_MS. Measured 2026-12-22,
 * the enabled rules need about 207 seconds of run time every minute; four
 * invocations had 160 and ran at half the asked rate. More invocations, not a
 * longer budget or parallel rules inside one, because the CPU limit is per
 * worker.
 */
export const TRIAGE_DISPATCH_FANOUT = 12;

/**
 * Scheduled runs that may be in flight against one mail host, across every
 * invocation. Four is what the old fan-out of four allowed, so raising the
 * fan-out opens no more parallel connections to any provider than before. A
 * single mailbox still gets one run at a time.
 */
export const TRIAGE_MAX_RUNS_PER_HOST = 4;

/**
 * Hard wall-clock budget. The Edge Function has its own execution ceiling, and
 * being killed mid-rule is precisely the situation that produces a stale lease
 * and a fail-forward run. Returning cleanly at 40 seconds trades a little
 * throughput for never being the cause of that.
 */
export const TRIAGE_TIME_BUDGET_MS = 40_000;

/**
 * A lease older than this belongs to an invocation that died.
 *
 * The reclaim RELEASES the lease but marks the open run `failed`; it never
 * re-runs it. This is the settled rule across the whole system: a stale
 * 'sending' scheduled_send becomes 'error' rather than being re-sent, and a
 * stuck 'executing' bulk_plan is likewise failed forward. The reasoning is the
 * same every time: a partially applied run may already have moved half the
 * matched mail, and the ledger only protects the messages it got to. Re-running
 * would be safe for those and wrong for anything the crash interrupted between
 * the provider call and the ledger write.
 *
 * THREE MINUTES, NOT TEN (2026-12-24). A worker that runs out of CPU takes every
 * run in it down at once, about 60 times a day, and until its lease is reclaimed
 * each one keeps its mailbox shut. At ten minutes, a mailbox with ninety
 * 15-minute rules needed an hour to catch up again. An invocation stops starting
 * work at 40 seconds; of 2.6 million scheduled runs in the five weeks before
 * this, two outlived three minutes, and the ledger covers those.
 */
export const TRIAGE_STALE_LEASE_MS = 3 * 60 * 1000;

/** The cadence ladder. A free integer invites a 1-minute rule that rate-limits a provider. */
export const TRIAGE_INTERVALS = [15, 30, 60, 180, 360, 720, 1440] as const;

/** Per-run blast radius bounds, mirroring the CHECK on triage_rules. */
export const TRIAGE_MIN_MESSAGES_PER_RUN = 1;
export const TRIAGE_MAX_MESSAGES_PER_RUN = 200;

/** Template length cap. Matches the dashboard's editor limit. */
export const TRIAGE_MAX_TEMPLATE_CHARS = 5000;

/** Forward fan-out cap. An unattended rule is not a mailing list. */
export const TRIAGE_MAX_FORWARD_RECIPIENTS = 10;

/**
 * Cap on the optional introductory note a forward prepends.
 *
 * Much smaller than the draft_reply template cap. A note is a one-line
 * explanation for the person receiving the forward ("auto-forwarded invoice"),
 * not a composed message, and it is the only free text an automation puts in
 * front of mail leaving the account.
 */
export const TRIAGE_MAX_FORWARD_NOTE_CHARS = 500;

/**
 * The first search a run makes, in matches. A rule with a lower per-run limit
 * still looks this far, so a run usually learns what is below the limit without
 * a second search.
 */
export const TRIAGE_SCAN_FIRST_WINDOW = 25;

/** Each further search asks for this many times the last one. */
export const TRIAGE_SCAN_GROWTH = 4;

/**
 * The most matches one run looks through. A rule whose newest matches are all
 * handled and which has more than this may never reach what lies below them, and
 * is treated as caught up rather than rescanning the same mail on every run.
 */
export const TRIAGE_SCAN_MAX_MATCHES = 1600;

/** How long a run may spend looking, out of the invocation's TRIAGE_TIME_BUDGET_MS. */
export const TRIAGE_SCAN_BUDGET_MS = 15_000;

/**
 * Stamped on every forward a rule sends, and looked for before a rule forwards.
 *
 * NOT the "Fwd:" subject prefix, which a person forwarding an invoice also
 * writes. Two mailboxes whose rules forward to each other would otherwise pass
 * one message back and forth, one approval at a time. A header survives delivery
 * as it is, and a person forwarding the message on by hand starts a new message
 * without it, so only our own forward is refused.
 */
export const RULE_FORWARD_HEADER = "X-MCPEmails-Rule-Forward";

/** Consecutive failed runs before the rule disables itself. */
export const TRIAGE_MAX_CONSECUTIVE_FAILURES = 5;

/** `subject_redacted` / `sender_redacted` truncation, matching the column comments. */
export const TRIAGE_REDACTED_MAX_CHARS = 120;

/**
 * The operation names an automation writes to `activity_log` and `action_usage`.
 *
 * Distinct from the interactive tool names on purpose: an automated move and a
 * user-driven move are the same mailbox effect but very different facts about
 * the account, and an operator reading the audit log should not have to infer
 * which happened. index.ts adds these to BILLABLE_TOOL_NAMES, which closes the
 * standing hole where the /dispatch path wrote no audit rows at all.
 */
export const TRIAGE_OPERATION_NAMES = [
  "triage_move",
  "triage_label",
  "triage_mark_read",
  "triage_forward",
  "triage_draft_reply",
] as const;

export type TriageOperationName = typeof TRIAGE_OPERATION_NAMES[number];

// ---------------------------------------------------------------------------
// The action shapes
// ---------------------------------------------------------------------------

export type TriageAction =
  | { type: "move"; folder: string }
  | { type: "label"; label: string }
  | { type: "mark_read" }
  | { type: "forward"; to: string[]; note?: string }
  | { type: "draft_reply"; template: string };

export type TriageActionType = TriageAction["type"];

/** The closed set. Adding to it is a deliberate act, not a shape inference. */
export const TRIAGE_ACTION_TYPES: TriageActionType[] = [
  "move",
  "label",
  "mark_read",
  "forward",
  "draft_reply",
];

/**
 * Action names that MUST be refused, spelled out rather than left to fall
 * through the whitelist.
 *
 * A whitelist alone already rejects them. This list exists so the refusal is a
 * NAMED, TESTED behaviour with an error the user can understand, instead of a
 * generic "unknown action type". Deletion is the one mailbox operation with no
 * undo and no approval gate that could make it safe unattended, so the product
 * commitment is that Automations cannot delete mail. A future contributor
 * adding "delete" to TRIAGE_ACTION_TYPES has to delete this list first, which is
 * the point.
 */
export const TRIAGE_FORBIDDEN_ACTION_TYPES = [
  "delete",
  "delete_batch",
  "trash",
  "remove",
  "purge",
  "expunge",
  "destroy",
  "permanent_delete",
  "search_and_delete",
  "empty_trash",
  // Kept in step with DELETE_SHAPED in apps/web/src/lib/automations/rules.ts.
  "erase",
];

// Move destinations refused because moving mail there is deletion wearing a
// different hat. Derived from IMAP_ALIAS_ALTERNATE_NAMES so every language the
// folder resolver knows is refused too; see triage-forbidden-destinations.ts.
export { TRIAGE_FORBIDDEN_MOVE_DESTINATIONS } from "./triage-forbidden-destinations.ts";

/** The scope a key must hold for each action, identical to the interactive tool. */
export const TRIAGE_ACTION_SCOPES: Record<TriageActionType, string> = {
  move: "manage:folders",
  label: "manage:folders",
  mark_read: "manage:folders",
  // forward stops at an approval row and never transmits from here, but the key
  // must still hold send:email: the approval, once a human accepts it, becomes a
  // real send, and a key that could not have sent must not be able to queue one.
  forward: "send:email",
  draft_reply: "manage:drafts",
};

/**
 * The extra scope an automation create/update call needs for the RULE action
 * it carries, or null when it carries none this table knows.
 *
 * Read by the tools/call scope gate (index.ts) BEFORE dispatch, so a missing
 * rule-action scope is refused through the same insufficient-scope path as any
 * other: an HTTP 403 step-up for Claude, a relink-triggering result for
 * ChatGPT. Refused only inside runAutomationTool (below, `scope_denied`), it
 * came back as an ordinary tool error that no client can step up from, so a
 * user who relinked for manage:automations still could not create a
 * move-to-folder rule (2026-09-25). The in-handler check stays as the
 * backstop.
 *
 * Accepts both spellings: `rule_action` (the consolidated `automation` tool)
 * and an object-valued `action` (the legacy automation_create tool).
 */
export function automationRuleActionScope(rawArgs: unknown): string | null {
  if (rawArgs === null || typeof rawArgs !== "object" || Array.isArray(rawArgs)) return null;
  const args = rawArgs as Record<string, unknown>;
  const ruleAction = args["rule_action"] !== undefined
    ? args["rule_action"]
    : (args["action"] !== null && typeof args["action"] === "object" ? args["action"] : undefined);
  if (ruleAction === null || typeof ruleAction !== "object" || Array.isArray(ruleAction)) return null;
  const rawType = (ruleAction as Record<string, unknown>)["type"];
  if (typeof rawType !== "string") return null;
  // Normalised the way validateTriageAction normalises it, or `{type:"Move"}`
  // slips past this gate and meets the in-handler refusal no client can
  // recover from by re-linking.
  const type = rawType.trim().toLowerCase();
  if (!Object.hasOwn(TRIAGE_ACTION_SCOPES, type)) return null;
  return TRIAGE_ACTION_SCOPES[type as TriageActionType];
}

/** Which audit/meter operation name each action writes. */
export const TRIAGE_ACTION_OPERATIONS: Record<TriageActionType, TriageOperationName> = {
  move: "triage_move",
  label: "triage_label",
  mark_read: "triage_mark_read",
  forward: "triage_forward",
  draft_reply: "triage_draft_reply",
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export type TriageValidation<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

function fail<T>(error: string): TriageValidation<T> {
  return { ok: false, error };
}

/** RFC-shaped enough to catch typos without rejecting legitimate addresses. */
const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/**
 * The NormalizedSearch fields a stored filter may carry.
 *
 * `raw` is NOT one of them, and the omission is the point. It is a
 * provider-native query string passed through verbatim, i.e. a second dialect
 * nothing here validates, which is a defensible trade for an interactive call a
 * human just typed and a much worse one for a query that re-executes unattended
 * every fifteen minutes for months with no model and no reviewer in the loop.
 * Two consequences, both concrete rather than theoretical:
 *
 *   - it walks straight through the "at least one criterion" guard below.
 *     `{raw: "ALL"}` counts as a criterion and `toImapSearch` turns it into the
 *     RFC 3501 key ALL, i.e. the entire mailbox, which is precisely the rule
 *     that guard exists to refuse;
 *   - nothing on this path can tell a working query from a broken one, so a
 *     typo in the dialect is a rule that fails every run for months, and a
 *     correct one can express selections (HEADER, OR, UID ranges) that a person
 *     reading the stored filter in the dashboard would not recognise as the
 *     reach they are approving.
 *
 * The list was written WITH `raw` in it (8a52f8c, 2026-08-19) while the
 * automation tool schemas in index.ts and the error message below both said the
 * opposite in the same commit. The schemas are the intent, this list was the
 * leak, and it was closed on 2026-09-15 after checking production first: 312
 * stored rules across 17 workspaces, not one of them carrying a `raw` key, and
 * the dashboard form never offered the field at all, so nothing already saved
 * is invalidated. (Same precedent as the date tightening below.)
 *
 * Kept in step with FILTER_STRING_FIELDS in
 * apps/web/src/lib/automations/rules.ts, which validates the same rows on the
 * dashboard's write path: a field one side accepts and the other refuses is a
 * rule that saves cleanly and then silently never runs. Both directions are
 * pinned, by automation-filter-fields.test.ts here (the allow-list against what
 * the tool schemas advertise) and by rules.test.ts there (the two copies
 * against each other).
 *
 * Exported for those tests, and for nothing else.
 */
export const ALLOWED_FILTER_STRING_FIELDS = ["from", "to", "cc", "subject", "body", "text"] as const;
export const ALLOWED_FILTER_BOOL_FIELDS = ["unread", "has_attachment", "flagged"] as const;
export const ALLOWED_FILTER_DATE_FIELDS = ["since", "before"] as const;

/** Longest a single filter term may be. Long enough for a real subject line. */
const MAX_FILTER_TERM_CHARS = 500;

/**
 * Validates a stored filter as a NormalizedSearch.
 *
 * A filter that matches everything is refused: an empty filter on a 15-minute
 * cadence is a rule that will move the entire mailbox, and it is far more
 * likely to be a mistake than an intent.
 */
export function validateTriageFilter(raw: unknown): TriageValidation<NormalizedSearch> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return fail("filter must be an object of search criteria.");
  }
  const input = raw as Record<string, unknown>;
  const out: NormalizedSearch = {};
  let criteria = 0;

  for (const key of Object.keys(input)) {
    const known =
      (ALLOWED_FILTER_STRING_FIELDS as readonly string[]).includes(key) ||
      (ALLOWED_FILTER_BOOL_FIELDS as readonly string[]).includes(key) ||
      (ALLOWED_FILTER_DATE_FIELDS as readonly string[]).includes(key);
    if (!known) {
      const allowed = [
        ...ALLOWED_FILTER_STRING_FIELDS,
        ...ALLOWED_FILTER_BOOL_FIELDS,
        ...ALLOWED_FILTER_DATE_FIELDS,
      ].join(", ");
      // `raw` gets its own sentence rather than falling through to "unsupported
      // field". It is the one refusal a caller has reason to read as a bug:
      // email_search accepts `raw`, so a model that has just used it there will
      // reach for it here, and an error that only lists the alternatives does
      // not tell it that the refusal is deliberate. Saying why is also what
      // stops the next person from "fixing" it by widening the list above.
      if (key === "raw") {
        return fail(
          "filter: provider-native 'raw' queries are not accepted for automations. " +
            "A rule re-executes unattended for months, and a raw string is a second " +
            "dialect nothing validates, so it has to be expressed with the structured " +
            `fields instead. Allowed: ${allowed}.`,
        );
      }
      return fail(
        `filter: unsupported field '${neutralizeText(String(key)).slice(0, 40)}'. ` +
          `Allowed: ${allowed}. ` +
          "Provider-native 'raw' queries are not accepted for automations.",
      );
    }
  }

  for (const key of ALLOWED_FILTER_STRING_FIELDS) {
    const value = input[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string") return fail(`filter.${key} must be a string.`);
    const trimmed = neutralizeText(value).trim();
    if (!trimmed) continue;
    if (trimmed.length > MAX_FILTER_TERM_CHARS) {
      return fail(`filter.${key} must be at most ${MAX_FILTER_TERM_CHARS} characters.`);
    }
    (out as Record<string, unknown>)[key] = trimmed;
    criteria++;
  }

  for (const key of ALLOWED_FILTER_BOOL_FIELDS) {
    const value = input[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== "boolean") return fail(`filter.${key} must be a boolean.`);
    (out as Record<string, unknown>)[key] = value;
    criteria++;
  }

  for (const key of ALLOWED_FILTER_DATE_FIELDS) {
    const value = input[key];
    if (value === undefined || value === null) continue;
    // `isIsoDateOrDateTime`, not a bare `Date.parse`. Two things go wrong with
    // the looser check, and both are worse here than in an interactive call:
    //   - `Date.parse` accepts prose such as "June 1 2026", which the tool
    //     schema refuses, so a stored rule could hold a window the interactive
    //     surface would never have let a caller write.
    //   - a zone-less date-time falls through to `new Date`, which reads it in
    //     the HOST's zone. A rule is re-validated and re-run on a cron in
    //     whichever region the edge function boots in, so the same rule could
    //     select a different day's mail from one run to the next.
    // Verified against prod before tightening: no stored rule uses `since` or
    // `before` at all, so nothing already saved is invalidated by this.
    if (typeof value !== "string" || !isIsoDateOrDateTime(value)) {
      return fail(
        `filter.${key} must be an ISO 8601 date or datetime, for example ` +
          "2026-08-25 or 2026-08-25T09:00:00Z.",
      );
    }
    (out as Record<string, unknown>)[key] = value.trim();
    criteria++;
  }

  if (criteria === 0) {
    return fail(
      "filter must contain at least one criterion. An empty filter matches every " +
        "message in the mailbox, which is never what an unattended rule should do.",
    );
  }
  return { ok: true, value: out };
}

/**
 * Validates a stored action.
 *
 * Refuses delete-shaped actions by name BEFORE the whitelist check, so the
 * error explains the product rule rather than reading as an unrecognised value.
 */
export function validateTriageAction(raw: unknown): TriageValidation<TriageAction> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return fail("action must be an object with a 'type'.");
  }
  const input = raw as Record<string, unknown>;
  const type = typeof input["type"] === "string" ? input["type"].trim().toLowerCase() : "";
  if (!type) return fail("action.type is required.");

  if (TRIAGE_FORBIDDEN_ACTION_TYPES.includes(type)) {
    return fail(
      `action.type '${type}' is not available to automations. Deleting mail is the ` +
        "one mailbox operation with neither an undo nor an approval gate, so an " +
        "unattended rule may not do it. Move matching mail to a folder instead and " +
        "delete it yourself once you have seen the run log.",
    );
  }

  switch (type) {
    case "move": {
      const folder = typeof input["folder"] === "string" ? neutralizeText(input["folder"]).trim() : "";
      if (!folder) return fail("action.folder is required for a move action.");
      if (folder.length > 200) return fail("action.folder must be at most 200 characters.");
      // See TRIAGE_FORBIDDEN_MOVE_DESTINATIONS: a move to trash is a delete on a timer.
      if (isForbiddenMoveDestination(folder)) {
        return fail(
          `action.folder '${folder}' is not available to automations. Every provider ` +
            "empties its trash on a timer, so moving mail there " +
            "unattended is a delete with a delayed fuse, and automations do not delete " +
            "mail. Move it to a folder you own and review it there.",
        );
      }
      return { ok: true, value: { type: "move", folder } };
    }
    case "label": {
      const label = typeof input["label"] === "string" ? neutralizeText(input["label"]).trim() : "";
      if (!label) return fail("action.label is required for a label action.");
      if (label.length > 200) return fail("action.label must be at most 200 characters.");
      return { ok: true, value: { type: "label", label } };
    }
    case "mark_read":
      return { ok: true, value: { type: "mark_read" } };
    case "forward": {
      const rawTo = input["to"];
      if (!Array.isArray(rawTo)) return fail("action.to must be an array of email addresses.");
      const to = rawTo
        .filter((v): v is string => typeof v === "string")
        .map((v) => neutralizeText(v).trim())
        .filter((v) => v.length > 0);
      if (to.length === 0) return fail("action.to must contain at least one recipient.");
      if (to.length > TRIAGE_MAX_FORWARD_RECIPIENTS) {
        return fail(
          `action.to may contain at most ${TRIAGE_MAX_FORWARD_RECIPIENTS} recipients. ` +
            "An automation is not a mailing list.",
        );
      }
      const bad = to.find((address) => !EMAIL_RE.test(address));
      if (bad) return fail(`action.to contains an invalid email address: ${bad.slice(0, 80)}`);
      const noteRaw = input["note"];
      if (noteRaw !== undefined && noteRaw !== null && typeof noteRaw !== "string") {
        return fail("action.note must be a string when present.");
      }
      const note = typeof noteRaw === "string" ? neutralizeText(noteRaw) : undefined;
      if (note && note.length > TRIAGE_MAX_FORWARD_NOTE_CHARS) {
        return fail(`action.note must be at most ${TRIAGE_MAX_FORWARD_NOTE_CHARS} characters.`);
      }
      return { ok: true, value: note ? { type: "forward", to, note } : { type: "forward", to } };
    }
    case "draft_reply": {
      const template = typeof input["template"] === "string" ? neutralizeText(input["template"]) : "";
      if (!template.trim()) return fail("action.template is required for a draft_reply action.");
      if (template.length > TRIAGE_MAX_TEMPLATE_CHARS) {
        return fail(`action.template must be at most ${TRIAGE_MAX_TEMPLATE_CHARS} characters.`);
      }
      return { ok: true, value: { type: "draft_reply", template } };
    }
    default:
      return fail(
        `action.type '${neutralizeText(type).slice(0, 40)}' is not recognised. ` +
          `Available: ${TRIAGE_ACTION_TYPES.join(", ")}.`,
      );
  }
}

export function validateTriageInterval(raw: unknown): TriageValidation<number> {
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(value) || !(TRIAGE_INTERVALS as readonly number[]).includes(value)) {
    return fail(`interval_minutes must be one of: ${TRIAGE_INTERVALS.join(", ")}.`);
  }
  return { ok: true, value };
}

export function validateTriageMaxMessages(raw: unknown): TriageValidation<number> {
  const value = typeof raw === "number" ? raw : Number(raw);
  if (
    !Number.isInteger(value) ||
    value < TRIAGE_MIN_MESSAGES_PER_RUN ||
    value > TRIAGE_MAX_MESSAGES_PER_RUN
  ) {
    return fail(
      `max_messages_per_run must be an integer between ${TRIAGE_MIN_MESSAGES_PER_RUN} ` +
        `and ${TRIAGE_MAX_MESSAGES_PER_RUN}.`,
    );
  }
  return { ok: true, value };
}

export function validateTriageName(raw: unknown): TriageValidation<string> {
  const name = typeof raw === "string" ? neutralizeText(raw).trim() : "";
  if (!name) return fail("name is required.");
  if (name.length > 80) return fail("name must be at most 80 characters.");
  return { ok: true, value: name };
}

// ---------------------------------------------------------------------------
// Template rendering
// ---------------------------------------------------------------------------

/**
 * The complete set of substitutable values. There is no other input.
 *
 * Note what is ABSENT: the message body, the preview, the snippet, the
 * recipient list, attachment names. `draft_reply` composes an outgoing artifact,
 * and an unattended composer that interpolated a body would let anyone who can
 * email the user write arbitrary text into a draft that sits in their Drafts
 * folder looking like something they wrote. `renderTriageTemplate` cannot reach
 * a body because it is never handed one.
 */
export interface TriageTemplateContext {
  sender_name: string;
  sender_email: string;
  subject: string;
  date: string;
}

export const TRIAGE_TEMPLATE_PLACEHOLDERS: (keyof TriageTemplateContext)[] = [
  "sender_name",
  "sender_email",
  "subject",
  "date",
];

/** HTML-escape. Drafts may be rendered as HTML by the provider's own composer. */
export function escapeTriageHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Substitutes the four whitelisted placeholders and nothing else.
 *
 * Everything else in the template is LITERAL TEXT. There is no expression
 * language, no nesting, no function calls, no property access, and no way to
 * reach a value that is not on `TriageTemplateContext`. An unknown placeholder
 * such as `{{body}}` or `{{message.body}}` is left exactly as written, which is
 * both the safe behaviour and a visible one: the author sees their typo in the
 * draft rather than getting silent emptiness.
 *
 * Substitution is single-pass. A value that itself contains `{{subject}}` (an
 * attacker can control the subject line) is NOT re-scanned, so a crafted subject
 * cannot smuggle a second substitution round.
 */
export function renderTriageTemplate(
  template: string,
  context: TriageTemplateContext,
): string {
  return template.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g, (whole, name: string) => {
    if (!TRIAGE_TEMPLATE_PLACEHOLDERS.includes(name as keyof TriageTemplateContext)) {
      // Deliberately returns the original token, not "". See the note above.
      return whole;
    }
    const value = context[name as keyof TriageTemplateContext] ?? "";
    return escapeTriageHtml(neutralizeText(String(value)));
  });
}

/** `subject_redacted` / `sender_redacted`: neutralized, then truncated. */
export function redactForRunLog(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const clean = neutralizeMaybe(value).trim();
  if (!clean) return null;
  return clean.length > TRIAGE_REDACTED_MAX_CHARS
    ? clean.slice(0, TRIAGE_REDACTED_MAX_CHARS - 1) + "…"
    : clean;
}

/** Provider error text reduced to one operator-facing sentence, never content. */
export function redactErrorDetail(value: unknown): string {
  const text = value instanceof Error ? value.message : String(value ?? "");
  return neutralizeText(text).replace(/\s+/g, " ").trim().slice(0, 1000);
}

// ---------------------------------------------------------------------------
// Injected dependencies
// ---------------------------------------------------------------------------

/** The rule row the dispatcher works with. Mirrors `triage_rules`. */
export interface TriageRuleRow {
  id: string;
  workspace_id: string;
  inbox_id: string;
  api_key_id: string;
  name: string;
  enabled: boolean;
  filter: unknown;
  action: unknown;
  interval_minutes: number;
  max_messages_per_run: number;
  next_run_at: string | null;
  running_since: string | null;
  consecutive_failures: number;
  /**
   * A plan-limit pause (migration 20260912200000). 'plan_limit' is the only
   * reason; `paused_until` is the allowance period's end. Distinct from
   * `disabled_reason`, which is terminal: a paused rule stays enabled and the
   * dispatcher picks it up again by itself once `paused_until` has passed.
   * Optional on the type so a caller projecting the pre-pause columns still
   * type-checks; the dispatcher reads them through the claim's predicate,
   * never off the row.
   */
  paused_reason?: string | null;
  paused_until?: string | null;
  /**
   * Whether the rule acts on mail from before `active_from`. False is the
   * default for new rules. Absent counts as true, the behaviour of a rule that
   * predates this.
   */
  include_past_mail?: boolean;
  /** When it was first turned on. Stamped by a database trigger. */
  active_from?: string | null;
  /** See the column comment in migration 20261031210000. */
  deep_scan_floor?: string | null;
  /** See the column comment in migration 20261031210000. */
  scan_drained_at?: string | null;
}

/** The authority a run acts with. Projected from `api_keys`. */
export interface TriageApiKey {
  id: string;
  workspace_id: string;
  name: string;
  scopes: string[];
  inbox_ids: string[] | null;
  expires_at: string | null;
  deleted_at: string | null;
}

/**
 * The OAuth grant standing behind a pinned `api_keys` row, when one does.
 *
 * WHY THIS TYPE EXISTS AT ALL. An `api_keys` row means two different things
 * depending on how it was made, and automations were broken by the difference:
 *
 *   - A key minted in the dashboard is a bearer credential the user created,
 *     with an expiry the user chose. `expires_at` is the END OF ITS AUTHORITY.
 *   - A key minted by the OAuth connector flow (apps/web/app/api/oauth/token)
 *     is the durable identity of one connection, and `expires_at` is one hour
 *     out. The refresh grant does not insert a new row: it UPDATES this one in
 *     place with a new hash and a new hour. So `expires_at` on an OAuth-backed
 *     key is the freshness of the current ACCESS TOKEN, not the lifetime of the
 *     authorization. The authorization lives in `oauth_refresh_tokens`, on a
 *     sliding 180-day window that an active connection keeps pushing out.
 *
 * Interactive traffic never noticed, because a client refreshes immediately
 * before it calls. A cron did notice: it ran an hour or a day after the user's
 * last Claude session, saw `expires_at` in the past, and called a perfectly
 * live connection expired. That is what this type lets `checkTriageAuthority`
 * tell apart, and it is the ONLY thing it relaxes: scopes, the inbox allowlist
 * and `deleted_at` are still read from the live key row on every single run.
 */
export interface TriageKeyGrant {
  /**
   * True when at least one unrevoked, unexpired refresh token points at this
   * key: the connection is alive and its access token is merely between
   * refreshes. False means the grant itself ended (the user disconnected the
   * connector, or the chain finally aged out), which is a real revocation and
   * must still stop the rule.
   */
  live: boolean;
  /** Furthest-out expiry among the live chains. Null when none is live. */
  expires_at: string | null;
}

/** The inbox, opaque to this module beyond identity. */
export interface TriageInbox {
  id: string;
  workspace_id: string;
  email_address: string;
  provider: string;
}

/** One search hit, projected to only what the runner may see. */
export interface TriageMatch {
  id: string;
  subject: string;
  from_name: string;
  from_email: string;
  date: string;
  folder?: string;
  /**
   * When the mailbox received it, where that differs from `date`: on IMAP `date`
   * is the sender's Date header, and this is INTERNALDATE. Gmail and Outlook
   * already report arrival in `date` and leave this out.
   */
  received_at?: string | null;
  /** Carries {@link RULE_FORWARD_HEADER}. Undefined means not looked at yet. */
  own_rule_forward?: boolean;
}

/** What a search needs to fetch beyond the summary. Both cost one more IMAP FETCH. */
export interface TriageSearchOptions {
  /** Only dry runs may surface an incomplete scan. Scheduled runs must fail. */
  onIncompletePreview?: (note: string) => void;
  /** Set `received_at`. */
  arrival?: boolean;
  /** Set `own_rule_forward` where the provider can answer in the same pass. */
  ownForwardHeader?: boolean;
}

/** What a provider action reports back. */
export interface TriageActionOutcome {
  ok: boolean;
  error_code?: string | null;
  /** Ids and source location needed to reverse the action. Encrypted before storage. */
  undo?: Record<string, unknown> | null;
  /** Set by `forward`: the approval a human must decide. */
  approval_id?: string | null;
  detail?: Record<string, unknown>;
}

/**
 * The narrow storage interface.
 *
 * Explicit methods rather than a PostgREST-style chainable client, because the
 * dedupe claim and the lease CAS are the two operations whose exact semantics
 * this feature depends on, and a test that has to mock a fluent builder is a
 * test that proves the mock works. index.ts supplies the real implementation.
 */
export interface TriageStore {
  /** Rules whose lease is older than the cutoff. Global, as befits a cron sweep. */
  listStaleLeases(cutoffIso: string): Promise<{ id: string }[]>;
  /** Release a stale lease and fail its open run. Never re-queues the run. */
  /**
   * Both writes are conditioned on the cutoff, so a reclaim that loses a race
   * is a no-op. Several invocations can sweep at once: if one releases a stale
   * lease and another claims the rule afresh, a third still holding the stale
   * listing must not fail that new run or drop its lease.
   */
  reclaimStaleLease(ruleId: string, nowIso: string, cutoffIso: string): Promise<void>;
  /**
   * Claim the next due rule and return it, or null when nothing may run now.
   *
   * One atomic call (public.claim_due_triage_rule): enabled, undeleted,
   * unpaused, unleased and due; no other rule on its mailbox running; its
   * mailbox not refused in the last five minutes; fewer than
   * TRIAGE_MAX_RUNS_PER_HOST running against its mail host. Oldest first,
   * except that `preferInboxId`, the mailbox this caller just finished, goes
   * first while it has due rules.
   */
  claimNextRule(preferInboxId: string | null): Promise<TriageRuleRow | null>;
  /**
   * Release the lease and write the post-run scheduling state.
   *
   * `last_run_at` is optional because a plan-limit pause releases a rule that
   * did NOT run, and "last run" must keep meaning the last time it did.
   * `paused_reason` / `paused_until` write the pause; the dispatcher's claim
   * clears them once `paused_until` has passed, so nothing here ever needs to
   * write them back to null.
   */
  releaseRule(
    ruleId: string,
    update: {
      next_run_at: string;
      last_run_at?: string;
      consecutive_failures: number;
      enabled?: boolean;
      disabled_reason?: string | null;
      paused_reason?: string | null;
      paused_until?: string | null;
      /** Omitted leaves it as it is. */
      scan_drained_at?: string | null;
    },
  ): Promise<void>;
  createRun(input: {
    rule_id: string;
    workspace_id: string;
    trigger: "schedule" | "manual";
  }): Promise<string | null>;
  finishRun(
    runId: string | null,
    update: {
      status: "completed" | "completed_with_errors" | "failed" | "skipped";
      duration_ms: number;
      matched: number;
      processed: number;
      succeeded: number;
      failed: number;
      skipped: number;
      /** Forwards held for approval. Not in `succeeded`: nothing has happened yet. */
      queued?: number;
      error_code?: string | null;
      error_detail?: string | null;
    },
  ): Promise<void>;
  /**
   * `INSERT ... ON CONFLICT DO NOTHING` against `triage_seen_messages`.
   *
   * Returns TRUE only when this call inserted the row, i.e. only when this run
   * is the first to claim the message. A false return means another run (or an
   * earlier pass of this one) already handled it, and the caller MUST NOT act.
   * This single boolean is what stops a re-dispatched run from moving the same
   * mail twice, which is the most damaging failure this feature could have.
   */
  claimMessage(ruleId: string, digest: string): Promise<boolean>;
  /**
   * Which of these digests the ledger already holds for this rule. A read, used
   * to look past handled mail without logging it; `claimMessage` stays what
   * decides. Optional: without it every match reaches the claim, which still
   * refuses a duplicate.
   */
  seenDigests?(ruleId: string, digests: readonly string[]): Promise<Set<string>>;
  writeRunItem(input: {
    run_id: string | null;
    rule_id: string;
    message_digest: string;
    subject_redacted: string | null;
    sender_redacted: string | null;
    outcome: "applied" | "queued_for_approval" | "failed" | "skipped_duplicate" | "skipped_loop";
    detail: Record<string, unknown>;
    undo_state: Record<string, unknown> | null;
  }): Promise<void>;
  loadApiKey(apiKeyId: string): Promise<TriageApiKey | null>;
  /**
   * The OAuth grant behind a key, or null when no OAuth chain references it.
   *
   * Optional so a caller that does not implement it degrades to the old, strict
   * reading of `expires_at` rather than to a permissive one: a missing
   * implementation makes an expired key fail, never pass. index.ts supplies the
   * real query. It is asked ONLY when the key already looks expired, so the
   * common path (a key refreshed minutes ago) costs nothing.
   */
  loadKeyGrant?(apiKeyId: string): Promise<TriageKeyGrant | null>;
  loadInbox(inboxId: string): Promise<TriageInbox | null>;
}

/**
 * What the allowance said when it said no.
 *
 * Everything an unattended rule needs to pause itself honestly: when the pause
 * lifts (the allowance period's end, so the rule resumes on the 1st with no
 * manual action) and the numbers for the notice. Produced by index.ts from the
 * `workspace_action_allowance()` row; the engine never computes any of it.
 */
export interface TriagePlanLimit {
  /** ISO. When the pause lifts. Written to `triage_rules.paused_until`. */
  paused_until: string;
  /** ISO. The allowance period the numbers below are about. */
  period_start: string;
  used: number;
  cap: number;
}

/** Answer to "may this rule run at all right now?", asked before the mailbox is opened. */
export type TriageAllowanceCheck =
  | { allowed: true }
  | { allowed: false; limit: TriagePlanLimit };

/**
 * Answer to "may this ONE action be taken?", asked before the message is
 * claimed. `reservation_id` is null when the workspace is not metered (exempt,
 * in its first week, or the reservation subsystem failed open); the engine
 * treats it as an opaque token and hands it back through `meter` (action
 * taken) or `releaseReservation` (action not taken).
 */
export type TriageActionReservation =
  | { allowed: true; reservation_id: string | null }
  | { allowed: false; limit: TriagePlanLimit };

/**
 * The run's shared provider connection, as the engine sees it: nothing at all.
 *
 * `unknown` rather than a union of provider session types, because the whole
 * point of the `TriageDeps` seam is that this module has no provider code and
 * cannot grow any. It opens one of these, hands it back to `resolveFolder` and
 * every `applyAction`, and closes it. It never looks inside.
 */
export type TriageProviderSession = unknown;

/** A resolved move destination, and whether the provider vouched for it. */
export interface TriageFolderTarget {
  /** The provider-native id or name to file mail into. */
  id: string;
  /**
   * True when `id` was matched against the provider's OWN folder listing, so
   * the folder is known to exist. False when it is a best-effort pass-through
   * of a name the listing did not contain — which is still worth attempting
   * (a provider id we could not enumerate is valid; Graph pages folders at
   * 100), but is not evidence the folder is there.
   */
  verified: boolean;
  /**
   * Set when the provider says the resolved folder IS its trash, even though
   * the rule's name for it passed validateTriageAction: an IMAP mailbox flagged
   * \\Trash under a name nobody listed ("Müll"). The run
   * refuses the move, for the reason TRIAGE_FORBIDDEN_MOVE_DESTINATIONS gives.
   */
  forbiddenRole?: "trash" | null;
}

export interface TriageDeps {
  store: TriageStore;
  /** Rules this worker may still start. Absent means no limit (automation-worker.ts). */
  workerQuota?: RuleQuota;
  /** HMAC-SHA256(ENCRYPTION_KEY, provider_message_id). Keyed and one-way. */
  digest(providerMessageId: string): Promise<string>;
  /** AES-256-GCM, the same helper scheduled_sends.payload uses. */
  encrypt(plaintext: string): Promise<string>;
  /** Run a stored NormalizedSearch through the interactive search path, newest first. */
  search(
    inbox: TriageInbox,
    filter: NormalizedSearch,
    limit: number,
    options?: TriageSearchOptions,
  ): Promise<TriageMatch[]>;
  /**
   * Does this message carry {@link RULE_FORWARD_HEADER}? Asked before a forward
   * for a match whose search could not say (Gmail and Outlook: one request per
   * message, so only for the ones about to be queued). Optional, and a throw
   * leaves the message for the next run: an unknown answer does not queue it.
   */
  isOwnRuleForward?(inbox: TriageInbox, match: TriageMatch): Promise<boolean>;
  /** Resolve a folder/label name to a provider-native id. */
  resolveFolder(
    inbox: TriageInbox,
    nameOrId: string,
    session: TriageProviderSession,
    /** The rule's key's scopes: without delete:email the Trash check is the full one. */
    scopes?: readonly string[],
  ): Promise<TriageFolderTarget>;
  /** Apply one action to one message. index.ts owns every provider call. */
  applyAction(input: {
    inbox: TriageInbox;
    apiKey: TriageApiKey;
    action: TriageAction;
    /** The rule being run, so a queued forward can record which one queued it. */
    rule: { id: string; name: string };
    match: TriageMatch;
    /** Pre-resolved provider-native destination for move; null otherwise. */
    destinationId: string | null;
    /**
     * Did `destinationId` come out of the provider's own folder listing?
     *
     * Carried per action because it is the only thing that can tell a folder
     * that is really gone from a provider having a bad moment. See
     * {@link reportedActionErrorCode}.
     */
    destinationVerified: boolean;
    /** Already rendered, escaped, and free of body content. */
    renderedTemplate: string | null;
    /** The run's shared provider connection, or null. See {@link TriageDeps.openSession}. */
    session: TriageProviderSession;
  }): Promise<TriageActionOutcome>;
  /**
   * Open ONE provider connection for the whole run, or null when the provider
   * has none worth sharing.
   *
   * WHY THE ENGINE OWNS THE LIFETIME AND NOT THE CONTENTS. Until 2026-09-16
   * every action opened, authenticated and tore down its own connection, so a
   * rule moving thirty messages performed thirty IMAP handshakes against one
   * account. On AOL and Yahoo, which cap an account at five simultaneous
   * connections, that churn is what makes the server start refusing ordinary
   * commands: 2026-09-16 saw one AOL mailbox answer `[TRYCREATE]` to fifty
   * copies into a folder that demonstrably existed, because 4400 connections
   * had been opened to it that day. The connection is opaque here on purpose —
   * the engine must stay unable to talk to a provider itself (the same reason
   * `applyAction` exists at all), so it only decides WHEN the thing is opened
   * and closed, and index.ts decides what it is.
   *
   * Optional: a caller that does not implement it gets the old
   * connect-per-action behaviour, never a broken run. A throw is read the same
   * way, because a run that can still work one connection at a time must not
   * be failed by an optimisation.
   */
  openSession?(inbox: TriageInbox): Promise<TriageProviderSession>;
  /** Close what `openSession` opened. Called exactly once, however the run ends. */
  closeSession?(session: TriageProviderSession): Promise<void>;
  /**
   * `writeActivityLog` + `writeActionUsage`, per action, AFTER it was taken.
   *
   * `reservationId` is whatever `reserveAction` handed out for this action;
   * index.ts finalises that reservation (success books the row, failure
   * releases it) instead of inserting a bare usage row. Null means the action
   * was not metered against an allowance, and the bare insert is correct.
   */
  meter(input: {
    workspaceId: string;
    apiKeyId: string;
    inboxId: string;
    operation: TriageOperationName;
    status: "success" | "error";
    errorCode: string | null;
    durationMs: number;
    reservationId?: string | null;
    /**
     * False: audit only, no usage row. A queued forward has done nothing yet, and
     * counts when the dispatcher sends it. Absent means true.
     */
    billable?: boolean;
  }): Promise<void>;
  /**
   * The allowance gate, asked ONCE per rule after the lease is won and before
   * the mailbox is opened. A refusal pauses the rule until the period ends.
   *
   * Optional, like `loadKeyGrant`: a caller that does not implement it gets
   * the pre-allowance behaviour (every rule runs), never a stricter one. The
   * implementation must fail OPEN on infrastructure error and answer `allowed:
   * false` only for a real, exhausted allowance; the engine still wraps the
   * call so a throw is read as "allowed" rather than as a rule failure.
   */
  checkAllowance?(workspaceId: string): Promise<TriageAllowanceCheck>;
  /**
   * The allowance gate, per ACTION, asked before the message is claimed.
   *
   * Reserving before the dedupe claim, not after, is deliberate: a message
   * claimed and then refused would sit in `triage_seen_messages` as handled
   * without ever having been touched, and that is a permanent loss, once per
   * pause. Reserving first means a refusal leaves the message unclaimed for
   * the run that happens after the pause lifts. The price is that a lost
   * claim (another run got the message first) has to hand the reservation
   * back through `releaseReservation`; that path is rare and the reservation
   * expires on its own within fifteen minutes even if the hand-back fails.
   */
  reserveAction?(input: {
    workspaceId: string;
    operation: TriageOperationName;
  }): Promise<TriageActionReservation>;
  /** Hand back a reservation for an action that was never taken. */
  releaseReservation?(reservationId: string): Promise<void>;
  /**
   * Announce that a rule was paused for the workspace's plan limit.
   *
   * Same contract as `notifyRuleDisabled`: optional, fire-and-forget, never a
   * second failure for a rule that has already stopped. index.ts queues the
   * `automation_paused_limit` email from it, unless the `usage_limit_reached`
   * notice is already telling the owner (allowance-gate.ts). Called once per
   * pause, not once per skipped run: a paused rule is filtered out of the due
   * query, so it is not seen again until the pause lifts.
   */
  notifyRulePaused?(input: {
    ruleId: string;
    workspaceId: string;
    inboxId: string;
    ruleName: string;
    limit: TriagePlanLimit;
  }): Promise<void>;
  /**
   * Announce that a rule just switched itself off after repeated failures.
   *
   * Optional, and deliberately fire-and-forget: a notification that fails must
   * never turn into a second failure for a rule that has already stopped. It
   * exists because the auto-disable was previously SILENT, which is how one
   * customer's 33 rules failed 134 times over four days with nobody told. The
   * payload is structured metadata only, in keeping with `system_events`.
   */
  notifyRuleDisabled?(input: {
    ruleId: string;
    workspaceId: string;
    inboxId: string;
    ruleName: string;
    errorCode: string;
    consecutiveFailures: number;
  }): Promise<void>;
  /** Injectable clock, for tests. */
  now?(): number;
}

function nowMs(deps: TriageDeps): number {
  return deps.now ? deps.now() : Date.now();
}

// ---------------------------------------------------------------------------
// Authority
// ---------------------------------------------------------------------------

/**
 * Re-derives, at RUN time, whether the rule's key may still do this.
 *
 * The rule stored an `api_key_id`, not a snapshot of that key's permissions, and
 * the difference matters: a rule created months ago must not keep acting on a
 * scope that has since been revoked, or on an inbox the key was later restricted
 * away from. Checking here means revocation takes effect on the next run rather
 * than on the next dashboard edit.
 *
 * THE ONE RELAXATION, AND WHY IT IS NOT A HOLE. `expires_at` on an OAuth-backed
 * key is the freshness of the current access token, not the end of the grant
 * (see `TriageKeyGrant` for the full account). So when a key looks expired the
 * caller may hand us the grant behind it, and a LIVE grant lets the run
 * proceed. Everything that expresses a deliberate withdrawal of authority is
 * untouched by that:
 *
 *   - Revoking the key in the dashboard sets `deleted_at` AND revokes the
 *     refresh chain (apps/web/app/api/api-keys/[id]/revoke). Caught first,
 *     before the grant is even consulted.
 *   - Disconnecting the connector (RFC 7009 revoke) sets `revoked_at` on the
 *     chain, so `grant.live` is false and the rule stops.
 *   - An abandoned connection's chain ages out on its own 180-day window, so
 *     "nobody has touched this in half a year" still ends the automation.
 *   - Scopes and the inbox allowlist are read from the LIVE key row below, on
 *     every run, exactly as before. Following a rotation never widens what the
 *     rule may do; it only declines to call a live connection a dead one.
 *
 * `grant` omitted or null means "no OAuth chain references this key", i.e. a
 * dashboard-minted key whose `expires_at` is an expiry the user chose. Those
 * expire for real.
 */
export function checkTriageAuthority(
  apiKey: TriageApiKey | null,
  inboxId: string,
  action: TriageAction,
  nowIsoMs: number,
  grant: TriageKeyGrant | null = null,
): { ok: true } | { ok: false; error_code: string; error_detail: string } {
  if (!apiKey || apiKey.deleted_at) {
    return {
      ok: false,
      error_code: "api_key_unavailable",
      error_detail: "The API key this automation runs as has been deleted or revoked.",
    };
  }
  if (apiKey.expires_at && Date.parse(apiKey.expires_at) <= nowIsoMs) {
    if (!grant) {
      return {
        ok: false,
        error_code: "api_key_expired",
        error_detail: "The API key this automation runs as has expired.",
      };
    }
    if (!grant.live) {
      // A grant record exists but is dead: this connection was disconnected or
      // has aged out. Worth its own wording, because the fix is to reconnect
      // the MCP client, not to edit anything in the dashboard.
      return {
        ok: false,
        error_code: "api_key_expired",
        error_detail:
          "The connection this automation runs as has been disconnected or has expired. " +
          "Reconnect MCPEmails in your MCP client, then switch the automation back on.",
      };
    }
    // Live grant, stale access token: this is rotation, not revocation. Fall
    // through to the scope and inbox checks, which are the ones that carry the
    // authority question.
  }
  const needed = TRIAGE_ACTION_SCOPES[action.type];
  if (!apiKey.scopes.includes(needed)) {
    return {
      ok: false,
      error_code: "scope_denied",
      // "does not hold", never "no longer holds": we cannot know it ever did.
      error_detail: `The API key does not hold the '${needed}' scope this automation needs.`,
    };
  }
  // draft_reply derives recipients and threading from the original message, so
  // it needs read:email exactly as the interactive draft_reply tool does.
  if (action.type === "draft_reply" && !apiKey.scopes.includes("read:email")) {
    return {
      ok: false,
      error_code: "scope_denied",
      error_detail: "The API key does not hold the 'read:email' scope draft replies need.",
    };
  }
  if (apiKey.inbox_ids && !apiKey.inbox_ids.includes(inboxId)) {
    return {
      ok: false,
      error_code: "inbox_not_permitted",
      error_detail: "The API key is no longer permitted to act on this automation's inbox.",
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Running one rule
// ---------------------------------------------------------------------------

export interface TriageRunSummary {
  rule_id: string;
  status: "completed" | "completed_with_errors" | "failed" | "skipped";
  matched: number;
  processed: number;
  succeeded: number;
  failed: number;
  skipped: number;
  error_code: string | null;
}

/** The value written to `triage_rules.paused_reason`. The only reason today. */
export const TRIAGE_PAUSE_REASON_PLAN_LIMIT = "plan_limit";

/**
 * `triage_runs.error_code` for a run that stopped because the invocation ran
 * out of wall clock, not because anything went wrong.
 *
 * Distinct from `run_interrupted`, which is what the stale-lease sweep writes
 * for a run whose invocation DIED mid-message. The two used to be the same
 * event from the outside and they are not the same thing at all: this one
 * finished its bookkeeping, knows exactly how many messages it applied, and
 * queued the remainder. `run_interrupted` knows none of that, which is why it
 * is never retried.
 */
export const TRIAGE_STOP_REASON_TIME_BUDGET = "time_budget_exhausted";

/**
 * `triage_runs.error_code` for a move run in which every attempted move was
 * refused because the destination folder is not in the mailbox.
 *
 * WHAT THIS FIXES. Measured 2026-10-02: one rule had failed `triage_move` with
 * `folder_not_found` about fifteen times a day for a week with zero successful
 * moves, and nobody was told. Each of those runs ended `completed_with_errors`,
 * which reset `consecutive_failures`, so the auto-disable never tripped and the
 * owner notification never fired. The rule could not do the one thing it was
 * for, and the only trace was a column of per-message errors.
 *
 * A run-level code of its own, rather than `folder_unresolved`: that one means
 * the resolve itself threw (an ambiguous name, a listing that failed). Here the
 * resolve answered, with a name the provider's listing did not contain, and the
 * provider then refused every single move into it.
 */
export const TRIAGE_RUN_ERROR_DESTINATION_MISSING = "destination_folder_not_found";

/**
 * The error code a failed action is REPORTED as, once the run's own knowledge
 * of the destination is taken into account.
 *
 * WHAT THIS FIXES. `classifyProviderError` maps every provider's way of saying
 * "that mailbox is not there" — `[NONEXISTENT]`, `[TRYCREATE]`, "Mailbox not
 * found" — to `folder_missing`, and on a read-shaped boundary that narrows to
 * `folder_not_found`. That is exactly right when nobody checked whether the
 * folder exists. It is wrong here: a move destination is resolved ONCE per run,
 * against the provider's own listing, before a single message is touched. When
 * that listing said the folder is there and the provider then refuses the copy,
 * the folder did not evaporate between two commands on the same connection.
 *
 * MEASURED, 2026-09-16. One AOL mailbox logged 50 `folder_not_found` rows on
 * `triage_move` while the same rules moved 4380 messages into the same four
 * folders the same day, in bursts (16 failures in one minute, then none for
 * fifteen). The folders existed throughout; AOL was refusing commands under
 * connection pressure we were generating ourselves (see
 * {@link TriageDeps.openSession}). The row said the customer had a broken
 * folder, and sent whoever read it after a folder that was demonstrably there.
 *
 * WHY IT ONLY EVER WIDENS, AND ONLY FOR A VERIFIED DESTINATION. An unverified
 * destination is a name the listing did NOT contain, passed through on the
 * chance it is a provider id we could not enumerate. For that one, "the
 * provider says this mailbox does not exist" is very probably the truth and
 * stays exactly as it was, which is what keeps a genuinely deleted folder
 * diagnosable. Nothing here can make a real failure look like a success: the
 * action failed either way, and only the noun changes.
 */
export function reportedActionErrorCode(
  errorCode: string | null | undefined,
  actionType: TriageAction["type"],
  destinationVerified: boolean,
): string {
  // Blank counts as missing, not as a code. `activity_log.status = 'error'`
  // with nothing in `error_code` is the exact shape a 2026-07-28 bugfix went
  // and removed; this function is now the last place a failure's code is
  // decided, so it is the place that must not let one back in.
  const code = errorCode && errorCode.trim() !== "" ? errorCode : "provider_error";
  if (actionType !== "move") return code;
  if (code !== "folder_not_found") return code;
  if (!destinationVerified) return code;
  return "provider_error";
}

/**
 * When a rule that just ran is due again.
 *
 * Counted from when it was DUE, not from when it finished. Counting from the
 * finish made every wait permanent: an hourly rule that ran 18 minutes late was
 * hourly plus 18 minutes from then on. Slots that went by in the meantime are
 * skipped, not made up, and one less than half an interval away is skipped too,
 * so a late run is not followed straight away by another.
 *
 * A rule with no due time, or run by hand before it was due, counts from now.
 */
export function nextRunAtIso(
  rule: Pick<TriageRuleRow, "next_run_at" | "interval_minutes">,
  endedMs: number,
): string {
  const intervalMs = rule.interval_minutes * 60_000;
  const dueMs = rule.next_run_at ? Date.parse(rule.next_run_at) : NaN;
  if (!Number.isFinite(dueMs) || dueMs > endedMs) return new Date(endedMs + intervalMs).toISOString();
  const slots = Math.max(1, Math.ceil((endedMs + intervalMs / 2 - dueMs) / intervalMs));
  return new Date(dueMs + slots * intervalMs).toISOString();
}

/**
 * Pauses a leased rule until its workspace's allowance period ends.
 *
 * Shared by the two places a plan limit can stop a rule: before it runs (the
 * dispatcher's pre-run check) and mid-run (a refused reservation). In both
 * the lease is released, the rule stays ENABLED, `consecutive_failures` is
 * left exactly as it was (a plan limit is not a failure of the rule), and
 * `next_run_at` is moved to the moment the pause lifts so the dashboard's
 * "next run" is honest and the rule is due the minute it may run again. The
 * dispatcher clears `paused_reason` / `paused_until` on the next claim it
 * wins, so the resume needs no write here.
 */
async function pauseRuleForPlanLimit(
  deps: TriageDeps,
  rule: TriageRuleRow,
  limit: TriagePlanLimit,
): Promise<void> {
  await deps.store.releaseRule(rule.id, {
    next_run_at: limit.paused_until,
    consecutive_failures: rule.consecutive_failures ?? 0,
    paused_reason: TRIAGE_PAUSE_REASON_PLAN_LIMIT,
    paused_until: limit.paused_until,
  });
  // Structured, ids and counts only. This line is how an operator answers
  // "why did this customer's automation stop?" without opening the dashboard.
  console.info("[triage] rule_paused_plan_limit", {
    rule_id: rule.id,
    workspace_id: rule.workspace_id,
    used: limit.used,
    cap: limit.cap,
    paused_until: limit.paused_until,
  });
  if (deps.notifyRulePaused) {
    try {
      await deps.notifyRulePaused({
        ruleId: rule.id,
        workspaceId: rule.workspace_id,
        inboxId: rule.inbox_id,
        // User-authored text on its way into an email, so it is neutralized
        // and truncated at this boundary like every other user-authored
        // string this module passes on.
        ruleName: neutralizeText(rule.name ?? "").slice(0, 80),
        limit,
      });
    } catch (error) {
      // Never a second failure for a rule that has already stopped.
      console.warn("[triage] pause_notify_failed", {
        rule_id: rule.id,
        error: redactErrorDetail(error),
      });
    }
  }
}

/**
 * Executes one already-leased rule end to end.
 *
 * Exported separately from the dispatcher so the manual "Run now" path and the
 * tests can drive a single rule without a cron round-trip. The CALLER owns the
 * lease: this function assumes it has been claimed and always releases it.
 */
export async function runTriageRule(
  deps: TriageDeps,
  rule: TriageRuleRow,
  trigger: "schedule" | "manual" = "schedule",
  opts: {
    /**
     * Wall-clock instant this run must stop applying messages by, as an epoch
     * millisecond count. Omitted means no deadline, which is what the manual
     * "Run now" path passes.
     *
     * It belongs to the INVOCATION, not to the rule: the dispatcher hands down
     * its own budget so that one rule with a long backlog cannot spend the
     * whole of it and be killed mid-message. See the per-message check in the
     * act loop for what the alternative cost us.
     */
    deadlineMs?: number;
  } = {},
): Promise<TriageRunSummary> {
  const startedMs = nowMs(deps);
  const store = deps.store;
  const runId = await store.createRun({
    rule_id: rule.id,
    workspace_id: rule.workspace_id,
    trigger,
  });

  let matched = 0;
  let processed = 0;
  let succeeded = 0;
  let failed = 0;
  let skipped = 0;
  /**
   * How many of `failed` were a move refused with `folder_not_found` on a
   * destination the provider's listing did not contain. When that is all of
   * them and nothing succeeded, the run is a failed run. See the settle step.
   */
  let destinationMissingFailures = 0;

  /** Forwards held for approval. Not in `succeeded`: nothing has happened yet. */
  let queuedCount = 0;
  /** Messages refused as our own forwards. They are news, once, unlike handled mail. */
  let loopRefused = 0;

  /**
   * Terminal failure: release the lease, count it, auto-disable at the ceiling.
   *
   * `remedy` replaces the generic last sentence of `disabled_reason` when the
   * caller knows exactly what the owner has to do. The "Last error: <code>."
   * part is parsed by the dashboard (LAST_ERROR_RE in
   * apps/web/src/lib/automations/rules.ts) and must keep its shape.
   *
   * `serverRefused`: the mail server turned us away for a reason of its own
   * (isTemporaryServerRefusal). The run failed, but the owner has nothing to
   * fix, so it adds nothing to the counter and never switches the rule off. On
   * 2026-12-24 a Yahoo fault of a few hours would have switched off every rule
   * on the mailboxes it hit. The counter is at least 1, because the claim rests
   * a mailbox only while a rule on it has one (claim_due_triage_rule).
   */
  const failRun = async (
    errorCode: string,
    errorDetail: string,
    remedy = "Fix the cause and re-enable.",
    serverRefused = false,
  ): Promise<TriageRunSummary> => {
    const previous = rule.consecutive_failures ?? 0;
    const consecutive = serverRefused ? Math.max(previous, 1) : previous + 1;
    const disable = !serverRefused && consecutive >= TRIAGE_MAX_CONSECUTIVE_FAILURES;
    await store.finishRun(runId, {
      status: "failed",
      duration_ms: nowMs(deps) - startedMs,
      matched,
      processed,
      succeeded,
      failed,
      skipped,
      error_code: errorCode,
      error_detail: errorDetail.slice(0, 1000),
    });
    await store.releaseRule(rule.id, {
      next_run_at: nextRunAtIso(rule, nowMs(deps)),
      last_run_at: new Date(nowMs(deps)).toISOString(),
      consecutive_failures: consecutive,
      // A rule pointed at a dead mailbox or a revoked key would otherwise retry
      // forever every fifteen minutes. Stopping is the correct end state, and
      // disabled_reason is what makes it explicable in the dashboard.
      ...(disable
        ? {
          enabled: false,
          disabled_reason:
            `Automatically disabled after ${consecutive} consecutive failed runs. ` +
            `Last error: ${errorCode}. ${remedy}`,
        }
        : {}),
    });
    // TELL SOMEBODY. Auto-disable used to be entirely silent: the rule stopped,
    // `disabled_reason` was written, and unless the owner happened to open the
    // Automations page they never learned that the feature they were relying on
    // had switched itself off. Emitted only at the disable, not on every failed
    // run, so a broken rule produces one notification rather than one an hour.
    if (disable && deps.notifyRuleDisabled) {
      try {
        await deps.notifyRuleDisabled({
          ruleId: rule.id,
          workspaceId: rule.workspace_id,
          inboxId: rule.inbox_id,
          // User-authored text on its way into an operator's mailbox, so it is
          // neutralized and truncated at this boundary like every other
          // user-authored string this module passes on.
          ruleName: neutralizeText(rule.name ?? "").slice(0, 80),
          errorCode,
          consecutiveFailures: consecutive,
        });
      } catch (error) {
        // Never a second failure for a rule that has already stopped.
        console.warn("[triage] disable_notify_failed", {
          rule_id: rule.id,
          error: redactErrorDetail(error),
        });
      }
    }
    return {
      rule_id: rule.id,
      status: "failed",
      matched,
      processed,
      succeeded,
      failed,
      skipped,
      error_code: errorCode,
    };
  };

  // ── Re-validate the stored rule ────────────────────────────────────────────
  // The row was validated when it was written, but a rule is long-lived and the
  // validator is the only thing standing between a hand-edited row and an
  // unattended mailbox action. Re-checking costs microseconds.
  const filterCheck = validateTriageFilter(rule.filter);
  if (!filterCheck.ok) return await failRun("invalid_filter", filterCheck.error);
  const actionCheck = validateTriageAction(rule.action);
  if (!actionCheck.ok) return await failRun("invalid_action", actionCheck.error);
  const action = actionCheck.value;

  // ── Authority ─────────────────────────────────────────────────────────────
  // The grant is looked up ONLY when the pinned key already looks expired.
  // That is the uncommon path (a key whose OAuth client refreshed within the
  // hour is not expired), so the ordinary run still costs exactly one key read,
  // and the extra query buys the one distinction this check could not make
  // before: an access token between refreshes versus a withdrawn authorization.
  const apiKey = await store.loadApiKey(rule.api_key_id);
  const keyLooksExpired = Boolean(
    apiKey && !apiKey.deleted_at && apiKey.expires_at &&
      Date.parse(apiKey.expires_at) <= nowMs(deps),
  );
  let grant: TriageKeyGrant | null = null;
  if (keyLooksExpired && store.loadKeyGrant) {
    try {
      grant = await store.loadKeyGrant(rule.api_key_id);
    } catch (error) {
      // Fail CLOSED. An unreadable grant must not be read as a live one, so the
      // rule fails this run exactly as it did before, and the next run retries.
      console.warn("[triage] key_grant_lookup_failed", {
        rule_id: rule.id,
        error: redactErrorDetail(error),
      });
      grant = null;
    }
  }
  const authority = checkTriageAuthority(apiKey, rule.inbox_id, action, nowMs(deps), grant);
  if (!authority.ok) return await failRun(authority.error_code, authority.error_detail);
  if (keyLooksExpired && grant?.live) {
    // Worth a line in the logs: it is the difference between "this ran" and
    // "this should have failed", and it is the signal that would have made the
    // original incident visible in minutes rather than days.
    console.info("[triage] running_on_rotating_key", {
      rule_id: rule.id,
      api_key_id: rule.api_key_id,
      grant_expires_at: grant.expires_at,
    });
  }
  const key = apiKey as TriageApiKey;

  const inbox = await store.loadInbox(rule.inbox_id);
  if (!inbox) {
    // Two causes, one code. The row may be gone, or (since 2026-09-17) it may
    // be present but unreachable — soft-deleted, or `status <> 'active'`
    // because its credentials stopped working. `loadInbox` deliberately does
    // not distinguish them: the remedy is the same either way, and both are
    // terminal for this run. The wording has to cover both, because the old
    // "no longer exists" is simply false for a mailbox the user still has and
    // only needs to reconnect, and this string is what the dashboard shows.
    return await failRun(
      "inbox_unavailable",
      "The inbox this automation targets is not reachable: it was disconnected, " +
        "or its connection stopped working. Reconnect it, or delete this automation.",
    );
  }

  // ── Can this provider actually run the stored filter? ─────────────────────
  // The write path refuses such a filter (see validateAutomationBody), but that
  // only binds rules written after 2026-09-20. A rule saved before it — or one
  // whose inbox was reconnected under a different provider — can still hold a
  // criterion the dialect has no predicate for, and running it would search on
  // the remaining criteria alone and then move or delete everything that
  // matched. F-04 (2026-09-20): `{flagged: true, has_attachment: true}` on
  // generic IMAP is `SEARCH FLAGGED`, i.e. every flagged message in the
  // mailbox.
  //
  // Failing the run is the right end state and not merely the safe one. This
  // condition never clears by itself, so failRun's consecutive-failure counter
  // walks the rule to auto-disable and sends the owner the disabled
  // notification — which is precisely the outcome for a rule that cannot do
  // what it says. Silently doing something else every fifteen minutes is not.
  const unrunnable = unappliedSearchFields(filterCheck.value, inbox.provider);
  if (unrunnable.length > 0) {
    return await failRun(
      "filter_unsupported",
      unrunnableFilterMessage(inbox.provider, unrunnable),
    );
  }

  // ── Match ─────────────────────────────────────────────────────────────────
  const cap = Math.min(
    Math.max(rule.max_messages_per_run, TRIAGE_MIN_MESSAGES_PER_RUN),
    TRIAGE_MAX_MESSAGES_PER_RUN,
  );
  let scan: TriageScan;
  try {
    scan = await scanForUnhandled(deps, rule, inbox, filterCheck.value, cap, {
      ownForwardHeader: action.type === "forward",
      deadlineMs: opts.deadlineMs,
    });
  } catch (error) {
    return await failRun(
      "search_failed",
      redactErrorDetail(error),
      undefined,
      isTemporaryServerRefusal(error),
    );
  }
  matched = scan.matched;
  // Handled mail is counted, and logged nowhere: a healthy rule would otherwise
  // write one row per old message on every run.
  skipped = scan.handled;
  /** A message this run could not decide about, left unclaimed for the next. */
  let leftUnclaimed = false;

  // ── One provider connection for the whole run ─────────────────────────────
  // Opened AFTER the search, which owns a connection of its own for as long as
  // it runs: overlapping the two would put this run at two simultaneous
  // connections on an account that may only have five, to save one handshake.
  // Everything past this point — the destination resolve and every message —
  // runs on this one connection. See TriageDeps.openSession.
  //
  // ONLY WHEN THERE IS SOMETHING TO ACT ON. On 2026-12-23, 146,031 of 146,700
  // scheduled runs had nothing to do, and every one still logged in a second
  // time to look up a folder it would not use. That was about half of a Yahoo
  // run's 5 seconds, and what left its busiest mailboxes no room to catch up.
  //
  // A rule that has failed before still looks: an empty run may only clear the
  // failure counter once it has seen the destination (see the settle step).
  const needsMailbox = scan.unhandled.length > 0 || (rule.consecutive_failures ?? 0) > 0;
  let session: TriageProviderSession = null;
  if (deps.openSession && needsMailbox) {
    try {
      session = await deps.openSession(inbox);
    } catch (error) {
      // Never a run failure. The actions below all accept a null session and
      // fall back to opening their own connection, which is exactly what they
      // did before this existed.
      console.warn("[triage] open_session_failed", {
        rule_id: rule.id,
        error: redactErrorDetail(error),
      });
      session = null;
    }
  }

  try {
    // Move resolves its destination ONCE per run, not per message: the folder is a
    // property of the rule, and re-resolving would be one provider round-trip per
    // matched message for an answer that cannot change mid-run.
    //
    // `verified` is carried alongside the id for the whole run, because it is
    // the one fact that separates "this folder is gone" from "this provider is
    // having a bad minute" when a copy is later refused. See
    // reportedActionErrorCode.
    let destinationId: string | null = null;
    let destinationVerified = false;
    if (action.type === "move" && needsMailbox) {
      let target: TriageFolderTarget;
      try {
        target = await deps.resolveFolder(inbox, action.folder, session, apiKey?.scopes);
      } catch (error) {
        return await failRun(
          "folder_unresolved",
          redactErrorDetail(error),
          undefined,
          isTemporaryServerRefusal(error),
        );
      }
      // The name passed validation; the folder it RESOLVED to is checked too,
      // by its provider-native id ("TRASH", "deleteditems", "[Gmail]/Bin") and
      // by the role the provider advertises for it.
      if (target.forbiddenRole || isForbiddenMoveDestination(target.id)) {
        return await failRun(
          "invalid_action",
          `action.folder '${action.folder}' resolves to this mailbox's ` +
            "trash folder. Every provider empties its trash on a timer, so automations " +
            "do not move mail there.",
          "Point the rule at a folder you own.",
        );
      }
      destinationId = target.id;
      destinationVerified = target.verified;
    }

    /**
     * Plan limit mid-run: stop cleanly, keep what was done, pause the rule.
     *
     * Not a failure. The run is finished with the counts it reached and its
     * true status (a run that moved eleven messages and was then refused the
     * twelfth COMPLETED eleven moves), `error_code` says why it stopped short,
     * `consecutive_failures` is untouched, and the unprocessed matches are
     * still unclaimed for the run after the pause lifts.
     */
    const pauseRun = async (limit: TriagePlanLimit): Promise<TriageRunSummary> => {
      const status: TriageRunSummary["status"] = failed > 0
        ? "completed_with_errors"
        : processed === 0
        ? "skipped"
        : "completed";
      await store.finishRun(runId, {
        status,
        duration_ms: nowMs(deps) - startedMs,
        matched,
        processed,
        succeeded,
        failed,
        skipped,
        queued: queuedCount,
        error_code: TRIAGE_PAUSE_REASON_PLAN_LIMIT,
        error_detail: `Stopped after ${processed} of ${matched} matches: the workspace has used ` +
          `${limit.used} of ${limit.cap} email actions this period. The automation is paused ` +
          `until ${limit.paused_until.slice(0, 10)} and resumes by itself.`,
      });
      await pauseRuleForPlanLimit(deps, rule, limit);
      return {
        rule_id: rule.id,
        status,
        matched,
        processed,
        succeeded,
        failed,
        skipped,
        error_code: TRIAGE_PAUSE_REASON_PLAN_LIMIT,
      };
    };

    /**
     * Out of wall clock mid-run: stop cleanly, keep what was done, come back.
     *
     * Shaped like `pauseRun` above and for the same reason, with one
     * difference that matters: nothing is wrong here, so the rule is released
     * as IMMEDIATELY due rather than paused or pushed out a full interval. The
     * remaining matches were never claimed (the dedupe claim is per message,
     * taken just below), so the next invocation re-searches, finds them, and
     * carries on. A rule with a real backlog therefore drains a budget's worth
     * at a time instead of stalling for its whole interval between bites, and
     * a rule without one goes straight back to its normal cadence because its
     * next run finishes inside the budget.
     */
    const stopForBudget = async (): Promise<TriageRunSummary> => {
      const status: TriageRunSummary["status"] = failed > 0
        ? "completed_with_errors"
        : processed === 0
        ? "skipped"
        : "completed";
      const stoppedMs = nowMs(deps);
      await store.finishRun(runId, {
        status,
        duration_ms: stoppedMs - startedMs,
        matched,
        processed,
        succeeded,
        failed,
        skipped,
        queued: queuedCount,
        error_code: TRIAGE_STOP_REASON_TIME_BUDGET,
        error_detail: `Stopped after ${processed} of ${matched} matches: this invocation ran ` +
          `out of time. Nothing was left half-applied and the remaining matches are ` +
          `untouched; the automation picks them up on its next run.`,
      });
      await store.releaseRule(rule.id, {
        // Due now, not in `interval_minutes`. See the note above.
        next_run_at: new Date(stoppedMs).toISOString(),
        last_run_at: new Date(stoppedMs).toISOString(),
        // Emphatically not a failure: the run did its work and said where it
        // got to. Counting it would auto-disable a rule for being busy.
        consecutive_failures: 0,
      });
      console.info("[triage] run_stopped_time_budget", {
        rule_id: rule.id,
        workspace_id: rule.workspace_id,
        matched,
        processed,
      });
      return {
        rule_id: rule.id,
        status,
        matched,
        processed,
        succeeded,
        failed,
        skipped,
        error_code: TRIAGE_STOP_REASON_TIME_BUDGET,
      };
    };

    // ── Act, message by message ───────────────────────────────────────────────
    const actionable = scan.unhandled.slice(0, cap);
    for (const { match, digest } of actionable) {
      // THE BUDGET, BEFORE THE MESSAGE. Checked here and not merely between
      // rules, which is where the dispatcher used to check it and nowhere
      // else. A rule may match up to TRIAGE_MAX_MESSAGES_PER_RUN messages and
      // a move costs seconds, so one rule could run for minutes past a 40
      // second budget and be killed by the platform mid-loop — leaving a run
      // stuck in 'running' for the stale-lease sweep to mark `run_interrupted`
      // and, by design, never retry. 51 runs died that way on 2026-09-16
      // alone, all for one workspace, and every message they had not reached
      // was silently dropped. Stopping ourselves, one message boundary early,
      // turns that into a partial run that says so and finishes the rest next
      // minute.
      if (opts.deadlineMs !== undefined && nowMs(deps) >= opts.deadlineMs) {
        return await stopForBudget();
      }

      // A rule never forwards a forward a rule sent. Before the reservation and
      // the claim, so it costs nothing, and claimed so it is decided once.
      if (action.type === "forward") {
        let ownForward: boolean;
        try {
          ownForward = match.own_rule_forward ??
            (deps.isOwnRuleForward ? await deps.isOwnRuleForward(inbox, match) : false);
        } catch (error) {
          console.warn("[triage] own_forward_check_failed", {
            rule_id: rule.id,
            error: redactErrorDetail(error),
          });
          leftUnclaimed = true;
          failed++;
          await store.writeRunItem({
            run_id: runId,
            rule_id: rule.id,
            message_digest: digest,
            subject_redacted: redactForRunLog(match.subject),
            sender_redacted: redactForRunLog(match.from_email),
            outcome: "failed",
            detail: { error_code: "own_forward_check_failed" },
            undo_state: null,
          });
          continue;
        }
        if (ownForward) {
          await store.claimMessage(rule.id, digest);
          skipped++;
          loopRefused++;
          await store.writeRunItem({
            run_id: runId,
            rule_id: rule.id,
            message_digest: digest,
            subject_redacted: redactForRunLog(match.subject),
            sender_redacted: redactForRunLog(match.from_email),
            outcome: "skipped_loop",
            detail: { reason: "own_rule_forward" },
            undo_state: null,
          });
          continue;
        }
      }

      // RESERVE BEFORE CLAIMING. Each unattended action is metered against the
      // workspace's allowance exactly like an interactive one, and the
      // reservation is taken here, ahead of the dedupe claim, so a refusal
      // leaves the message unclaimed (see `reserveAction` on TriageDeps for why
      // the other order loses a message per pause). A throw is read as
      // "allowed, unmetered": the allowance is a plan rule, and an
      // infrastructure error in it must not become a rule failure.
      //
      // Not a forward: queueing one takes no action. It counts when it is sent,
      // and the dispatcher takes the reservation then, so being queued cannot get
      // a forward past the cap.
      let reservationId: string | null = null;
      if (deps.reserveAction && action.type !== "forward") {
        let reservation: TriageActionReservation = { allowed: true, reservation_id: null };
        try {
          reservation = await deps.reserveAction({
            workspaceId: rule.workspace_id,
            operation: TRIAGE_ACTION_OPERATIONS[action.type],
          });
        } catch (error) {
          console.warn("[triage] reserve_action_threw", {
            rule_id: rule.id,
            error: redactErrorDetail(error),
          });
        }
        if (!reservation.allowed) return await pauseRun(reservation.limit);
        reservationId = reservation.reservation_id;
      }

      // CLAIM BEFORE ACTING. Zero rows inserted means somebody already handled
      // this message for this rule, so we record the skip and do NOT touch the
      // mailbox. Doing this before the provider call, not after, is the entire
      // guarantee: a crash between the claim and the action loses one message,
      // whereas a claim after the action would double-move on every retry.
      const claimed = await store.claimMessage(rule.id, digest);
      if (!claimed) {
        if (reservationId && deps.releaseReservation) {
          // Nothing was done, so nothing is owed. Best effort: an unreleased
          // reservation expires on its own and only ever over-counts by one for
          // a quarter of an hour.
          try {
            await deps.releaseReservation(reservationId);
          } catch (error) {
            console.warn("[triage] reservation_release_failed", {
              rule_id: rule.id,
              error: redactErrorDetail(error),
            });
          }
        }
        skipped++;
        await store.writeRunItem({
          run_id: runId,
          rule_id: rule.id,
          message_digest: digest,
          subject_redacted: redactForRunLog(match.subject),
          sender_redacted: redactForRunLog(match.from_email),
          outcome: "skipped_duplicate",
          detail: { reason: "already_handled_by_this_rule" },
          undo_state: null,
        });
        continue;
      }

      processed++;
      const actionStartMs = nowMs(deps);
      let outcome: TriageActionOutcome;
      try {
        outcome = await deps.applyAction({
          inbox,
          apiKey: key,
          action,
          rule: { id: rule.id, name: rule.name },
          match,
          destinationId,
          destinationVerified,
          session,
          renderedTemplate: action.type === "draft_reply"
            ? renderTriageTemplate(action.template, {
              sender_name: match.from_name,
              sender_email: match.from_email,
              subject: match.subject,
              date: match.date,
            })
            : null,
        });
      } catch (error) {
        // CLASSIFIED, NOT REDACTED (2026-09-01). This used to be
        // `redactErrorDetail(error).slice(0, 120)`, and `error_code` is where it
        // landed: on `activity_log` through `deps.meter` below, and on the run
        // item's `detail`. redactErrorDetail neutralises control characters and
        // truncates, which is the right treatment for a free-text detail field
        // and the wrong one for a code. It left up to 120 characters of provider
        // prose in a column monitoring groups on, and provider prose is where a
        // folder name ("Mailbox not found: Junk") or an echoed search command
        // lives. A finite reason cannot carry either.
        //
        // "read" is the correct boundary: the runner never claims the outbound
        // idempotency ledger, so nothing here decides whether a keyed retry
        // replays. See providerErrorCode in index.ts.
        outcome = {
          ok: false,
          error_code: providerErrorLogCode(classifyProviderError(error), "read"),
        };
      }

      // BOTH PATHS THROUGH ONE RULE. applyAction can report a failure by
      // returning one or by throwing one, and a "that mailbox is not there"
      // from a provider arrives either way. Settling the reported code here,
      // after the try/catch has joined them, is what stops the two from
      // disagreeing about the same refusal.
      if (!outcome.ok) {
        outcome = {
          ...outcome,
          error_code: reportedActionErrorCode(outcome.error_code, action.type, destinationVerified),
        };
      }

      // METERING AND AUDIT, per action. The /dispatch path historically wrote no
      // activity_log or action_usage rows at all, which meant background work was
      // invisible to both the audit trail and the meter. An unattended action is
      // exactly as real as an interactive one, so it is recorded exactly the same.
      await deps.meter({
        workspaceId: rule.workspace_id,
        apiKeyId: key.id,
        inboxId: inbox.id,
        operation: TRIAGE_ACTION_OPERATIONS[action.type],
        status: outcome.ok ? "success" : "error",
        errorCode: outcome.ok ? null : (outcome.error_code ?? "provider_error"),
        durationMs: nowMs(deps) - actionStartMs,
        reservationId,
        billable: action.type !== "forward",
      });

      if (!outcome.ok) {
        failed++;
        // Counted AFTER reportedActionErrorCode has settled the code, so a
        // verified destination (where that function widens the code to
        // provider_error) can never be counted here.
        if (
          action.type === "move" && !destinationVerified &&
          outcome.error_code === "folder_not_found"
        ) {
          destinationMissingFailures++;
        }
        await store.writeRunItem({
          run_id: runId,
          rule_id: rule.id,
          message_digest: digest,
          subject_redacted: redactForRunLog(match.subject),
          sender_redacted: redactForRunLog(match.from_email),
          outcome: "failed",
          detail: { error_code: outcome.error_code ?? "provider_error", ...(outcome.detail ?? {}) },
          undo_state: null,
        });
        continue;
      }

      // forward stops at an approval row: nothing has happened to the mailbox and
      // nothing will until a human decides. That is a distinct terminal outcome,
      // not a success, which is why the migration gave it its own value.
      const queued = typeof outcome.approval_id === "string" && outcome.approval_id.length > 0;
      if (queued) queuedCount++;
      else succeeded++;
      let undoState: Record<string, unknown> | null = null;
      if (outcome.undo) {
        // Provider message ids ARE message identifiers, so the narrow carve-out
        // from fetch-live-never-store is encrypted, matching bulk_plans.scope.
        undoState = { v: 1, data: await deps.encrypt(JSON.stringify(outcome.undo)) };
      }
      await store.writeRunItem({
        run_id: runId,
        rule_id: rule.id,
        message_digest: digest,
        subject_redacted: redactForRunLog(match.subject),
        sender_redacted: redactForRunLog(match.from_email),
        outcome: queued ? "queued_for_approval" : "applied",
        detail: {
          action: action.type,
          ...(queued ? { approval_id: outcome.approval_id } : {}),
          ...(outcome.detail ?? {}),
        },
        undo_state: queued ? null : undoState,
      });
    }

    // ── A destination that is not there is a failed RUN ───────────────────────
    // Every move this run attempted was refused with `folder_not_found`, on a
    // destination the provider's own listing did not contain, and nothing
    // succeeded. That is not a run with some per-message hiccups: the rule
    // cannot do what it says, and it will not start working by itself. So it
    // goes through failRun like every other condition that never clears, which
    // is what walks the counter to the auto-disable and tells the owner.
    //
    // Deliberately narrow. One success, one failure of any other kind, or a
    // VERIFIED destination (where the same refusal is the provider having a bad
    // minute, see reportedActionErrorCode) all keep the behaviour below.
    if (
      action.type === "move" && !destinationVerified && succeeded === 0 &&
      failed > 0 && destinationMissingFailures === failed
    ) {
      // The folder name is the rule's own configuration, written by the owner
      // and shown to them in the same dashboard, so naming it discloses nothing.
      // Neutralized and truncated like every other user-authored string here.
      const folderName = neutralizeText(action.folder).slice(0, 120);
      return await failRun(
        TRIAGE_RUN_ERROR_DESTINATION_MISSING,
        `All ${failed} move${failed === 1 ? "" : "s"} in this run were refused: the destination ` +
          `folder "${folderName}" does not exist in this mailbox. Nothing was moved. Create the ` +
          `folder, or point this automation at one that exists.`,
        "The destination folder does not exist in the mailbox: create it, or point the " +
          "automation at a folder that exists, then re-enable.",
      );
    }

    // ── Settle ────────────────────────────────────────────────────────────────
    // 'skipped' reads as "Nothing new" in the dashboard: this run found only mail
    // already handled, or none. A filter that cannot run fails above instead.
    const status: TriageRunSummary["status"] = failed > 0
      ? "completed_with_errors"
      : processed === 0 && loopRefused === 0
      ? "skipped"
      : "completed";
    const endedMs = nowMs(deps);
    await store.finishRun(runId, {
      status,
      duration_ms: endedMs - startedMs,
      matched,
      processed,
      succeeded,
      failed,
      skipped,
      queued: queuedCount,
      error_code: null,
      error_detail: null,
    });
    // Everything the filter matches has now been handled: from here on a window
    // holding one handled message says nothing older needs a look. Left below the
    // limit, the next run has to look past handled mail again.
    const leftOver = scan.unhandled.length - actionable.length;
    const drainedAt = leftOver > 0
      ? null
      : scan.covered && !leftUnclaimed
      ? (rule.scan_drained_at ?? new Date(endedMs).toISOString())
      : (rule.scan_drained_at ?? null);
    await store.releaseRule(rule.id, {
      next_run_at: nextRunAtIso(rule, endedMs),
      last_run_at: new Date(endedMs).toISOString(),
      scan_drained_at: drainedAt,
      // A run that completed, even with per-message errors, proves the mailbox and
      // the key are reachable. The failure counter tracks RUN failures, not
      // individual provider hiccups, so it resets here.
      //
      // ONE EXCEPTION: a move run that attempted nothing, on a destination the
      // listing did not contain, leaves the counter where it was. Such a run is
      // not a failure and is not counted as one, but it is not evidence either:
      // it never tried the destination. Without this the rule above could not
      // work on the case it was written for. That rule failed about fifteen
      // runs a day, and every empty run in between would have wiped the count
      // long before it reached the ceiling.
      consecutive_failures: processed === 0 && action.type === "move" && !destinationVerified
        ? (rule.consecutive_failures ?? 0)
        : 0,
    });

    return {
      rule_id: rule.id,
      status,
      matched,
      processed,
      succeeded,
      failed,
      skipped,
      error_code: null,
    };
  } finally {
    // However this run ended — applied, stopped at the budget, paused on the
    // plan limit, or thrown out of — the connection is closed exactly once.
    if (session !== null && deps.closeSession) {
      try {
        await deps.closeSession(session);
      } catch (error) {
        // A connection we are done with failing to close politely is not a
        // fact about the run, and must never become one.
        console.warn("[triage] close_session_failed", {
          rule_id: rule.id,
          error: redactErrorDetail(error),
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// What a run looks at
// ---------------------------------------------------------------------------

/** When the mailbox received a message, as far as the search could tell. NaN when unknown. */
export function matchArrivalMs(match: Pick<TriageMatch, "received_at" | "date">): number {
  return Date.parse(match.received_at || match.date || "");
}

/**
 * The moment before which a rule leaves mail alone, or null when it has none.
 *
 * A rule that has not started has no `active_from`, and nothing has arrived after
 * a start that has not happened, so "now" is the honest answer. A preview of a
 * rule that is still off uses this too.
 */
export function ruleStartMs(
  rule: Pick<TriageRuleRow, "include_past_mail" | "active_from">,
  nowMillis: number,
): number | null {
  if (rule.include_past_mail !== false) return null;
  const start = rule.active_from ? Date.parse(rule.active_from) : NaN;
  return Number.isFinite(start) ? start : nowMillis;
}

/**
 * True when this message arrived before the rule's start. An unknown arrival is
 * past mail: a rule acts on a message only when it knows it arrived after the
 * start. So a message delayed in transit runs (it ARRIVED after the start), and a
 * Date header written to look recent does not (on IMAP arrival is INTERNALDATE).
 */
export function isPastMail(match: Pick<TriageMatch, "received_at" | "date">, startMs: number | null): boolean {
  if (startMs === null) return false;
  const arrived = matchArrivalMs(match);
  return !Number.isFinite(arrived) || arrived < startMs;
}

/**
 * The filter a rule with a start date searches with, so an old mailbox costs an
 * old rule nothing.
 *
 * A day earlier than the start, on purpose. IMAP SINCE and Gmail's after: take a
 * date, read in a time zone we do not control (the server's, Pacific time), so an
 * exact date could lose mail that arrived just after the start. This only narrows
 * what is fetched. `isPastMail` decides, on the exact time.
 */
export function narrowFilterToStart(filter: NormalizedSearch, startMs: number): NormalizedSearch {
  const floor = new Date(startMs - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const own = filter.since ? Date.parse(filter.since) : NaN;
  if (filter.since && (!Number.isFinite(own) || own >= Date.parse(floor))) return filter;
  return { ...filter, since: floor };
}

export interface TriageScan {
  /** Matches the rule may act on: past mail and anything below a floor left out. */
  matched: number;
  /** How many of those the ledger already holds. */
  handled: number;
  /** The rest, oldest first. */
  unhandled: { match: TriageMatch; digest: string }[];
  /** True when nothing unhandled can be left outside what this scan saw. */
  covered: boolean;
}

/**
 * Finds what a run should act on: the oldest matches the ledger does not hold.
 *
 * A search limited to the run's cap and handed newest first starves older mail:
 * limit 2 with 4 matches handles the newest 2, and from then on those two fill
 * the page on every run. So this looks past handled mail, growing the window, and
 * returns the unhandled matches oldest first. The cap decides how many of them
 * this run takes, and the rest are there for the next.
 *
 * What stops it, in the order that matters for cost:
 *   - the search ran out of matches;
 *   - it reached mail older than the rule looks at;
 *   - the rule was caught up last time and this window holds handled mail, so
 *     nothing older needs a look. That is every ordinary run: one search, the same
 *     cost as before this existed;
 *   - TRIAGE_SCAN_MAX_MATCHES, or too little of TRIAGE_SCAN_BUDGET_MS left for the
 *     next search. A growing search that fails keeps what the last one found.
 *
 * Reads only. Nothing is claimed here; the act loop's claim still decides.
 */
export async function scanForUnhandled(
  deps: TriageDeps,
  rule: TriageRuleRow,
  inbox: TriageInbox,
  filter: NormalizedSearch,
  cap: number,
  opts: { ownForwardHeader?: boolean; deadlineMs?: number } = {},
): Promise<TriageScan> {
  const startedMs = nowMs(deps);
  const startMs = ruleStartMs(rule, startedMs);
  const floorParsed = rule.deep_scan_floor ? Date.parse(rule.deep_scan_floor) : NaN;
  const floorMs = startMs === null && Number.isFinite(floorParsed) ? floorParsed : null;
  const searchFilter = startMs === null ? filter : narrowFilterToStart(filter, startMs);
  const searchOptions: TriageSearchOptions = {
    arrival: startMs !== null || floorMs !== null,
    ownForwardHeader: opts.ownForwardHeader === true,
  };
  const scanDeadline = Math.min(startedMs + TRIAGE_SCAN_BUDGET_MS, opts.deadlineMs ?? Infinity);

  const digests = new Map<string, string>();
  const seen = new Set<string>();
  const looked = new Set<string>();

  let window = Math.max(cap, TRIAGE_SCAN_FIRST_WINDOW);
  let kept: TriageMatch[] = [];
  let covered = false;
  let searches = 0;

  while (true) {
    const searchStartedMs = nowMs(deps);
    let found: TriageMatch[];
    try {
      found = await deps.search(inbox, searchFilter, window, searchOptions);
    } catch (error) {
      if (searches === 0) throw error;
      console.warn("[triage] scan_stopped_on_search_error", {
        rule_id: rule.id,
        error: redactErrorDetail(error),
      });
      break;
    }
    searches++;
    const page = found.slice(0, window);

    // A rule from before include_past_mail keeps the newest matches it always
    // saw, whatever their age, and goes no further back than its own creation.
    const belowFloor = (match: TriageMatch, index: number) => {
      if (floorMs === null || index < cap) return false;
      const arrived = matchArrivalMs(match);
      return !Number.isFinite(arrived) || arrived < floorMs;
    };
    kept = page.filter((match, index) => !isPastMail(match, startMs) && !belowFloor(match, index));

    for (const match of kept) {
      if (!digests.has(match.id)) digests.set(match.id, await deps.digest(match.id));
    }
    const fresh = kept.map((match) => digests.get(match.id) as string).filter((digest) => !looked.has(digest));
    if (fresh.length > 0 && deps.store.seenDigests) {
      try {
        for (const digest of await deps.store.seenDigests(rule.id, fresh)) seen.add(digest);
      } catch (error) {
        // The claim still refuses a duplicate. It only logs one more item.
        console.warn("[triage] seen_lookup_failed", { rule_id: rule.id, error: redactErrorDetail(error) });
      }
    }
    for (const digest of fresh) looked.add(digest);

    const holdsHandled = kept.some((match) => seen.has(digests.get(match.id) as string));
    if (
      page.length < window ||
      page.some((match) => isPastMail(match, startMs)) ||
      page.some(belowFloor) ||
      (rule.scan_drained_at && holdsHandled)
    ) {
      covered = true;
      break;
    }
    if (window >= TRIAGE_SCAN_MAX_MATCHES) {
      // Nothing to do in the newest matches we are willing to read. Reading them
      // again on every run will not change that.
      covered = kept.every((match) => seen.has(digests.get(match.id) as string));
      if (covered) console.info("[triage] scan_limit_reached", { rule_id: rule.id });
      break;
    }
    const searchMs = nowMs(deps) - searchStartedMs;
    if (nowMs(deps) + searchMs * TRIAGE_SCAN_GROWTH > scanDeadline) break;
    window = Math.min(window * TRIAGE_SCAN_GROWTH, TRIAGE_SCAN_MAX_MATCHES);
  }

  const unhandled = kept
    .map((match) => ({ match, digest: digests.get(match.id) as string }))
    .filter(({ digest }) => !seen.has(digest));
  // Oldest first, keeping the search's order where arrival is the same or unknown.
  const order = (m: TriageMatch) => {
    const arrived = matchArrivalMs(m);
    return Number.isFinite(arrived) ? arrived : 0;
  };
  unhandled.sort((a, b) => order(a.match) - order(b.match));

  return { matched: kept.length, handled: kept.length - unhandled.length, unhandled, covered };
}

// ---------------------------------------------------------------------------
// The dispatcher
// ---------------------------------------------------------------------------

/**
 * Entry point for POST /triage-dispatch, called every minute by pg_cron.
 *
 * Modelled directly on `handleScheduledDispatch`: reclaim stale leases, claim
 * a bounded number of due rules one at a time, run each, return counters. The
 * one structural difference is the wall-clock budget, which exists because a
 * triage run does provider I/O per matched message rather than one send per row.
 */
export async function handleTriageDispatch(deps: TriageDeps): Promise<Response> {
  const startedMs = nowMs(deps);
  const nowIso = new Date(startedMs).toISOString();
  const store = deps.store;

  // ── Reclaim stale leases ──────────────────────────────────────────────────
  // FAIL FORWARD. The open run is marked failed and never re-queued, matching
  // the settled rule for a stale 'sending' scheduled_send and a stuck
  // 'executing' bulk_plan: a partially applied run may already have moved half
  // its matches, and re-running it is not obviously safe for the rest.
  const staleCutoff = new Date(startedMs - TRIAGE_STALE_LEASE_MS).toISOString();
  let reclaimed = 0;
  try {
    const stale = await store.listStaleLeases(staleCutoff);
    for (const row of stale) {
      await store.reclaimStaleLease(row.id, nowIso, staleCutoff);
      reclaimed++;
    }
  } catch (error) {
    // Non-fatal: log and continue to the due rules below, exactly as the
    // scheduled-send dispatcher does with its own reclaim.
    console.warn("[triage-dispatch] stale lease reclaim failed:", redactErrorDetail(error));
  }

  let ran = 0;
  let failedRuns = 0;
  let paused = 0;
  let claimedCount = 0;
  let budgetExhausted = false;
  let lastInboxId: string | null = null;

  while (claimedCount < MAX_RULES_PER_INVOCATION) {
    if (nowMs(deps) - startedMs >= TRIAGE_TIME_BUDGET_MS) {
      // Return cleanly rather than being killed mid-rule. pg_cron re-invokes in
      // under a minute and the remaining rules are still due, so nothing is lost.
      budgetExhausted = true;
      break;
    }

    // This worker has started its share. What is left is still due, and the
    // next minute's calls go to a fresh worker (automation-worker.ts).
    if (deps.workerQuota && !deps.workerQuota.take()) {
      budgetExhausted = true;
      break;
    }

    // Who runs what is decided in the database, in one step. See claimNextRule.
    let rule: TriageRuleRow | null;
    try {
      rule = await store.claimNextRule(lastInboxId);
    } catch (error) {
      console.error("[triage-dispatch] could not claim a rule:", redactErrorDetail(error));
      if (claimedCount > 0) break;
      return new Response(
        JSON.stringify({ error: "db_error", detail: redactErrorDetail(error) }),
        { status: 500, headers: { "Content-Type": "application/json" } },
      );
    }
    if (!rule) {
      deps.workerQuota?.giveBack();
      break;
    }
    claimedCount++;
    lastInboxId = rule.inbox_id;

    // THE ALLOWANCE, BEFORE THE MAILBOX. A workspace with nothing left this
    // period gets its rule paused here, holding the lease we just won, rather
    // than being allowed to search, claim its first match and be refused on
    // the reservation. One RPC per due rule; an unmetered workspace (early
    // member, first week, paid) answers "allowed" and costs nothing more. The
    // implementation fails open, and so does this wrapper: a thrown check is
    // "allowed", never a rule failure.
    if (deps.checkAllowance) {
      let check: TriageAllowanceCheck = { allowed: true };
      try {
        check = await deps.checkAllowance(rule.workspace_id);
      } catch (error) {
        console.warn("[triage-dispatch] allowance check threw for rule", rule.id, redactErrorDetail(error));
      }
      if (!check.allowed) {
        try {
          await pauseRuleForPlanLimit(deps, rule, check.limit);
          paused++;
        } catch (error) {
          // The store threw mid-pause. Same rule as a throw out of
          // runTriageRule below: leave the lease to the stale sweep.
          console.error("[triage-dispatch] rule", rule.id, "pause threw:", redactErrorDetail(error));
        }
        continue;
      }
    }

    try {
      // The SAME budget the loop above gates on, handed down so the rule can
      // stop at a message boundary instead of being killed between two. The
      // check up here only ever decided whether to START another rule, which
      // is no protection at all against a single rule that outlasts the whole
      // invocation.
      const summary = await runTriageRule(deps, rule, "schedule", {
        deadlineMs: startedMs + TRIAGE_TIME_BUDGET_MS,
      });
      ran++;
      if (summary.status === "failed") failedRuns++;
    } catch (error) {
      // runTriageRule handles its own failures and always releases the lease, so
      // reaching here means the store itself threw. Leave the lease alone: the
      // stale-lease sweep is the correct owner of that case, and guessing at a
      // release here could race a run that is somehow still in flight.
      failedRuns++;
      console.error("[triage-dispatch] rule", rule.id, "threw:", redactErrorDetail(error));
    }
  }

  console.log(
    `[triage-dispatch] Done: ran=${ran} failed=${failedRuns} paused=${paused} ` +
      `reclaimed=${reclaimed} budget_exhausted=${budgetExhausted}`,
  );
  return new Response(
    JSON.stringify({
      ran,
      failed: failedRuns,
      paused,
      reclaimed,
      budget_exhausted: budgetExhausted,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

// ---------------------------------------------------------------------------
// The `automation` MCP tool
//
// A consolidated, action-based tool, matching the shape of every other tool on
// the surface. It manages RULES; it never runs one inline. The one action that
// touches a mailbox at all is `preview`, and it is read-only by construction:
// it runs the filter and reports what WOULD match, applying nothing.
//
// Everything here writes through the service-role client. `triage_rules` has a
// SELECT-only RLS policy for members by design (see the migration): a permissive
// UPDATE policy would let a browser flip `enabled`, rewrite `api_key_id` to
// borrow another key's authority, or forge scheduling state.
// ---------------------------------------------------------------------------

/** The result shape every index.ts tool handler returns. */
export interface TriageToolResult {
  result: {
    content: { type: string; text: string }[];
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  };
  logStatus: "success" | "error";
  logErrorCode: string | null;
}

export const AUTOMATION_ACTIONS = [
  "create",
  "list",
  "get",
  "update",
  "enable",
  "disable",
  "delete",
  "runs",
  "preview",
] as const;

export type AutomationActionName = typeof AUTOMATION_ACTIONS[number];

/** The subset of the Supabase client this section uses. Mirrors `BulkDb`. */
// deno-lint-ignore no-explicit-any
export interface AutomationDb { from(table: string): any }

export interface AutomationCaller {
  id: string;
  workspace_id: string;
  scopes: string[];
  /** Non-null = this key may only touch these inboxes. */
  inbox_ids: string[] | null;
}

export interface AutomationDeps {
  /** MUST be the service-role client: triage_rules has no member write policy. */
  db: AutomationDb;
  caller: AutomationCaller;
  /** Resolve `inbox_id` / `inbox` exactly as every other tool does. */
  resolveInbox(
    args: Record<string, unknown>,
  ): Promise<{ ok: true; inbox: TriageInbox } | { ok: false; message: string }>;
  /** Read-only dry run of a filter. Applies nothing. Sets `received_at` where it differs from `date`. */
  preview(inbox: TriageInbox, filter: NormalizedSearch, limit: number, onIncomplete: (note: string) => void): Promise<TriageMatch[]>;
  /** Where a person approves a held forward. Defaults to production's page. */
  approvalsUrl?: string;
  /**
   * The workspace's automations that currently run without approval, because an
   * owner or admin set a no-approval rule in the dashboard. Read-only. A failure or
   * its absence reads as none: the note then says "held", which is the safe side.
   */
  noApprovalCoverage?(): Promise<ReadonlySet<string>>;
  now?(): number;
}

function toolOk(payload: Record<string, unknown>): TriageToolResult {
  return {
    result: {
      content: [{ type: "text", text: JSON.stringify(payload) }],
      structuredContent: payload,
      isError: false,
    },
    logStatus: "success",
    logErrorCode: null,
  };
}

function toolErr(text: string, code: string): TriageToolResult {
  return {
    result: { content: [{ type: "text", text }], isError: true },
    logStatus: "error",
    logErrorCode: code,
  };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether the caller named a mailbox at all.
 *
 * Non-empty AFTER trimming, deliberately: `resolveInbox` trims too, so
 * `inbox_id: "  "` is nothing there and has to be nothing here, or a blank
 * string would suppress a perfectly good default and reinstate the very
 * "could not resolve the inbox" dead end this is here to remove.
 */
function hasInboxSelector(args: Record<string, unknown>): boolean {
  for (const key of ["inbox_id", "inbox"]) {
    const value = args[key];
    if (typeof value === "string" && value.trim() !== "") return true;
  }
  return false;
}

/** Columns safe to return to a model. Never the lease or internal counters raw.
 * The two pause columns are included so an agent reading `automation_list`
 * sees WHY an enabled rule has not run, instead of a next_run_at weeks out. */
export const AUTOMATION_PUBLIC_COLUMNS =
  "id, name, enabled, inbox_id, filter, action, interval_minutes, " +
  "max_messages_per_run, next_run_at, last_run_at, consecutive_failures, " +
  "disabled_reason, paused_reason, paused_until, created_at, updated_at, " +
  "include_past_mail, active_from";

/**
 * What loadAutomation reads: the public columns plus `api_key_id`, the key the
 * rule RUNS as, which the edit/enable paths compare against the caller and
 * which `publicAutomation` strips before anything reaches a model. Spelled out
 * as a literal (not built from the constant above) so self-host-schema.test.ts
 * can evaluate it; automation-inbox-allowlist.test.ts pins the two together.
 */
export const AUTOMATION_LOAD_COLUMNS =
  "id, name, enabled, inbox_id, filter, action, interval_minutes, " +
  "max_messages_per_run, next_run_at, last_run_at, consecutive_failures, " +
  "disabled_reason, paused_reason, paused_until, created_at, updated_at, " +
  "include_past_mail, active_from, api_key_id";

/**
 * Validates the create/update body as a whole.
 *
 * Deliberately validates the ACTION against the inbox's provider too: a label
 * an IMAP server cannot hold is not a runtime failure to discover five minutes
 * later in a run log, it is a rule that can never work, and the moment to say so
 * is when it is being written. The label ACTION itself works on every provider
 * (Gmail label, Outlook category, IMAP keyword); only the NAME is constrained,
 * and only on IMAP, where a keyword is an atom.
 */
/**
 * Why a stored filter is refused for the inbox it was written against.
 *
 * Its own sentence rather than buildUnappliedSearchRefusal's, because that one
 * speaks to an interactive caller holding a result ("nothing was searched and
 * no mail was touched") and this one speaks to somebody saving a rule that has
 * not run yet. The fact and the remedy are the same; the tense is not.
 */
export function unrunnableFilterMessage(
  provider: string,
  fields: readonly string[],
): string {
  const one = fields.length === 1;
  const list = fields.map((f) => `'${f}'`).join(", ");
  return (
    `filter: this inbox's provider (${SEARCH_DIALECT_LABELS[searchDialectFor(provider)]}) ` +
    `cannot apply ${list} to a search, so a rule using ` +
    `${one ? "it" : "them"} would run against every message matching the ` +
    `remaining criteria — a wider set than the filter describes — every time it ` +
    `fires, unattended. Save the rule with criteria this provider can run, or ` +
    `without ${list} if that wider set is the intent.`
  );
}

export function validateAutomationBody(
  args: Record<string, unknown>,
  inboxProvider: string | null,
  partial: boolean,
): TriageValidation<{
  name?: string;
  filter?: NormalizedSearch;
  action?: TriageAction;
  interval_minutes?: number;
  max_messages_per_run?: number;
  include_past_mail?: boolean;
}> {
  const out: Record<string, unknown> = {};

  if (args["name"] !== undefined || !partial) {
    const check = validateTriageName(args["name"]);
    if (!check.ok) return fail(check.error);
    out.name = check.value;
  }
  if (args["filter"] !== undefined || !partial) {
    const check = validateTriageFilter(args["filter"]);
    if (!check.ok) return fail(check.error);
    // A criterion this provider has no predicate for is refused HERE, when the
    // rule is being written, for the same reason the label name is: it is not a
    // runtime surprise to discover in a run log, it is a rule that can never do
    // what it says. And unlike an interactive search, where the widening costs
    // one extra call and is disclosed in the result, a rule re-runs unattended
    // every fifteen minutes and moves or deletes whatever it matched.
    //
    // F-04 (2026-09-20) found `has_attachment` dropped in silence on generic
    // IMAP. Stored as an automation filter, `{flagged: true, has_attachment:
    // true, action: delete}` on an IMAP inbox is a rule that deletes every
    // flagged message in the mailbox, on a cadence, with nobody reading the
    // result. `inboxProvider` is null only where the caller could not be
    // resolved to an inbox at all, and there the filter is left to the
    // provider-agnostic checks above rather than guessed at.
    if (inboxProvider) {
      const unrunnable = unappliedSearchFields(check.value, inboxProvider);
      if (unrunnable.length > 0) return fail(unrunnableFilterMessage(inboxProvider, unrunnable));
    }
    out.filter = check.value;
  }
  if (args["action"] !== undefined || !partial) {
    const check = validateTriageAction(args["action"]);
    if (!check.ok) return fail(check.error);
    if (check.value.type === "label") {
      const target = labelTargetFor(inboxProvider, check.value.label);
      if (!target.ok) return fail(target.error);
    }
    out.action = check.value;
  }
  if (args["interval_minutes"] !== undefined || !partial) {
    const check = validateTriageInterval(args["interval_minutes"]);
    if (!check.ok) return fail(check.error);
    out.interval_minutes = check.value;
  }
  if (args["max_messages_per_run"] !== undefined) {
    const check = validateTriageMaxMessages(args["max_messages_per_run"]);
    if (!check.ok) return fail(check.error);
    out.max_messages_per_run = check.value;
  }
  if (args["include_past_mail"] !== undefined) {
    if (typeof args["include_past_mail"] !== "boolean") return fail("include_past_mail must be true or false.");
    out.include_past_mail = args["include_past_mail"];
  }
  return { ok: true, value: out };
}

/**
 * A one-line note when the provider will store the label under a different name
 * or a different noun from the one the caller typed.
 *
 * The rule stores the label VERBATIM, so it reads back as it was written, and
 * the provider seam derives the applied name at run time. That is the right
 * split, but it leaves the caller with no way to know that "Order updates"
 * reaches an IMAP mailbox as the keyword "Order_updates". This closes that gap
 * at the only moment it matters: when the rule is being written.
 */
function labelAppliedNote(action: TriageAction | undefined, provider: string | null): string | null {
  if (!action || action.type !== "label") return null;
  const target = labelTargetFor(provider, action.label);
  if (!target.ok || target.target.kind === "label") return null;
  const noun = target.target.kind === "category" ? "Outlook category" : "IMAP keyword";
  return `On this inbox the label is applied as the ${noun} '${target.target.applied_as}'.`;
}

/**
 * A one-line note when the rule's action does not do what its name suggests it
 * will do unattended.
 *
 * Only `forward` qualifies. A forward rule never transmits from the runner: it
 * writes a send_approval row and stops, whatever `inboxes.send_approval_required`
 * says, because "unattended" and "mail leaves the building" may not be combined.
 * The tool DESCRIPTION says so in capitals, and the create RESULT said only
 * "Created and DISABLED", which is where a model actually looks after the call.
 *
 * ADDED 2026-09-20 after a functional run: the label rule discloses its own
 * quirk at create time (labelAppliedNote, right above) and forward, which is the
 * one rule type whose action is visible to people outside the mailbox, disclosed
 * nothing. A caller that enables it and then reports "invoices are now being
 * forwarded" is wrong in a way nobody discovers until the approvals pile up.
 */
function forwardApprovalNote(
  action: TriageAction | undefined,
  approvalsUrl?: string,
  runsWithoutApproval = false,
): string | null {
  if (!action || action.type !== "forward") return null;
  if (runsWithoutApproval) {
    return (
      `Forwards from this rule to ${action.to.join(", ")} run without approval right now: an owner ` +
      "or admin has allowed those addresses with a no-approval rule in the dashboard. Change the " +
      "addresses and they wait for approval again. No tool or API key can set or widen a no-approval rule."
    );
  }
  return (
    "This forward rule is held for human approval: each match creates an approval a person " +
    "has to accept before anything is sent, whatever this inbox's approval setting says. " +
    "Nothing leaves the mailbox unattended unless an owner or admin allows every address " +
    "with a no-approval rule in the dashboard, and none covers this rule right now. " +
    forwardApprovalWhere(approvalsUrl)
  );
}

/** Which automations run without approval now. Anything going wrong reads as none. */
async function coveredAutomations(deps: AutomationDeps): Promise<ReadonlySet<string>> {
  try {
    return deps.noApprovalCoverage ? await deps.noApprovalCoverage() : new Set<string>();
  } catch (error) {
    console.warn("[automation] no_approval_coverage_failed", { error: redactErrorDetail(error) });
    return new Set<string>();
  }
}

/** A forward rule says whether it runs without approval. That, and nothing more. */
// deno-lint-ignore no-explicit-any
function withCoverage(rule: any, covered: ReadonlySet<string>): any {
  return rule?.action?.type === "forward"
    ? { ...rule, runs_without_approval: covered.has(String(rule.id)) }
    : rule;
}

const DEFAULT_APPROVALS_URL = "https://mcpemails.com/dashboard/approvals";

/** "24 hours", "7 days": how long a held forward waits, from the constant that decides it. */
export function approvalWindowText(ms: number): string {
  const hours = Math.round(ms / (60 * 60 * 1000));
  if (hours % 24 === 0) {
    const days = hours / 24;
    return days === 1 ? "24 hours" : `${days} days`;
  }
  return `${hours} hours`;
}

/** Where a person approves a held forward, and by when. Copy must match the code. */
export function forwardApprovalWhere(approvalsUrl: string = DEFAULT_APPROVALS_URL): string {
  return (
    `A workspace owner or admin approves each forward at ${approvalsUrl} , within ` +
    `${approvalWindowText(RULE_FORWARD_APPROVAL_TTL_MS)} of it being queued. After that it expires unsent. ` +
    "An AI assistant cannot approve one."
  );
}

/** Where a new rule starts, said when the rule is written and when it is turned on. */
function pastMailNote(rule: { include_past_mail?: unknown }): string {
  return rule.include_past_mail === true
    ? "It also acts on mail already in the inbox that matches the filter (include_past_mail is on)."
    : "It only acts on mail that arrives after it is first enabled. Mail already in the inbox " +
      "is left alone unless include_past_mail is set to true.";
}

/**
 * `inbox_id` / `inbox` on an action that names a rule by id is a CHECK, not a
 * selector: the rule carries its own inbox. Models send one because every
 * other tool takes one (15 refusals across 5 workspaces in ten days to
 * 2026-09-22). A selector naming a different inbox than the rule's means the
 * caller has a different rule in mind, so the call is refused and nothing is
 * changed. No selector: null, and the action runs exactly as before.
 */
async function ruleInboxMismatch(
  deps: AutomationDeps,
  // deno-lint-ignore no-explicit-any
  rule: any,
  args: Record<string, unknown>,
  verb: string,
): Promise<TriageToolResult | null> {
  const named = (key: string) => typeof args[key] === "string" && (args[key] as string).trim() !== "";
  if (!named("inbox_id") && !named("inbox")) return null;
  const resolved = await deps.resolveInbox(args);
  if (!resolved.ok) return toolErr(`automation ${verb}: ${resolved.message}`, "inbox_not_found");
  if (resolved.inbox.id !== rule.inbox_id) {
    return toolErr(
      `automation ${verb}: automation ${rule.id} belongs to a different inbox than ` +
        `${resolved.inbox.email_address ?? "the one named"}. Nothing was changed.`,
      "inbox_mismatch",
    );
  }
  return null;
}

/**
 * Whether the calling key may see a rule bound to `inboxId` at all.
 *
 * The key's inbox allow-list is the data-isolation mechanism every inbox-bound
 * tool enforces through resolveInboxArg, and a rule is inbox-bound data: its
 * filter, action and run history describe a mailbox. A rule on an inbox outside
 * the allow-list is therefore INVISIBLE to the key, exactly as the inbox itself
 * is: not listed, not loadable, and "not found" rather than "forbidden", so the
 * answer does not confirm that the rule exists. `!== null` rather than
 * `length > 0`, as everywhere else: an empty allow-list denies everything.
 * A rule with no inbox is visible only to an unrestricted key.
 */
export function automationVisibleToCaller(
  caller: AutomationCaller,
  inboxId: unknown,
): boolean {
  if (caller.inbox_ids === null) return true;
  return typeof inboxId === "string" && caller.inbox_ids.includes(inboxId);
}

/**
 * Loads one rule, scoped to the caller's workspace AND the caller's inbox
 * allow-list. Tenancy is never implicit.
 *
 * Also reads `api_key_id`, the key the rule RUNS as, which is internal and is
 * stripped by `publicAutomation` before anything is returned to a model.
 */
async function loadAutomation(
  deps: AutomationDeps,
  ruleId: string,
  // deno-lint-ignore no-explicit-any
): Promise<any | null> {
  const { data, error } = await deps.db
    .from("triage_rules")
    .select(AUTOMATION_LOAD_COLUMNS)
    .eq("id", ruleId)
    .eq("workspace_id", deps.caller.workspace_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error || !data) return null;
  if (!automationVisibleToCaller(deps.caller, data.inbox_id)) return null;
  return data;
}

/** The model-facing projection of a loaded rule: never the key it runs as. */
// deno-lint-ignore no-explicit-any
function publicAutomation(rule: any): Record<string, unknown> {
  const { api_key_id: _runsAs, ...rest } = rule ?? {};
  return rest;
}

/**
 * Re-binds a rule to the key that is editing or enabling it.
 *
 * The unattended runner executes a rule as its stored `api_key_id`, and
 * checkTriageAuthority checks THAT key's scopes and inbox allow-list on every
 * run. Before this, a second key could rewrite or re-enable a rule created by a
 * different (possibly unrestricted) key, and the rule then ran with the
 * creator's authority, not the editor's. So whoever last shaped or switched on
 * a rule is the key it runs as from then on: the runner re-checks the editor's
 * own scopes and allow-list, and a rule can never do more than the key that
 * last changed it may do.
 *
 * Returns the patch fragment to merge (empty when the caller already owns the
 * rule), or a refusal when the caller could not run the rule itself. Refusing
 * here, rather than re-binding and letting the next run fail with
 * `scope_denied`, keeps a rename by an under-scoped key from silently breaking
 * somebody else's working rule.
 */
function rebindToCaller(
  deps: AutomationDeps,
  // deno-lint-ignore no-explicit-any
  rule: any,
  effectiveAction: unknown,
  verb: string,
): { ok: true; patch: Record<string, unknown> } | { ok: false; result: TriageToolResult } {
  if (rule.api_key_id === deps.caller.id) return { ok: true, patch: {} };
  const check = validateTriageAction(effectiveAction);
  if (check.ok) {
    const needed = TRIAGE_ACTION_SCOPES[check.value.type];
    const missing = !deps.caller.scopes.includes(needed)
      ? needed
      : check.value.type === "draft_reply" && !deps.caller.scopes.includes("read:email")
      ? "read:email"
      : null;
    if (missing) {
      return {
        ok: false,
        result: toolErr(
          `automation ${verb}: this automation was set up with a different API key. ` +
            `Changing it makes it run as this key from now on, and this key does not ` +
            `hold the '${missing}' scope its action needs. Nothing was changed.`,
          "scope_denied",
        ),
      };
    }
  }
  return { ok: true, patch: { api_key_id: deps.caller.id } };
}

/**
 * Why `update` cannot use a rule's own inbox, worded for the actual cause.
 *
 * The rule was loaded through loadAutomation, which already applied the
 * caller's inbox allow-list, so the inbox is one this key may know about and
 * reading its status discloses nothing new. The visibility check is repeated
 * anyway so this can never become the place an out-of-list inbox is described.
 * The resolver only accepts an active, non-deleted inbox, so the common cause
 * for an owner key is a disconnected or removed mailbox, and saying "not
 * available to this key" there sends the user looking at key settings instead.
 */
async function unresolvedRuleInbox(
  deps: AutomationDeps,
  // deno-lint-ignore no-explicit-any
  rule: any,
): Promise<TriageToolResult> {
  if (!automationVisibleToCaller(deps.caller, rule.inbox_id) || typeof rule.inbox_id !== "string") {
    return toolErr("automation update: no automation with that id in this workspace.", "not_found");
  }
  const { data } = await deps.db
    .from("inboxes")
    .select("status, deleted_at, parked_at")
    .eq("id", rule.inbox_id)
    .eq("workspace_id", deps.caller.workspace_id)
    .maybeSingle();
  if (!data || data.deleted_at) {
    return toolErr(
      "automation update: this automation's inbox has been removed from the workspace, so the " +
        "rule can no longer run. Delete the automation (action 'delete'). Nothing was changed.",
      "inbox_removed",
    );
  }
  if (data.parked_at) {
    // Parked (parked-inbox.ts): the plan includes fewer inboxes. The rule is
    // paused, not broken, and resumes by itself when the inbox is restored.
    return toolErr(
      "automation update: this automation's inbox is parked because the workspace's MCPEmails " +
        "plan includes fewer inboxes than are connected. The automation is paused and resumes by " +
        "itself when the inbox is restored from the billing page. Nothing was changed.",
      "inbox_parked",
    );
  }
  if (data.status !== "active") {
    return toolErr(
      "automation update: this automation's inbox is disconnected. Reconnect it in the " +
        "dashboard, or disable or delete the automation. Nothing was changed.",
      "inbox_disconnected",
    );
  }
  return toolErr(
    "automation update: this automation's inbox could not be opened right now. Try again in a " +
      "moment. Nothing was changed.",
    "inbox_not_found",
  );
}

/** The one-line disclosure that a rule now runs as the calling key. */
const REBOUND_NOTE =
  "This automation was set up with a different API key; it now runs as this key, " +
  "with this key's scopes and inbox access.";

export async function runAutomationTool(
  action: string,
  rawArgs: unknown,
  deps: AutomationDeps,
): Promise<TriageToolResult> {
  if (typeof rawArgs !== "object" || rawArgs === null || Array.isArray(rawArgs)) {
    return toolErr("automation: arguments must be an object with an 'action'.", "-32602");
  }
  const rawObj = rawArgs as Record<string, unknown>;
  const nowIso = new Date(deps.now ? deps.now() : Date.now()).toISOString();

  // Normalize the rule's action key before anything reads it.
  //
  // The consolidated tool exposes it as `rule_action` because `action` is the
  // operation selector, and index.ts copies rule_action -> action on the way in.
  // But that copy only happens when the caller SUPPLIED rule_action: on an
  // update that changes only the name, `action` is still the literal string
  // "update", and treating that as a rule action produces a baffling error about
  // a missing action.type. So the rule action is whatever came in as
  // `rule_action`, or an `action` that is an object; a bare string is the
  // selector and is discarded here.
  const args: Record<string, unknown> = { ...rawObj };
  const ruleAction = rawObj["rule_action"] !== undefined
    ? rawObj["rule_action"]
    : (rawObj["action"] !== null && typeof rawObj["action"] === "object"
      ? rawObj["action"]
      : undefined);
  if (ruleAction === undefined) delete args["action"];
  else args["action"] = ruleAction;

  const ruleIdArg = typeof args["automation_id"] === "string" ? args["automation_id"].trim() : "";
  const needsId = ["get", "update", "enable", "disable", "delete", "runs"].includes(action);
  if (needsId && !UUID_RE.test(ruleIdArg)) {
    return toolErr("automation: a valid automation_id (UUID) is required for this action.", "-32602");
  }

  switch (action) {
    case "create": {
      const resolved = await deps.resolveInbox(args);
      if (!resolved.ok) return toolErr(`automation create: ${resolved.message}`, "inbox_not_found");
      const body = validateAutomationBody(args, resolved.inbox.provider, false);
      if (!body.ok) return toolErr(`automation create: ${body.error}`, "-32602");
      const needed = TRIAGE_ACTION_SCOPES[(body.value.action as TriageAction).type];
      if (!deps.caller.scopes.includes(needed)) {
        return toolErr(
          `automation create: this key needs the '${needed}' scope to create an ` +
            "automation with that action. The rule runs as this key, so it can never " +
            "do more than the key itself may do.",
          "scope_denied",
        );
      }
      const { data, error } = await deps.db
        .from("triage_rules")
        .insert({
          workspace_id: deps.caller.workspace_id,
          inbox_id: resolved.inbox.id,
          api_key_id: deps.caller.id,
          name: body.value.name,
          filter: body.value.filter,
          action: body.value.action,
          interval_minutes: body.value.interval_minutes,
          include_past_mail: body.value.include_past_mail === true,
          ...(body.value.max_messages_per_run !== undefined
            ? { max_messages_per_run: body.value.max_messages_per_run }
            : {}),
          // Rules are created OFF and next_run_at stays null until enable.
          // Enabling is always a separate, explicit act, so no unattended
          // mailbox work can begin as a side effect of creating a rule.
          enabled: false,
          next_run_at: null,
        })
        .select(AUTOMATION_PUBLIC_COLUMNS)
        .maybeSingle();
      if (error || !data) {
        return toolErr(`automation create: could not save the rule (${error?.code ?? "unknown"}).`, "db_error");
      }
      const createNote = labelAppliedNote(body.value.action, resolved.inbox.provider);
      const createCovered = await coveredAutomations(deps);
      const createRuns = createCovered.has(String((data as { id?: unknown }).id));
      const approvalNote = forwardApprovalNote(body.value.action, deps.approvalsUrl, createRuns);
      return toolOk({
        automation: withCoverage(data, createCovered),
        enabled: false,
        ...(createNote ? { label_applied_as: createNote } : {}),
        // Machine-readable half of the same statement, so a client does not
        // have to parse prose to know whether this rule can send on its own.
        ...(approvalNote ? { held_for_approval: !createRuns, runs_without_approval: createRuns } : {}),
        message:
          "Created and DISABLED. Nothing will run until you call automation with " +
          "action 'enable'. Call action 'preview' first to see what the filter matches." +
          (createNote ? ` ${createNote}` : "") +
          ` ${pastMailNote({ include_past_mail: body.value.include_past_mail })}` +
          (approvalNote ? ` ${approvalNote}` : ""),
      });
    }

    case "list": {
      // Scoped to the key's inbox allow-list IN THE QUERY, so the 100-row page
      // is a page of rules this key may see, and again on the rows returned,
      // so a builder that ignored the filter still cannot leak one.
      let query = deps.db
        .from("triage_rules")
        .select(AUTOMATION_PUBLIC_COLUMNS)
        .eq("workspace_id", deps.caller.workspace_id)
        .is("deleted_at", null);
      if (deps.caller.inbox_ids !== null) {
        if (deps.caller.inbox_ids.length === 0) return toolOk({ automations: [], count: 0 });
        query = query.in("inbox_id", deps.caller.inbox_ids);
      }
      // A named inbox narrows the list to its rules. Until 2026-12-13 list
      // took no inbox and said so in a note, while the shared inbox_id
      // description promised every action honours it; a caller asking for one
      // inbox's rules got the whole workspace's.
      if (hasInboxSelector(args)) {
        const resolved = await deps.resolveInbox(args);
        if (!resolved.ok) return toolErr(`automation list: ${resolved.message}`, "inbox_not_found");
        query = query.eq("inbox_id", resolved.inbox.id);
      }
      const { data, error } = await query
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) return toolErr("automation list: could not read automations.", "db_error");
      // deno-lint-ignore no-explicit-any
      const visible = ((data ?? []) as any[]).filter((row) =>
        automationVisibleToCaller(deps.caller, row?.inbox_id)
      );
      const listCovered = visible.some((row) => row?.action?.type === "forward")
        ? await coveredAutomations(deps)
        : new Set<string>();
      return toolOk({
        automations: visible.map((row) => withCoverage(row, listCovered)),
        count: visible.length,
      });
    }

    case "get": {
      const rule = await loadAutomation(deps, ruleIdArg);
      if (!rule) return toolErr("automation get: no automation with that id in this workspace.", "not_found");
      const getMismatch = await ruleInboxMismatch(deps, rule, args, "get");
      if (getMismatch) return getMismatch;
      return toolOk({ automation: withCoverage(publicAutomation(rule), await coveredAutomations(deps)) });
    }

    case "update": {
      const rule = await loadAutomation(deps, ruleIdArg);
      if (!rule) return toolErr("automation update: no automation with that id in this workspace.", "not_found");
      const updateMismatch = await ruleInboxMismatch(deps, rule, args, "update");
      if (updateMismatch) return updateMismatch;
      // The rule's own inbox has to resolve FOR THIS KEY. It used to be read
      // only for the provider, and a failure carried on with provider=null,
      // which both skipped the provider-specific filter checks and let the
      // write go ahead against an inbox the key could not touch.
      const resolved = await deps.resolveInbox({ inbox_id: rule.inbox_id });
      if (!resolved.ok) return await unresolvedRuleInbox(deps, rule);
      const provider = resolved.inbox.provider;
      const body = validateAutomationBody(args, provider, true);
      if (!body.ok) return toolErr(`automation update: ${body.error}`, "-32602");
      if (Object.keys(body.value).length === 0) {
        return toolErr("automation update: supply at least one of name, filter, action, interval_minutes, max_messages_per_run, include_past_mail.", "-32602");
      }
      if (body.value.action) {
        const needed = TRIAGE_ACTION_SCOPES[body.value.action.type];
        if (!deps.caller.scopes.includes(needed)) {
          return toolErr(`automation update: this key needs the '${needed}' scope for that action.`, "scope_denied");
        }
      }
      const updateRebind = rebindToCaller(deps, rule, body.value.action ?? rule.action, "update");
      if (!updateRebind.ok) return updateRebind.result;
      const { data, error } = await deps.db
        .from("triage_rules")
        .update({ ...body.value, ...updateRebind.patch })
        .eq("id", ruleIdArg)
        .eq("workspace_id", deps.caller.workspace_id)
        .is("deleted_at", null)
        .select(AUTOMATION_PUBLIC_COLUMNS)
        .maybeSingle();
      if (error || !data) return toolErr("automation update: could not save the change.", "db_error");
      const updateNote = labelAppliedNote(body.value.action, provider);
      const updateRebound = Object.keys(updateRebind.patch).length > 0;
      const updateCovered = await coveredAutomations(deps);
      const updateMessage = [
        updateNote,
        forwardApprovalNote(
          body.value.action,
          deps.approvalsUrl,
          updateCovered.has(String((data as { id?: unknown }).id)),
        ),
        body.value.include_past_mail !== undefined ? pastMailNote(body.value) : null,
        updateRebound ? REBOUND_NOTE : null,
      ]
        .filter((part): part is string => part !== null)
        .join(" ");
      return toolOk({
        automation: withCoverage(publicAutomation(data), updateCovered),
        ...(updateNote ? { label_applied_as: updateNote } : {}),
        ...(updateMessage ? { message: updateMessage } : {}),
      });
    }

    case "enable": {
      const rule = await loadAutomation(deps, ruleIdArg);
      if (!rule) return toolErr("automation enable: no automation with that id in this workspace.", "not_found");
      const enableMismatch = await ruleInboxMismatch(deps, rule, args, "enable");
      if (enableMismatch) return enableMismatch;
      // Re-validate before letting it loose. A rule may have been written when
      // the key held a scope it has since lost, and enabling is the moment that
      // matters, because it is the moment unattended work becomes possible.
      const actionCheck = validateTriageAction(rule.action);
      if (!actionCheck.ok) return toolErr(`automation enable: the stored action is invalid (${actionCheck.error})`, "invalid_action");
      const needed = TRIAGE_ACTION_SCOPES[actionCheck.value.type];
      if (!deps.caller.scopes.includes(needed)) {
        return toolErr(`automation enable: this key needs the '${needed}' scope to enable that action.`, "scope_denied");
      }
      // Enabling is the moment unattended work becomes possible, so it is also
      // the moment the rule is bound to the key doing it (see rebindToCaller).
      const enableRebind = rebindToCaller(deps, rule, rule.action, "enable");
      if (!enableRebind.ok) return enableRebind.result;
      const { data, error } = await deps.db
        .from("triage_rules")
        .update({
          ...enableRebind.patch,
          enabled: true,
          disabled_reason: null,
          consecutive_failures: 0,
          // Due immediately, so enabling has a visible effect within a minute
          // rather than one cadence later. Read the clock again here: the
          // trigger stamps active_from at this update, and nowIso (taken
          // before the loads above) put next_run_at about a second before it.
          next_run_at: new Date(deps.now ? deps.now() : Date.now()).toISOString(),
        })
        .eq("id", ruleIdArg)
        .eq("workspace_id", deps.caller.workspace_id)
        .is("deleted_at", null)
        .select(AUTOMATION_PUBLIC_COLUMNS)
        .maybeSingle();
      if (error || !data) return toolErr("automation enable: could not enable the automation.", "db_error");
      const enableCovered = await coveredAutomations(deps);
      return toolOk({
        automation: withCoverage(publicAutomation(data), enableCovered),
        enabled: true,
        // next_run_at is the moment it became due (now), not a run that has
        // happened; without this an agent read it as already run (blind test,
        // 2026-12-13). Scheduler behaviour is unchanged.
        first_run: ENABLE_FIRST_RUN_NOTE,
        message: [
          pastMailNote(data),
          forwardApprovalNote(
            actionCheck.value,
            deps.approvalsUrl,
            enableCovered.has(String((data as { id?: unknown }).id)),
          ),
          Object.keys(enableRebind.patch).length > 0 ? REBOUND_NOTE : null,
        ].filter((part): part is string => part !== null).join(" "),
      });
    }

    case "disable": {
      // Always loaded first: the load is what applies the key's inbox
      // allow-list, so a key cannot switch off a rule on an inbox it cannot see.
      const disableRule = await loadAutomation(deps, ruleIdArg);
      if (!disableRule) return toolErr("automation disable: no automation with that id in this workspace.", "not_found");
      const disableMismatch = await ruleInboxMismatch(deps, disableRule, args, "disable");
      if (disableMismatch) return disableMismatch;
      const { data, error } = await deps.db
        .from("triage_rules")
        .update({ enabled: false, next_run_at: null, disabled_reason: "Disabled by request." })
        .eq("id", ruleIdArg)
        .eq("workspace_id", deps.caller.workspace_id)
        .is("deleted_at", null)
        .select(AUTOMATION_PUBLIC_COLUMNS)
        .maybeSingle();
      if (error || !data) return toolErr("automation disable: no automation with that id in this workspace.", "not_found");
      // NOTE: a run already in flight is NOT cancelled. It holds a lease and
      // will finish its current batch, then release with next_run_at set and
      // enabled false, so nothing further is scheduled. Killing a run mid-way
      // would leave a partially applied batch with no record of where it stopped.
      return toolOk({
        automation: data,
        enabled: false,
        message: "Disabled. A run already in progress finishes its current batch; nothing further is scheduled.",
      });
    }

    case "delete": {
      // SOFT delete. Run history outlives the rule on purpose: it is the record
      // of what was done to a mailbox, and it is exactly what a user goes
      // looking for after the fact.
      // Always loaded first, for the same allow-list reason as disable.
      const deleteRule = await loadAutomation(deps, ruleIdArg);
      if (!deleteRule) return toolErr("automation delete: no automation with that id in this workspace.", "not_found");
      const deleteMismatch = await ruleInboxMismatch(deps, deleteRule, args, "delete");
      if (deleteMismatch) return deleteMismatch;
      const { data, error } = await deps.db
        .from("triage_rules")
        .update({ deleted_at: nowIso, enabled: false, next_run_at: null })
        .eq("id", ruleIdArg)
        .eq("workspace_id", deps.caller.workspace_id)
        .is("deleted_at", null)
        .select("id, name")
        .maybeSingle();
      if (error || !data) return toolErr("automation delete: no automation with that id in this workspace.", "not_found");
      return toolOk({
        deleted: true,
        automation_id: data.id,
        message: "Automation deleted. Its run history is kept, because it is the record of what was done to the mailbox.",
      });
    }

    case "runs": {
      const limitArg = typeof args["limit"] === "number" ? args["limit"] : 20;
      const limit = Math.min(Math.max(Math.trunc(limitArg) || 20, 1), 100);
      const rule = await loadAutomation(deps, ruleIdArg);
      if (!rule) return toolErr("automation runs: no automation with that id in this workspace.", "not_found");
      const runsMismatch = await ruleInboxMismatch(deps, rule, args, "runs");
      if (runsMismatch) return runsMismatch;
      const { data, error } = await deps.db
        .from("triage_runs")
        .select("id, status, trigger, started_at, completed_at, duration_ms, matched, processed, succeeded, queued, failed, skipped, error_code, error_detail")
        .eq("rule_id", ruleIdArg)
        .eq("workspace_id", deps.caller.workspace_id)
        .order("started_at", { ascending: false })
        .limit(limit);
      if (error) return toolErr("automation runs: could not read the run history.", "db_error");
      return toolOk({ automation_id: ruleIdArg, runs: data ?? [], count: (data ?? []).length });
    }

    case "preview": {
      // A DRY RUN. It runs the filter and reports what would match right now,
      // and applies nothing: it never claims a message in the dedupe ledger,
      // never writes a run, and never calls applyAction. That is what makes it
      // safe to offer before a rule is enabled, which is precisely when a user
      // most wants to know what a filter does.
      // ORDER MATTERS, and getting it wrong was the defect a live test caught on
      // 2026-09-20. The inbox used to be resolved FIRST, from `args` alone, so
      //
      //     automation_read {action: "preview", automation_id: "1ac73f1c-…"}
      //
      // failed on a key with six inboxes with "could not resolve the inbox. Call
      // inbox_list for the inbox_id." — while the stored rule being previewed
      // carried `inbox_id: "1245c938-…"` all along, and `action: "get"` and
      // `action: "list"` both returned it. The server was asking the caller for
      // a value it already held, and the error misdirected on top: calling
      // inbox_list does nothing, you have to PASS the id.
      //
      // So the rule is loaded first and its own inbox is the default selector,
      // exactly as `update` has always done. An explicit `inbox_id`/`inbox` is
      // still honoured — previewing a stored filter against a different mailbox
      // ("what would this rule catch in my other account?") is a legitimate
      // read-only question, it is what the caller literally asked for, and the
      // result reports `inbox_id`, so which mailbox ran is never in doubt.
      let filter: NormalizedSearch;
      const selector: Record<string, unknown> = args;
      let defaultSelector: Record<string, unknown> | null = null;
      // What Preview marks as past mail: the stored rule's start, or for an unsaved
      // filter the same default a new rule gets. `include_past_mail` asks "what if".
      let startRule: Pick<TriageRuleRow, "include_past_mail" | "active_from"> = { include_past_mail: false };

      if (args["automation_id"] !== undefined) {
        if (!UUID_RE.test(ruleIdArg)) return toolErr("automation preview: automation_id must be a UUID.", "-32602");
        const rule = await loadAutomation(deps, ruleIdArg);
        if (!rule) return toolErr("automation preview: no automation with that id in this workspace.", "not_found");
        const check = validateTriageFilter(rule.filter);
        if (!check.ok) return toolErr(`automation preview: the stored filter is invalid (${check.error})`, "invalid_filter");
        filter = check.value;
        startRule = { include_past_mail: rule.include_past_mail, active_from: rule.active_from };
        if (!hasInboxSelector(args) && rule.inbox_id) {
          defaultSelector = { inbox_id: rule.inbox_id };
        }
      } else {
        const check = validateTriageFilter(args["filter"]);
        if (!check.ok) return toolErr(`automation preview: ${check.error}`, "-32602");
        filter = check.value;
      }

      const resolved = await deps.resolveInbox(defaultSelector ?? selector);
      if (!resolved.ok) {
        // Only an UNSAVED filter can reach this with nothing to fall back on,
        // and there an inbox selector genuinely is required: there is no record
        // that knows which mailbox the caller means. Say that, rather than
        // repeating the resolver's generic complaint on its own.
        const needsSelector = defaultSelector === null && args["automation_id"] === undefined
          ? " Previewing an unsaved filter needs an inbox: pass inbox_id (or inbox)." +
            " Previewing a stored rule by automation_id does not — it uses the rule's own inbox."
          : "";
        return toolErr(`automation preview: ${resolved.message}${needsSelector}`, "inbox_not_found");
      }

      const capArg = typeof args["max_messages_per_run"] === "number"
        ? args["max_messages_per_run"]
        : 25;
      const cap = Math.min(Math.max(Math.trunc(capArg) || 25, TRIAGE_MIN_MESSAGES_PER_RUN), TRIAGE_MAX_MESSAGES_PER_RUN);

      // Computed from the filter and the inbox's own provider, before the
      // search runs, so the disclosure is attached whatever the search returns
      // — including an empty match set, where "0 matched" would otherwise read
      // as a confident answer about a criterion that was never applied.
      const unapplied = unappliedSearchFields(filter, resolved.inbox.provider);
      const previewNotes = unapplied.length > 0
        ? [buildUnappliedSearchNote(resolved.inbox.provider, unapplied)]
        : [];

      if (typeof args["include_past_mail"] === "boolean") {
        startRule = { ...startRule, include_past_mail: args["include_past_mail"] };
      }
      const startMs = ruleStartMs(startRule, deps.now ? deps.now() : Date.now());

      let matches: TriageMatch[];
      let incompleteNote = "";
      try {
        matches = await deps.preview(resolved.inbox, filter, cap, (note) => {
          incompleteNote = note;
          previewNotes.push(note);
        });
      } catch (error) {
        return toolErr(`automation preview: the search failed (${redactErrorDetail(error)}).`, "search_failed");
      }
      const pastCount = matches.filter((m) => isPastMail(m, startMs)).length;
      return toolOk({
        applied: false,
        inbox_id: resolved.inbox.id,
        matched: matches.length,
        capped_at: cap,
        // Redacted exactly as a run log entry would be, so the preview and the
        // history a user later reads say the same thing about the same message.
        matches: matches.map((m) => ({
          subject: redactForRunLog(m.subject),
          from: redactForRunLog(m.from_email),
          date: m.date,
          folder: m.folder ?? null,
          ...(isPastMail(m, startMs) ? { past_mail: true } : {}),
        })),
        ...(pastCount > 0 ? { past_mail_count: pastCount } : {}),
        untrusted_content: true,
        ...(incompleteNote ? { incomplete: true } : {}),
        message: (incompleteNote ? incompleteNote + " " : "") +
          "Dry run. Nothing was changed and no message was claimed in the deduplication ledger." +
          (pastCount > 0
            ? ` ${pastCount} of these arrived before this rule's start and will not run ` +
              "unless include_past_mail is true."
            : ""),
        // A preview DISCLOSES where create/update refuses. It changes nothing,
        // so the read-only reasoning in consolidated-arguments.ts applies, and
        // it is the one surface on which a caller can see what the provider
        // will actually match before being told the rule cannot be saved. Under
        // F-04 (2026-09-20) this preview would have reported the wider match
        // set as though the filter had been honoured, with nothing to say so.
        ...(previewNotes.length > 0 ? { notes: previewNotes } : {}),
      });
    }

    default:
      return toolErr(
        `automation: unknown action '${neutralizeText(String(action)).slice(0, 40)}'. ` +
          `Available: ${AUTOMATION_ACTIONS.join(", ")}.`,
        "-32602",
      );
  }
}
