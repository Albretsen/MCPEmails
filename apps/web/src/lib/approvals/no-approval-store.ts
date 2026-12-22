import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/types/database.types';
import { visibleInboxIds } from '@/lib/inboxes/visibility';
import type { NoApprovalInput } from './no-approval';

type Client = SupabaseClient<Database>;

/**
 * Reads and writes of no-approval rules, shared by the dashboard routes and the
 * phone. `auth` is always the person's own session: the write functions check
 * auth.uid() in the database and refuse the service role.
 */
export function saveNoApprovalRule(auth: Client, workspaceId: string, id: string | null, input: NoApprovalInput) {
  return auth.rpc('no_approval_rule_save', {
    p_workspace_id: workspaceId,
    p_rule_id: id as string,
    p_name: input.name,
    p_recipients: input.recipients,
    p_scope: input.scope,
    p_automation_ids: input.automation_ids,
    p_inbox_ids: input.inbox_ids as string[],
    p_daily_limit: input.daily_limit,
    p_time_zone: input.time_zone,
    p_verified_senders_only: input.verified_senders_only,
    p_enabled: input.enabled,
  });
}

export function deleteNoApprovalRule(auth: Client, workspaceId: string, id: string) {
  return auth.rpc('no_approval_rule_delete', { p_workspace_id: workspaceId, p_rule_id: id });
}

/**
 * The overview this person may see, or null when it could not be read.
 *
 * An automation on someone else's private inbox is that person's (Business
 * privacy model, migration 20261111190000): its name and coverage are left out,
 * as GET /api/automations leaves the automation out.
 */
export async function readNoApprovalOverview(db: Client, workspaceId: string, userId: string) {
  const { data: overview, error } = await db.rpc('no_approval_rules_overview', { p_workspace_id: workspaceId });
  if (error) return null;
  const visible = await visibleInboxIds(db, workspaceId, userId);
  const { data: rules, error: rulesError } = await db
    .from('triage_rules')
    .select('id, inbox_id')
    .eq('workspace_id', workspaceId);
  if (rulesError) return null;
  const automationIds = new Set(
    ((rules ?? []) as Array<{ id: string; inbox_id: string | null }>)
      .filter((rule) => typeof rule.inbox_id === 'string' && visible.has(rule.inbox_id.toLowerCase()))
      .map((rule) => rule.id),
  );
  return { overview: withVisibleAutomations(overview, automationIds), automationIds, inboxIds: visible };
}

/** The overview with each rule's automations narrowed to the ones the caller may see. */
function withVisibleAutomations(overview: unknown, visibleRules: Set<string>): unknown {
  if (!overview || typeof overview !== 'object') return overview;
  const value = overview as { rules?: unknown };
  if (!Array.isArray(value.rules)) return overview;
  return {
    ...value,
    rules: value.rules.map((rule: Record<string, unknown>) => ({
      ...rule,
      automations: Array.isArray(rule.automations)
        ? rule.automations.filter((automation: { id?: unknown }) => typeof automation?.id === 'string' && visibleRules.has(automation.id))
        : rule.automations,
    })),
  };
}
