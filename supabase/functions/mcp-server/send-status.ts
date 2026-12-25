// ---------------------------------------------------------------------------
// "Did this send happen?" (MCPE-21)
//
// A caller that sends with an `idempotency_key` and then loses the answer (a
// timeout, a dropped connection, a crashed script) has one safe move today:
// retry the identical call with the identical key, which replays. But a
// caller that is not sure it still has the identical arguments, or that only
// wants to KNOW, had nothing: searching Sent by Message-ID was the workaround.
//
// `email_read { action: "send_status" }` answers from our own records and
// never touches the mail provider, so asking cannot send anything:
//
//   - every outbound call (email_send, email_reply, email_forward, draft_send,
//     schedule_create) gets a `send_id`, returned in its result and written to
//     its activity_log row with the provider message id, the HMAC of its
//     idempotency key, and the approval or scheduled send it created;
//   - a held send is followed to its approval, and an approved or scheduled
//     one to the scheduled_sends row that delivered it;
//   - a call still running is answered from the idempotency ledger, which is
//     written before the send starts and the activity row only after it ends.
//
// This file is the pure part: given the rows, what is the answer. The reads
// live in index.ts (executeSendStatus). Never content: the rows hold ids,
// times and outcome codes only, and so does the answer.
// ---------------------------------------------------------------------------

/** The outbound dispatch names that get a send_id. */
export const SEND_STATUS_OPERATIONS: ReadonlySet<string> = new Set([
  "email_send",
  "email_reply",
  "email_forward",
  "draft_send",
  "schedule_create",
]);

/**
 * sent         the mail server accepted it.
 * in_progress  the call is still running; ask again shortly.
 * held         waiting for a person to approve it.
 * scheduled    queued for a later time (or approved and about to go).
 * cancelled    a scheduled send cancelled before its time.
 * rejected     refused before anything was sent (a rule, a limit, a person).
 * failed       the mail server refused it before taking the message.
 * unknown      it may have reached the mail server; check Sent.
 * not_found    no send with this key or id is on record for this caller.
 */
export type SendStatus =
  | "sent"
  | "in_progress"
  | "held"
  | "scheduled"
  | "cancelled"
  | "rejected"
  | "failed"
  | "unknown"
  | "not_found";

const UNKNOWN_SEND_GUIDANCE = "A missing Sent copy does not rule out delivery. Confirm with the recipient or mail provider before resending.";

/** Error codes that mean the provider never took the message. */
export const NOT_TRANSMITTED_ERROR_CODES: ReadonlySet<string> = new Set(["provider_not_sent"]);
/** Error codes that leave delivery open, as the idempotency ledger does. */
export const MAYBE_TRANSMITTED_ERROR_CODES: ReadonlySet<string> = new Set(["provider_error", "-32603"]);

/** One activity_log row of an outbound call, as executeSendStatus reads it. */
export interface SendActivityRow {
  send_id: string;
  tool_name: string;
  status: string;
  error_code: string | null;
  message_id: string | null;
  approval_id: string | null;
  scheduled_send_id: string | null;
  created_at: string;
  inbox_address?: string | null;
}

export interface ApprovalRow {
  status: string;
  decided_at?: string | null;
  expires_at?: string | null;
  dispatch_scheduled_send_id?: string | null;
}

export interface ScheduledRow {
  status: string;
  send_at?: string | null;
  sent_at?: string | null;
}

/** An idempotency ledger row for the caller's own key. */
export interface LedgerRow {
  operation: string;
  status: string;
  created_at?: string | null;
  completed_at?: string | null;
  result_snapshot?: Record<string, unknown> | null;
}

export interface SendStatusAnswer {
  status: SendStatus;
  /** true: it went out. false: it did not and will not. null: not decided or not known. */
  sent: boolean | null;
  /** True only when nothing was or will be sent under this record. */
  safe_to_send_again: boolean;
  send_id: string | null;
  operation: string | null;
  inbox: string | null;
  message_id: string | null;
  /** When the call was made (ISO 8601 UTC). */
  requested_at: string | null;
  /** When the mail server accepted it, when known (ISO 8601 UTC). */
  sent_at: string | null;
  scheduled_for: string | null;
  approval_id: string | null;
  scheduled_send_id: string | null;
  error_code: string | null;
  /** The held request this one replaced. Only when a person put it back up for approval. */
  renewed_from_approval_id?: string;
  message: string;
}

const DO_NOT_RESEND = "Do not send it again.";

function base(row: SendActivityRow | null): Omit<SendStatusAnswer, "status" | "sent" | "safe_to_send_again" | "message"> {
  return {
    send_id: row?.send_id ?? null,
    operation: row?.tool_name ?? null,
    inbox: row?.inbox_address ?? null,
    message_id: row?.message_id ?? null,
    requested_at: row?.created_at ?? null,
    sent_at: null,
    scheduled_for: null,
    approval_id: row?.approval_id ?? null,
    scheduled_send_id: row?.scheduled_send_id ?? null,
    error_code: row?.error_code ?? null,
  };
}

function sentMessage(at: string | null, messageId: string | null): string {
  const when = at ? `Sent at ${at}` : "Sent";
  const id = messageId ? `, message_id ${messageId}` : "";
  return `${when}${id}. ${DO_NOT_RESEND}`;
}

/** The answer for a scheduled_sends row (a schedule_create, or an approved send). */
function fromScheduled(
  common: ReturnType<typeof base>,
  scheduled: ScheduledRow,
  scheduledSendId: string,
): SendStatusAnswer {
  const out = { ...common, scheduled_send_id: scheduledSendId, scheduled_for: scheduled.send_at ?? null };
  switch (scheduled.status) {
    case "sent":
      return { ...out, status: "sent", sent: true, safe_to_send_again: false, sent_at: scheduled.sent_at ?? null, message: sentMessage(scheduled.sent_at ?? null, out.message_id) };
    case "cancelled":
      return { ...out, status: "cancelled", sent: false, safe_to_send_again: true, message: "Cancelled before it was sent. Nothing was sent." };
    case "error":
      return { ...out, status: "failed", sent: false, safe_to_send_again: true, message: "The scheduled send failed and was not delivered. Nothing was sent." };
    case "sending":
      return { ...out, status: "in_progress", sent: null, safe_to_send_again: false, message: `Being sent right now. Check again in a minute. ${DO_NOT_RESEND}` };
    default:
      return { ...out, status: "scheduled", sent: null, safe_to_send_again: false, message: `Queued${out.scheduled_for ? ` for ${out.scheduled_for}` : ""}. It goes out on its own. ${DO_NOT_RESEND}` };
  }
}

/**
 * The answer for one logged outbound call, followed through its approval and
 * its scheduled send when it has them. `approval` and `scheduled` are the rows
 * the call points at (null when it points at none, or the row is gone).
 */
export function resolveSendStatus(
  row: SendActivityRow,
  approval: ApprovalRow | null,
  scheduled: ScheduledRow | null,
): SendStatusAnswer {
  const common = base(row);

  if (row.status !== "success") {
    const code = row.error_code ?? null;
    if (code === "provider_smtp_rate_limited") {
      return { ...common, status: "failed", sent: false, safe_to_send_again: false, message: "Not sent. The mail server temporarily refused this attempt. Wait for the sending limit to clear and check earlier attempts before resending." };
    }
    if (code === "provider_ip_blocked") {
      return { ...common, status: "failed", sent: false, safe_to_send_again: true, message: "Not sent. The provider blocked the sending IP. Use webmail or contact the provider before retrying." };
    }
    if (code && MAYBE_TRANSMITTED_ERROR_CODES.has(code)) {
      return { ...common, status: "unknown", sent: null, safe_to_send_again: false, message: "The call ended with an error after the message was handed to the mail server, so it may have been sent. " + UNKNOWN_SEND_GUIDANCE };
    }
    if (code && NOT_TRANSMITTED_ERROR_CODES.has(code)) {
      return { ...common, status: "failed", sent: false, safe_to_send_again: true, message: "The mail server refused it before taking the message. Nothing was sent." };
    }
    return { ...common, status: "rejected", sent: false, safe_to_send_again: true, message: "Refused before anything was sent. Nothing was sent." };
  }

  if (row.approval_id) {
    const a = approval;
    if (!a) {
      return { ...common, status: "unknown", sent: null, safe_to_send_again: false, message: "It was held for approval and the approval is no longer on record. " + UNKNOWN_SEND_GUIDANCE };
    }
    if (a.status === "pending") {
      return { ...common, status: "held", sent: null, safe_to_send_again: false, message: `Waiting for approval${a.expires_at ? ` until ${a.expires_at}` : ""}. It is sent only if a person approves it. ${DO_NOT_RESEND}` };
    }
    if (a.status === "rejected" || a.status === "cancelled" || a.status === "expired") {
      return { ...common, status: "rejected", sent: false, safe_to_send_again: true, message: `The approval was ${a.status}. Nothing was sent.` };
    }
    // Approved: delivered by the scheduled send it bound.
    const scheduledId = a.dispatch_scheduled_send_id ?? row.scheduled_send_id;
    if (scheduledId && scheduled) return fromScheduled(common, scheduled, scheduledId);
    return { ...common, status: "scheduled", sent: null, safe_to_send_again: false, message: `Approved and about to be sent. Check again in a minute. ${DO_NOT_RESEND}` };
  }

  if (row.tool_name === "schedule_create" && row.scheduled_send_id) {
    if (scheduled) return fromScheduled(common, scheduled, row.scheduled_send_id);
    return { ...common, status: "unknown", sent: null, safe_to_send_again: false, message: "It was scheduled and the scheduled send is no longer on record. " + UNKNOWN_SEND_GUIDANCE };
  }

  return { ...common, status: "sent", sent: true, safe_to_send_again: false, sent_at: row.created_at, message: sentMessage(row.created_at, row.message_id) };
}

/**
 * A held send that expired (or, for a rule's forward, failed unsent) and that a
 * person put back up for approval: `answer` is about the new request, and says so.
 */
export function renewedAnswer(answer: SendStatusAnswer, originalApprovalId: string): SendStatusAnswer {
  return {
    ...answer,
    renewed_from_approval_id: originalApprovalId,
    message: `A person put this email back up for approval as a new request (approval_id ${answer.approval_id}). ${answer.message}`,
  };
}

/**
 * The answer from the idempotency ledger alone: a call still running (the
 * activity row is written only after it ends), or a settled one whose activity
 * row could not be found.
 */
export function resolveFromLedger(ledger: LedgerRow): SendStatusAnswer {
  const snap = ledger.result_snapshot ?? {};
  const str = (k: string) => (typeof snap[k] === "string" ? snap[k] as string : null);
  const common = {
    ...base(null),
    send_id: str("send_id"),
    operation: ledger.operation,
    message_id: str("message_id"),
    requested_at: ledger.created_at ?? null,
    approval_id: str("approval_id"),
    scheduled_send_id: ledger.operation === "schedule_create" ? str("id") : null,
  };
  switch (ledger.status) {
    case "processing":
      return { ...common, status: "in_progress", sent: null, safe_to_send_again: false, message: `This send is still running. Check again in a minute. ${DO_NOT_RESEND}` };
    case "pending_approval":
      return { ...common, status: "held", sent: null, safe_to_send_again: false, message: `Waiting for approval. It is sent only if a person approves it. ${DO_NOT_RESEND}` };
    case "succeeded": {
      const at = str("sent_at") ?? ledger.completed_at ?? null;
      if (ledger.operation === "schedule_create") {
        return { ...common, status: "scheduled", sent: null, safe_to_send_again: false, scheduled_for: str("send_at"), message: `Queued for a later time. ${DO_NOT_RESEND}` };
      }
      return { ...common, status: "sent", sent: true, safe_to_send_again: false, sent_at: at, message: sentMessage(at, common.message_id) };
    }
    case "failed":
      return { ...common, status: "rejected", sent: false, safe_to_send_again: true, message: "Refused before anything was sent. Nothing was sent." };
    default:
      return { ...common, status: "unknown", sent: null, safe_to_send_again: false, message: "It may have reached the mail server. " + UNKNOWN_SEND_GUIDANCE };
  }
}

/** The answer when nothing matches. */
export function notFoundAnswer(by: "idempotency_key" | "send_id", retentionDays: number | null): SendStatusAnswer {
  const window = retentionDays ? ` in the last ${retentionDays} days` : "";
  const what = by === "idempotency_key" ? "this idempotency_key" : "this send_id";
  return {
    ...base(null),
    status: "not_found",
    sent: false,
    safe_to_send_again: true,
    message:
      `No send with ${what} is on record for you${window}. Every send made through MCPEmails is recorded ` +
      "when it starts, so nothing was sent under it. A key is matched exactly, case included.",
  };
}

/** Value check for a send_id argument. */
export function isSendId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/**
 * Put `send_id` on an outbound tool result, in `structuredContent` and in the
 * mirrored JSON text block when content[0] is exactly its serialization (the
 * same rule result-notes.ts follows). Errors carry it too: an `unknown` send
 * is exactly the one a caller wants to look up later. Never overwrites a
 * `send_id` already there (a replay repeats the original's).
 */
export function attachSendId(response: unknown, sendId: string): void {
  if (!response || typeof response !== "object") return;
  const result = (response as { result?: unknown }).result;
  if (!result || typeof result !== "object") return;
  const r = result as { content?: unknown; structuredContent?: unknown };
  const structured = r.structuredContent;
  if (!structured || typeof structured !== "object" || Array.isArray(structured)) return;
  const payload = structured as Record<string, unknown>;
  if (typeof payload.send_id === "string") return;
  const content = Array.isArray(r.content) ? r.content : null;
  const first = content && content[0] && typeof content[0] === "object" ? content[0] as { text?: unknown } : null;
  let indent: number | null = null;
  if (first && typeof first.text === "string") {
    if (first.text === JSON.stringify(payload)) indent = 0;
    else if (first.text === JSON.stringify(payload, null, 2)) indent = 2;
  }
  payload.send_id = sendId;
  if (first && indent !== null) {
    first.text = indent === 0 ? JSON.stringify(payload) : JSON.stringify(payload, null, indent);
  }
}

/** The provider message id and created ids a result carries, for the activity row. */
export function sendFactsFromResult(
  operation: string,
  response: unknown,
): { messageId: string | null; scheduledSendId: string | null } {
  const result = response && typeof response === "object" ? (response as { result?: unknown }).result : null;
  const structured = result && typeof result === "object"
    ? (result as { structuredContent?: unknown }).structuredContent
    : null;
  if (!structured || typeof structured !== "object" || Array.isArray(structured)) {
    return { messageId: null, scheduledSendId: null };
  }
  const p = structured as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.length > 0 && v.length <= 998 ? v : null);
  return {
    messageId: str(p.message_id),
    scheduledSendId: operation === "schedule_create" && isSendId(p.id) ? p.id as string : null,
  };
}
