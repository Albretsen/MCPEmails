import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/types/database.types';
import type { NoApprovalInput, ShownAutomation } from './no-approval';

type Client = SupabaseClient<Database>;
type Answer<T> = PromiseLike<{ data: T | null; error: { code?: string; message?: string } | null }>;
type SaveArgs = Omit<Database['public']['Functions']['no_approval_rule_save']['Args'], 'p_rule_id' | 'p_inbox_ids'>;
/** Not in the generated types until the migration is live. */
type AsShown = {
  rpc(name: 'no_approval_rule_save_as_shown', args: SaveArgs & {
    p_rule_id: string | null; p_inbox_ids: string[] | null; p_shown: Json;
  }): Answer<string>;
  rpc(name: 'no_approval_rule_confirm_as_shown', args: {
    p_workspace_id: string; p_rule_id: string; p_triage_rule_id: string; p_expected: Json;
  }): Answer<boolean>;
};

/**
 * Writes of no-approval rules, shared by the dashboard routes. `auth` is always the person's own session: the write functions check
 * auth.uid() in the database and refuse the service role.
 *
 * An automation is only added, or confirmed again, as the person was shown it: the
 * database compares under a lock (20261223150000_no_approval_save_as_shown.sql).
 */
export function saveNoApprovalRule(auth: Client, workspaceId: string, id: string | null, input: NoApprovalInput) {
  return (auth as unknown as AsShown).rpc('no_approval_rule_save_as_shown', {
    p_workspace_id: workspaceId,
    p_rule_id: id,
    p_name: input.name,
    p_recipients: input.recipients,
    p_scope: input.scope,
    p_automation_ids: input.automation_ids,
    p_inbox_ids: input.inbox_ids,
    p_daily_limit: input.daily_limit,
    p_time_zone: input.time_zone,
    p_verified_senders_only: input.verified_senders_only,
    p_enabled: input.enabled,
    p_shown: input.shown as unknown as Json,
  });
}

export function confirmNoApprovalAutomation(auth: Client, workspaceId: string, id: string, automationId: string, shown: ShownAutomation) {
  return (auth as unknown as AsShown).rpc('no_approval_rule_confirm_as_shown', {
    p_workspace_id: workspaceId,
    p_rule_id: id,
    p_triage_rule_id: automationId,
    p_expected: shown as unknown as Json,
  });
}
