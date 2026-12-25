import { canDecide, forwardAllowance, isExpired } from './decide';
import { draftIsStale } from './fetch-original';
import {
  forwardAgainWindowOpen, queueAgain, ruleDeleted, RULE_FORWARD_APPROVAL_TTL_MS, sameMessageConflict,
} from './forward-again';
import { draftSnapshotFrom, isUnsendableLegacyDraft, readPayload, readSummary } from './payload';
import { storedApprovalWindowHours } from './window';
import { RECIPIENT_RULE_HOLD_REASON } from './access';
import { storedRecipientDomains } from '@/lib/workspace/recipient-rule';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Puts a request that expired unsent back up for approval, from the phone.
 *
 * "Forward again" (forward-again.ts) for every kind of held send, and only for
 * expired ones. The same safety holds: the message is copied as encrypted, the
 * caller can supply nothing but a new time for a send whose time has passed, and
 * the result is a NEW PENDING request that a person has to approve. Renewing
 * sends nothing.
 *
 * ONE AT A TIME. The unique index on `reforward_of` allows one new request per
 * expired one, across taps, phones and the dashboard's Forward again. If that one
 * expires too, it is the one to renew.
 *
 * NEVER AUTOMATIC. no_approval_auto_decide refuses a row with `reforward_of`.
 *
 * HOW LONG. Retention empties the message 7 days after the deadline. That is not
 * extended: later than that there is nothing to renew.
 *
 * As for a new request, a frozen workspace, a used-up allowance and the recipient
 * rule apply as they are now, not as they were when the send was first held.
 */

export type RenewFailure =
  | 'not_expired' | 'gone' | 'handled' | 'late' | 'paused' | 'limit' | 'not_allowed'
  | 'key_gone' | 'draft_changed' | 'refused' | 'write_failed';

export type RenewOutcome = { ok: true; id: string } | { ok: false; code: RenewFailure; status: number };

const fail = (code: RenewFailure, status = 409): RenewOutcome => ({ ok: false, code, status });

/** A send has to be at least this far ahead to be reviewed as a scheduled one. */
export const RENEW_MIN_AHEAD_MS = 60_000;
const RENEW_MAX_AHEAD_MS = 365 * 86_400_000;

/** Expired, and its message should still be there. */
export function renewable(row: Record<string, any>, nowMs = Date.now()): boolean {
  return (row.status === 'expired' || (row.status === 'pending' && isExpired(row))) &&
    // A schedule without a time can not say when it would go out.
    (row.operation !== 'schedule_create' || typeof row.send_at === 'string') &&
    (typeof row.api_key_id === 'string' || keylessSchedule(row)) &&
    forwardAgainWindowOpen(row, nowMs);
}

/** A due schedule that was held has no key. The dispatcher sends those two kinds as the person who scheduled it. */
function keylessSchedule(row: Record<string, any>): boolean {
  return !row.api_key_id && row.operation === 'schedule_create' &&
    (row.hold_reason === RECIPIENT_RULE_HOLD_REASON || row.hold_reason === 'schedule_review');
}

export const isRuleForward = (row: Record<string, any>) => row.operation === 'email_forward' &&
  (typeof row.triage_rule_id === 'string' || typeof row.triage_rule_name === 'string');

/** The stored message, or null when retention cleared it or it could never be sent. */
export function renewablePayload(row: Record<string, any>, payload = readPayload(row)): Record<string, unknown> | null {
  if (!payload || !Object.keys(payload).length || payload.inbox_id !== row.inbox_id) return null;
  return isUnsendableLegacyDraft(row, payload) ? null : payload;
}

/** As recipient-domain-rule.ts in mcp-server: exact domains, and an address that can not be read is outside. */
function outsideDomains(domains: string[], row: any, payload: Record<string, unknown>): boolean {
  const summary = readSummary(row.summary);
  const message = (row.operation === 'draft_send' ? draftSnapshotFrom(payload) : null) ?? payload;
  const people = [message.to, message.cc, message.bcc, payload.to, payload.cc, payload.bcc, summary.to, summary.cc].flat()
    .filter((value): value is string => typeof value === 'string' && !!value.trim());
  const allowed = new Set(domains.map((domain) => domain.toLowerCase()));
  return !people.length || people.some((person) => {
    const found = [...person.matchAll(/[^\s<>@,;"]+@([^\s<>@,;"]+)/g)].map((match) => match[1].toLowerCase().replace(/\.+$/, ''));
    return !found.length || found.some((domain) => !allowed.has(domain));
  });
}

/**
 * `old` is the full row, read for this workspace. The caller has established that
 * this person may decide it, and that its mailbox is connected.
 */
export async function renewExpired(args: {
  db: any;
  old: Record<string, any>;
  userId: string;
  role: string;
  /** Required when the send's own time has passed. Refused for a send without one. */
  sendAt?: string;
  /** The isolated test account: its message is in the summary and it has no key. */
  fixture?: boolean;
  nowMs?: number;
}): Promise<RenewOutcome> {
  const { db, old, userId, role, sendAt, fixture = false, nowMs = Date.now() } = args;
  if (!renewable(fixture ? { ...old, api_key_id: 'fixture' } : old, nowMs)) return fail('not_expired');

  // A second tap, a retry after a lost answer, or somebody else's: it is where
  // the person wanted it as long as it still waits.
  const successor = async (): Promise<RenewOutcome | null> => {
    const { data, error } = await db.from('send_approvals').select('id, status, expires_at')
      .eq('workspace_id', old.workspace_id).eq('reforward_of', old.id).maybeSingle();
    if (error) return fail('write_failed', 503);
    if (!data) return null;
    return data.status === 'pending' && !isExpired(data) ? { ok: true, id: data.id } : fail('handled');
  };
  const existing = await successor();
  if (existing) return existing;

  const payload = fixture ? {} : renewablePayload(old);
  if (!payload) return fail('gone');

  if (sendAt !== undefined) {
    const at = Date.parse(sendAt);
    if (!old.send_at || !Number.isFinite(at) || new Date(at).toISOString() !== sendAt ||
        at < nowMs + RENEW_MIN_AHEAD_MS || at > nowMs + RENEW_MAX_AHEAD_MS) return fail('late', 400);
  } else if (old.send_at && Date.parse(old.send_at) < nowMs + RENEW_MIN_AHEAD_MS) return fail('late');

  const { data: workspace, error: unread } = await db.from('workspaces')
    .select('sends_frozen_at, allowed_recipient_domains, approval_window_hours')
    .eq('id', old.workspace_id).is('deleted_at', null).maybeSingle();
  if (unread || !workspace) return fail('write_failed', 503);
  if (workspace.sends_frozen_at) return fail('paused');
  const windowMs = storedApprovalWindowHours(workspace.approval_window_hours) * 3_600_000;
  const rule = isRuleForward(old);
  let holdReason: string | null = null;

  if (!fixture) {
    const domains = storedRecipientDomains(workspace.allowed_recipient_domains);
    if (domains && outsideDomains(domains, old, payload)) holdReason = RECIPIENT_RULE_HOLD_REASON;
    // Theirs to decide before the rule, not any more. Nobody else can see a
    // private mailbox's request, so it would wait for no one.
    if (holdReason && !canDecide(role)) return fail('not_allowed', 403);

    if (keylessSchedule(old)) holdReason ??= old.hold_reason;
    else {
      const { data: key, error } = await db.from('api_keys').select('id, inbox_ids')
        .eq('id', old.api_key_id).eq('workspace_id', old.workspace_id).is('deleted_at', null).maybeSingle();
      if (error) return fail('write_failed', 503);
      if (!key || (Array.isArray(key.inbox_ids) && !key.inbox_ids.includes(old.inbox_id))) return fail('key_gone');
    }
    if (rule) {
      const refused = await ruleDeleted(db, old) ??
        (typeof payload.message_id === 'string' ? await sameMessageConflict(db, old, payload.message_id, nowMs) : null);
      if (refused) return fail('refused', refused.ok ? 409 : refused.status);
    }
    if (!await forwardAllowance(db, old.workspace_id).take()) return fail('limit');
    if (old.operation === 'draft_send' && await draftIsStale(old.id, old.workspace_id)) return fail('draft_changed');
  }

  const now = new Date(nowMs).toISOString();
  const created = await queueAgain(db, old, {
    expires_at: new Date(nowMs + (rule ? Math.max(RULE_FORWARD_APPROVAL_TTL_MS, windowMs) : windowMs)).toISOString(),
    send_at: sendAt ?? old.send_at ?? null,
    // Whose send it is stays the same. Who renewed it only decides who is told.
    requested_by: old.requested_by ?? null,
    hold_reason: holdReason,
    dedupe_key: old.dedupe_key ?? null,
    renewed_by: userId,
    // The test account never sends notices.
    ...(fixture ? { request_notice_at: now, reminder_notice_at: now, queued_notice_at: now, failed_notice_at: now } : {}),
  });
  if (created.ok) return { ok: true, id: created.id };
  if (created.code === 'not_expired') return fail('not_expired');
  // Lost the race to another tap: the same answer as finding it at the start.
  return (created.code === 'already' ? await successor() : null) ?? fail('write_failed', 503);
}
