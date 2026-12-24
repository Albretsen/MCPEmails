import { runTolerantly } from './columns';
import { isExpired } from './decide';
import { loadAllScheduledSends, provablyNotSent } from './delivery';
import { hasSenderWarning } from './no-approval';
import { readPayload } from './payload';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * "Forward again" on a rule forward that expired, or that was approved and failed.
 *
 * SAFETY. This widens nothing. It takes an approval id and nothing else: the
 * message and the address are copied from the old row, as encrypted, and the
 * caller has no way to supply either. The result is a NEW PENDING request, which
 * still needs a person to approve it. Only a dashboard session with an owner or
 * admin role reaches this (app/api/approvals/[id]/forward-again/route.ts).
 *
 * NO SECOND COPY. A failed forward is offered again only when its record proves
 * nothing went out (provablyNotSent). A send that may have gone is final. Nothing
 * is created while the same message from the same rule is waiting, on its way or
 * sent, whichever row holds it.
 *
 * renew.ts uses the same pieces to put any other expired request back up for
 * approval from the phone.
 *
 * WHEN THE RULE IS GONE. A person who deleted a rule said they do not want it
 * producing more mail, so a forward from a deleted rule can not be asked for
 * again. Requests already waiting when it was deleted stay approvable one by one,
 * since each is a person's explicit decision; deleting a rule offers to cancel
 * them (DELETE /api/automations/[id]).
 *
 * A SENDER WARNING STAYS. The new row keeps the old one's `sender_failed` or
 * `sender_unverified`, so it is shown at the decision and left out of "Approve all"
 * as the first was. No other wait reason carries over: they said why a no-approval
 * rule did not send it, and a forward asked for again always waits for a person.
 */

/** Mirror of the same constant in mcp-app-approvals.ts (a test pins them). */
export const RULE_FORWARD_APPROVAL_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Retention clears a decided approval's payload 7 days after `decided_at`
 * (retention_low_risk), and there is nothing to forward after that.
 */
const PAYLOAD_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

export type ForwardAgainFailure =
  | 'not_found'
  | 'not_expired'
  | 'not_failed'
  | 'may_have_sent'
  | 'not_rule_forward'
  | 'rule_deleted'
  | 'already'
  | 'gone'
  | 'key_gone'
  | 'write_failed';

export type ForwardAgainOutcome =
  | { ok: true; id: string; expires_at: string }
  | { ok: false; code: ForwardAgainFailure; status: number; error: string };

const fail = (code: ForwardAgainFailure, status: number, error: string): ForwardAgainOutcome => ({
  ok: false,
  code,
  status,
  error,
});

/** True while this row's stored message should still be there. */
export function forwardAgainWindowOpen(
  row: { decided_at?: unknown; expires_at?: unknown },
  nowMs: number = Date.now(),
): boolean {
  const decided = typeof row.decided_at === 'string' ? row.decided_at : row.expires_at;
  const at = typeof decided === 'string' ? Date.parse(decided) : NaN;
  return Number.isFinite(at) && nowMs - at < PAYLOAD_KEPT_MS;
}

/**
 * What the record of an approved forward allows. `ok` needs at least one failed
 * marker, and every marker to be one that provably sent nothing.
 */
export function failedForwardVerdict(
  markers: Array<{ status?: unknown; error_detail?: unknown }>,
): 'ok' | 'not_failed' | 'may_have_sent' {
  const live = markers.filter((marker) => marker.status !== 'cancelled');
  if (!live.some((marker) => marker.status === 'error')) return 'not_failed';
  if (live.some((marker) => marker.status !== 'error')) return 'not_failed';
  return live.every(provablyNotSent) ? 'ok' : 'may_have_sent';
}

/** How far back another row for the same message counts. Payloads go after 7 days. */
const SAME_MESSAGE_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Refuses when another row of this rule holds the same message and is still
 * waiting, or sent or may have sent it. Fails closed if that can not be read.
 */
export async function sameMessageConflict(
  db: any,
  old: any,
  messageId: string,
  nowMs: number,
): Promise<ForwardAgainOutcome | null> {
  const { data: others, error } = await db
    .from('send_approvals')
    .select('id, status, expires_at, payload, payload_encrypted')
    .eq('workspace_id', old.workspace_id)
    .eq('triage_rule_id', old.triage_rule_id)
    .in('status', ['pending', 'approved'])
    .gte('created_at', new Date(nowMs - SAME_MESSAGE_WINDOW_MS).toISOString())
    .limit(500);
  if (error) return fail('write_failed', 500, 'Could not check for another copy of this forward.');
  for (const other of others ?? []) {
    if (other.id === old.id) continue;
    if (readPayload(other)?.message_id !== messageId) continue;
    if (other.status === 'pending') {
      if (isExpired(other)) continue;
      return fail('already', 409, 'This message is already waiting for approval.');
    }
    const markers = await loadAllScheduledSends(db, old.workspace_id, other.id);
    if (!markers) return fail('write_failed', 500, 'Could not check for another copy of this forward.');
    // No marker yet: approved a moment ago and about to get one.
    if (markers.length === 0 || failedForwardVerdict(markers) !== 'ok') {
      return fail('may_have_sent', 409, 'Another forward of this message was sent or may have been sent.');
    }
  }
  return null;
}

/** Refuses a forward whose rule was deleted. */
export async function ruleDeleted(db: any, old: any): Promise<ForwardAgainOutcome | null> {
  const { data: rule } = typeof old.triage_rule_id === 'string'
    ? await db.from('triage_rules').select('id, deleted_at').eq('id', old.triage_rule_id).maybeSingle()
    : { data: null };
  return !rule || rule.deleted_at
    ? fail('rule_deleted', 409, 'The rule behind this forward was deleted, so it cannot be forwarded again.')
    : null;
}

/**
 * The new pending request, as encrypted. `reforward_of` is what makes it the only
 * one, and what keeps every no-approval rule away from it (no_approval_auto_decide).
 */
export async function queueAgain(
  db: any,
  old: any,
  fields: { expires_at: string } & Record<string, unknown>,
): Promise<ForwardAgainOutcome> {
  const { data: created, error } = await runTolerantly<{ id: string }>(
    {
      workspace_id: old.workspace_id,
      inbox_id: old.inbox_id,
      api_key_id: old.api_key_id,
      operation: old.operation,
      payload: old.payload,
      payload_encrypted: old.payload_encrypted,
      summary: old.summary,
      triage_rule_id: old.triage_rule_id,
      triage_rule_name: old.triage_rule_name,
      reforward_of: old.id,
      ...(hasSenderWarning(old.no_approval_wait_reason) ? { no_approval_wait_reason: old.no_approval_wait_reason } : {}),
      ...fields,
    },
    // Only spares the person a push about their own tap (20261224140000).
    ['renewed_by'],
    (row) => db.from('send_approvals').insert(row).select('id').maybeSingle(),
  );
  // The unique index on reforward_of: another click or another admin got there.
  if (error?.code === '23505') return fail('already', 409, 'This was already forwarded again.');
  // The database had the last word on the deadline (close_replaced_approval).
  if (error?.message === 'request_not_expired') {
    return fail('not_expired', 409, 'This request is no longer an expired one.');
  }
  if (error || !created) return fail('write_failed', 500, 'Could not create the new request.');

  // Past its deadline but not retired yet: close it, so it reads as expired
  // everywhere. Its own deadline is the honest time. 20261224140000 has already
  // done this in the insert; without it, this does.
  if (old.status === 'pending') {
    await db
      .from('send_approvals')
      .update({ status: 'expired', decided_at: old.expires_at })
      .eq('id', old.id)
      .eq('status', 'pending');
  }
  return { ok: true, id: created.id, expires_at: fields.expires_at };
}

export async function forwardAgain(args: {
  db: any;
  approvalId: string;
  workspaceId: string;
  nowMs?: number;
}): Promise<ForwardAgainOutcome> {
  const { db, approvalId, workspaceId, nowMs = Date.now() } = args;
  const { data: old } = await db
    .from('send_approvals')
    .select('*')
    .eq('id', approvalId)
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (!old) return fail('not_found', 404, 'Not found.');

  if (old.operation !== 'email_forward' || (typeof old.triage_rule_id !== 'string' && typeof old.triage_rule_name !== 'string')) {
    return fail('not_rule_forward', 409, 'Only a forward from a rule can be forwarded again.');
  }
  const expired = old.status === 'expired' || (old.status === 'pending' && isExpired(old));
  if (!expired && old.status !== 'approved') {
    return fail('not_expired', 409, 'Only an expired or failed forward can be forwarded again.');
  }
  if (old.status === 'approved') {
    const markers = await loadAllScheduledSends(db, workspaceId, approvalId);
    if (!markers) return fail('write_failed', 500, 'Could not read what happened to this forward.');
    const verdict = failedForwardVerdict(markers);
    if (verdict === 'not_failed') return fail('not_failed', 409, 'This forward has not failed.');
    if (verdict === 'may_have_sent') {
      return fail('may_have_sent', 409, 'This forward may have gone out, so it cannot be sent again.');
    }
  }

  const deleted = await ruleDeleted(db, old);
  if (deleted) return deleted;

  // Retention empties the payload to `{}`. A row that no longer decrypts to a
  // forward has nothing to send, and would only fail after someone approved it.
  const stored = readPayload(old);
  if (!stored || typeof stored.message_id !== 'string' || !Array.isArray(stored.to) || stored.to.length === 0) {
    return fail('gone', 410, 'This request is too old to forward again.');
  }

  const conflict = await sameMessageConflict(db, old, stored.message_id, nowMs);
  if (conflict) return conflict;

  const { data: key } = await db
    .from('api_keys')
    .select('id')
    .eq('id', old.api_key_id)
    .eq('workspace_id', workspaceId)
    .is('deleted_at', null)
    .maybeSingle();
  if (!key) return fail('key_gone', 409, 'The API key this rule ran with was deleted, so this cannot be sent.');

  return queueAgain(db, old, { expires_at: new Date(nowMs + RULE_FORWARD_APPROVAL_TTL_MS).toISOString() });
}
