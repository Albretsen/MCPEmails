/**
 * "Your automation has switched itself off", one summary email per workspace.
 *
 * The runner (supabase/functions/mcp-server/triage-engine.ts, failRun) turns a
 * rule off after five failed runs in a row and writes an
 * `automation.auto_disabled` row to system_events. The dashboard shows it, but
 * nothing told the owner. This queues `automation_switched_off` into
 * billing_email_sends from the five-minute lifecycle cron, and the ordinary
 * dispatcher sends it.
 *
 * ONE EMAIL, NOT ONE PER RULE. A dead mailbox stops every rule on it, up to
 * dozens at a time. So a workspace's oldest unreported stop must be SETTLE_MS
 * old before anything is queued, the email lists every rule that is still off,
 * and a workspace gets at most one per MIN_GAP_MS. Stops inside that gap are
 * held, not dropped: the look-back is longer than the gap.
 *
 * WHAT IS LEFT OUT. Rules already switched back on, deleted, or turned off on
 * request; rules on an inbox that was removed (its owner knows); and rules on
 * an inbox this owner may not see (a member's private inbox: the rule name can
 * describe that person's mail). Nothing left means no email.
 *
 * A failed read queues nothing; the next tick asks again.
 *
 * WAKING UP. The cron only calls the route when there is something to do, and
 * public.dispatch_billing_lifecycle() repeats the rules above in SQL to know
 * (20261222210000_wake_lifecycle_for_stopped_automations.sql). Change the times
 * here and there together.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

import { automationHealth } from '@/lib/automations/rules';
import { RETRY_REASON, type Freshness } from '@/lib/billing/dispatch-freshness';
import { lifecycleMode } from '@/lib/billing/lifecycle-mode';
import {
  AUTOMATION_OFF_TEMPLATE,
  type AutomationOffCause,
  type LifecyclePayload,
} from '@/lib/email/billing-lifecycle';
import type { Database } from '@/types/database.types';

type Db = SupabaseClient<Database>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Rules on one broken mailbox stop on their own schedules; wait for the rest. */
export const SETTLE_MS = 30 * MINUTE;
/** At most one of these emails per workspace in this time. */
export const MIN_GAP_MS = 24 * HOUR;
/** Longer than SETTLE_MS + MIN_GAP_MS, so a held stop is still found. */
export const LOOKBACK_MS = 48 * HOUR;
/** Rule names carried in the email; the rest are counted. */
export const MAX_RULE_NAMES = 5;
const EVENT_LIMIT = 1000;
const CHUNK = 100;

/** Run error code to the sentence in the email. Anything else is 'unknown'. */
const CAUSES: Record<string, AutomationOffCause> = {
  api_key_expired: 'connection',
  api_key_unavailable: 'key',
  scope_denied: 'key',
  inbox_not_permitted: 'key',
  inbox_unavailable: 'inbox',
  search_failed: 'search',
  folder_unresolved: 'folder',
  destination_folder_not_found: 'folder',
  invalid_filter: 'settings',
  invalid_action: 'settings',
};

export interface StopEvent {
  workspaceId: string;
  ruleId: string;
  at: string;
}

/**
 * The workspaces due an email now, with the rules to report. Pure.
 * `lastQueued` is when each workspace's latest row for this email was created.
 */
export function dueWorkspaces(
  events: readonly StopEvent[],
  lastQueued: ReadonlyMap<string, string>,
  now: Date,
): Map<string, string[]> {
  const nowMs = now.getTime();
  const pending = new Map<string, { oldest: number; rules: Set<string> }>();
  for (const event of events) {
    const at = Date.parse(event.at);
    const last = Date.parse(lastQueued.get(event.workspaceId) ?? '');
    if (Number.isFinite(last) && (at <= last || nowMs - last < MIN_GAP_MS)) continue;
    const entry = pending.get(event.workspaceId) ?? { oldest: at, rules: new Set<string>() };
    entry.oldest = Math.min(entry.oldest, at);
    entry.rules.add(event.ruleId);
    pending.set(event.workspaceId, entry);
  }
  const due = new Map<string, string[]>();
  for (const [workspaceId, entry] of pending) {
    if (nowMs - entry.oldest >= SETTLE_MS) due.set(workspaceId, [...entry.rules]);
  }
  return due;
}

/** Of these rules, what the owner should still be told about. Null when nothing. Throws on a failed read. */
export async function stoppedRulesPayload(
  db: Db,
  input: { workspaceId: string; ownerId: string; ruleIds: readonly string[] },
): Promise<LifecyclePayload | null> {
  const rules: Array<{ id: string; name: string; inbox_id: string; disabled_reason: string | null }> = [];
  for (let i = 0; i < input.ruleIds.length; i += CHUNK) {
    const { data, error } = await db
      .from('triage_rules')
      .select('id, name, inbox_id, disabled_reason, enabled')
      .eq('workspace_id', input.workspaceId)
      .in('id', input.ruleIds.slice(i, i + CHUNK))
      .is('deleted_at', null);
    if (error) throw new Error(`rule read failed: ${error.message}`);
    for (const rule of data ?? []) {
      if (automationHealth(rule).state === 'auto_disabled') rules.push(rule);
    }
  }
  if (rules.length === 0) return null;

  // Not visibleInboxIds(): that answers a failed read with an empty set, which
  // here would read as "nothing to report".
  const { data: ids, error: visibleError } = await db.rpc('visible_inbox_ids', {
    p_workspace_id: input.workspaceId,
    p_user_id: input.ownerId,
  });
  if (visibleError) throw new Error(`visible inbox read failed: ${visibleError.message}`);
  const visible = new Set(((ids ?? []) as string[]).map((id) => id.toLowerCase()));

  const { data: inboxes, error: inboxError } = await db
    .from('inboxes')
    .select('id')
    .eq('workspace_id', input.workspaceId)
    .is('deleted_at', null);
  if (inboxError) throw new Error(`inbox read failed: ${inboxError.message}`);
  const live = new Set((inboxes ?? []).map((inbox) => inbox.id.toLowerCase()));

  const reported = rules
    .filter((rule) => visible.has(rule.inbox_id.toLowerCase()) && live.has(rule.inbox_id.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (reported.length === 0) return null;

  const causes = new Set<AutomationOffCause>();
  for (const rule of reported) {
    const code = automationHealth({ enabled: false, disabled_reason: rule.disabled_reason }).errorCode;
    causes.add((code && CAUSES[code]) || 'unknown');
  }
  return {
    rule_ids: reported.map((rule) => rule.id),
    rule_count: reported.length,
    rule_names: reported.slice(0, MAX_RULE_NAMES).map((rule) => rule.name),
    causes: [...causes].sort(),
  };
}

export interface AutomationOffResult {
  due: number;
  queued: number;
  nothingLeft: number;
  failed: number;
}

/** Queue what is due. Called by the lifecycle cron before it dispatches. Never throws. */
export async function queueAutomationOffNotices(db: Db, now: Date = new Date()): Promise<AutomationOffResult> {
  const result: AutomationOffResult = { due: 0, queued: 0, nothingLeft: 0, failed: 0 };
  if (lifecycleMode() === 'off') return result;
  try {
    const { data: rows, error } = await db
      .from('system_events')
      .select('payload, created_at')
      .eq('event_type', 'automation.auto_disabled')
      .gte('created_at', new Date(now.getTime() - LOOKBACK_MS).toISOString())
      .order('created_at', { ascending: false })
      .limit(EVENT_LIMIT);
    if (error) throw new Error(`event read failed: ${error.message}`);

    const events: StopEvent[] = [];
    for (const row of rows ?? []) {
      const payload = row.payload as Record<string, unknown> | null;
      if (typeof payload?.workspace_id !== 'string' || typeof payload.rule_id !== 'string') continue;
      events.push({ workspaceId: payload.workspace_id, ruleId: payload.rule_id, at: row.created_at });
    }
    if (events.length === 0) return result;

    const workspaceIds = [...new Set(events.map((event) => event.workspaceId))];
    const lastQueued = new Map<string, string>();
    for (let i = 0; i < workspaceIds.length; i += CHUNK) {
      const { data, error: queuedError } = await db
        .from('billing_email_sends')
        .select('workspace_id, created_at')
        .eq('template', AUTOMATION_OFF_TEMPLATE)
        .in('workspace_id', workspaceIds.slice(i, i + CHUNK))
        .gte('created_at', new Date(now.getTime() - LOOKBACK_MS).toISOString());
      if (queuedError) throw new Error(`queue read failed: ${queuedError.message}`);
      for (const row of data ?? []) {
        if (!row.workspace_id) continue;
        const known = lastQueued.get(row.workspace_id);
        if (!known || Date.parse(known) < Date.parse(row.created_at)) lastQueued.set(row.workspace_id, row.created_at);
      }
    }

    for (const [workspaceId, ruleIds] of dueWorkspaces(events, lastQueued, now)) {
      result.due += 1;
      try {
        const queued = await queueOne(db, workspaceId, ruleIds, now);
        if (queued) result.queued += 1;
        else result.nothingLeft += 1;
      } catch (err) {
        result.failed += 1;
        console.error('[automation-off] could not queue a notice:', err instanceof Error ? err.message : String(err));
      }
    }
  } catch (err) {
    result.failed += 1;
    console.error('[automation-off] run failed:', err instanceof Error ? err.message : String(err));
  }
  return result;
}

async function queueOne(db: Db, workspaceId: string, ruleIds: string[], now: Date): Promise<boolean> {
  const { data: workspace, error } = await db
    .from('workspaces')
    .select('owner_id, deleted_at')
    .eq('id', workspaceId)
    .maybeSingle();
  if (error) throw new Error(`workspace read failed: ${error.message}`);
  if (!workspace || workspace.deleted_at) return false;

  const payload = await stoppedRulesPayload(db, { workspaceId, ownerId: workspace.owner_id, ruleIds });
  if (!payload) return false;

  const { data: owner, error: ownerError } = await db
    .from('users')
    .select('email')
    .eq('id', workspace.owner_id)
    .maybeSingle();
  if (ownerError) throw new Error(`owner read failed: ${ownerError.message}`);
  if (!owner?.email) return false;

  // The hour, not the instant: two overlapping cron runs land on the same
  // unique (workspace_id, template, period_start) key and one of them loses.
  const hour = new Date(Math.floor(now.getTime() / HOUR) * HOUR).toISOString();
  const { error: insertError } = await db.from('billing_email_sends').insert({
    workspace_id: workspaceId,
    user_id: workspace.owner_id,
    recipient: owner.email,
    template: AUTOMATION_OFF_TEMPLATE,
    scope_key: `${workspaceId}:${hour}`,
    period_start: hour,
    send_after: now.toISOString(),
    // Written, not defaulted: the daily limit is measured from it.
    created_at: now.toISOString(),
    payload,
  });
  if (insertError) {
    if (insertError.code === '23505') return false;
    throw new Error(`insert failed: ${insertError.message}`);
  }
  return true;
}

/**
 * Asked by the dispatcher right before the send: are these rules still off?
 * On a yes it also returns the payload as it is now, so a rule fixed since the
 * row was queued is not listed.
 */
export async function checkAutomationOffFreshness(
  db: Db,
  row: { id: number; workspace_id: string | null; payload: LifecyclePayload | null },
): Promise<{ fresh: Freshness; payload?: LifecyclePayload }> {
  const ruleIds = row.payload?.rule_ids ?? [];
  if (!row.workspace_id || ruleIds.length === 0) return { fresh: { send: false, reason: 'no_longer_due' } };
  try {
    const { data: workspace, error } = await db
      .from('workspaces')
      .select('owner_id, deleted_at')
      .eq('id', row.workspace_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!workspace || workspace.deleted_at) return { fresh: { send: false, reason: 'workspace_gone' } };
    const payload = await stoppedRulesPayload(db, {
      workspaceId: row.workspace_id,
      ownerId: workspace.owner_id,
      ruleIds,
    });
    if (!payload) return { fresh: { send: false, reason: 'automations_back_on' } };
    return { fresh: { send: true }, payload };
  } catch (err) {
    console.error(`[automation-off] freshness check failed for row ${row.id}:`, err instanceof Error ? err.message : String(err));
    return { fresh: { send: false, reason: RETRY_REASON } };
  }
}
