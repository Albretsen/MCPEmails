/**
 * The Supabase side of src/lib/approvals/forward-notices.ts. Service role only.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

import type { Database, Json } from '@/types/database.types';
import {
  EXPIRES_SOON_MS,
  type ClaimedNotice,
  type NoticeFinish,
  type NoticeRecipient,
  type NoticeStore,
  type WaitingForwards,
} from '@/lib/approvals/forward-notices';

/** Far above what a person can review; the count stays exact below it. */
const WAITING_READ_LIMIT = 500;

export class SupabaseForwardNoticeStore implements NoticeStore {
  private readonly db: SupabaseClient<Database>;

  // A plain field, not a parameter property, so node's type stripping can load it in tests.
  constructor(db: SupabaseClient<Database>) {
    this.db = db;
  }

  async claim(limit: number): Promise<ClaimedNotice[]> {
    const { data, error } = await this.db.rpc('claim_forward_approval_notices', { p_limit: limit });
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => ({
      id: row.id,
      workspace_id: row.workspace_id,
      triage_rule_id: row.triage_rule_id,
      no_approval_rule_id: row.no_approval_rule_id,
      kind: (['reminder', 'receipt', 'coverage_paused', 'failed'] as const).find((kind) => kind === row.kind) ?? 'queued',
      attempts: row.attempts,
    }));
  }

  async ruleExists(ruleId: string): Promise<boolean> {
    const { data, error } = await this.db.from('triage_rules').select('id').eq('id', ruleId).maybeSingle();
    if (error) throw new Error(error.message);
    return !!data;
  }

  async waiting(ruleId: string): Promise<WaitingForwards | null> {
    const { data, error } = await this.db
      .from('send_approvals')
      .select('expires_at')
      .eq('triage_rule_id', ruleId)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .order('expires_at', { ascending: true })
      .limit(WAITING_READ_LIMIT);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    if (rows.length === 0) return null;
    const soonBefore = Date.now() + EXPIRES_SOON_MS;
    return {
      count: rows.length,
      expiringSoon: rows.filter((row) => Date.parse(row.expires_at as string) <= soonBefore).length,
    };
  }

  private async noticeCount(column: 'receipt_notice_id' | 'failed_notice_id', noticeId: string): Promise<number> {
    const { count, error } = await this.db
      .from('send_approvals')
      .select('id', { count: 'exact', head: true })
      .eq(column, noticeId);
    if (error) throw new Error(error.message);
    return count ?? 0;
  }

  receiptCount(noticeId: string) {
    return this.noticeCount('receipt_notice_id', noticeId);
  }

  failedCount(noticeId: string) {
    return this.noticeCount('failed_notice_id', noticeId);
  }

  async noApprovalRuleExists(ruleId: string): Promise<boolean> {
    const { data, error } = await this.db.from('no_approval_rules').select('id').eq('id', ruleId).maybeSingle();
    if (error) throw new Error(error.message);
    return !!data;
  }

  async recipients(workspaceId: string, category: string, ruleId?: string | null): Promise<NoticeRecipient[]> {
    const { data: workspace, error: workspaceError } = await this.db
      .from('workspaces')
      .select('id')
      .eq('id', workspaceId)
      .is('deleted_at', null)
      .maybeSingle();
    if (workspaceError) throw new Error(workspaceError.message);
    if (!workspace) return [];

    // A rule on a personal mailbox: its forwards are the owner's alone, the
    // workspace owner and admins included (MCPE-4, src/lib/approvals/access.ts),
    // so only the owner hears about them. A mailbox that cannot be read is
    // treated the same way, with nobody to tell.
    const privateOwner = ruleId ? await this.personalMailboxOwner(ruleId) : undefined;
    const { data: members, error: membersError } = privateOwner === undefined
      ? await this.db
        .from('workspace_members')
        .select('user_id')
        .eq('workspace_id', workspaceId)
        .in('role', ['owner', 'admin'])
      : await this.db
        .from('workspace_members')
        .select('user_id')
        .eq('workspace_id', workspaceId)
        .eq('user_id', privateOwner ?? '00000000-0000-0000-0000-000000000000');
    if (membersError) throw new Error(membersError.message);
    const ids = (members ?? []).map((member) => member.user_id);
    if (ids.length === 0) return [];

    const { data: users, error: usersError } = await this.db
      .from('users')
      .select('id, email, unsubscribe_token, unsubscribed_categories')
      .in('id', ids)
      .is('deleted_at', null);
    if (usersError) throw new Error(usersError.message);
    return (users ?? [])
      .filter((user) => !(user.unsubscribed_categories ?? []).includes(category))
      .map((user) => ({ userId: user.id, email: user.email, unsubscribeToken: user.unsubscribe_token }));
  }

  /**
   * The owner of the rule's mailbox when it is not a company mailbox (null when
   * it has none or cannot be read); undefined for a company mailbox or a rule
   * with no mailbox.
   */
  private async personalMailboxOwner(ruleId: string): Promise<string | null | undefined> {
    const { data: rule, error: ruleError } = await this.db
      .from('triage_rules')
      .select('inbox_id')
      .eq('id', ruleId)
      .maybeSingle();
    if (ruleError) throw new Error(ruleError.message);
    if (!rule?.inbox_id) return undefined;
    const { data: inbox, error: inboxError } = await this.db
      .from('inboxes')
      .select('visibility, owner_user_id')
      .eq('id', rule.inbox_id)
      .maybeSingle();
    if (inboxError) throw new Error(inboxError.message);
    if (!inbox) return null;
    return inbox.visibility === 'company' ? undefined : inbox.owner_user_id ?? null;
  }

  async finish(id: string, outcome: NoticeFinish): Promise<void> {
    const { error } = await this.db
      .from('forward_approval_notices')
      .update({
        status: outcome.status,
        error: outcome.status === 'sent' ? null : outcome.error.slice(0, 120),
        sent_at: outcome.status === 'sent' ? new Date().toISOString() : null,
      })
      .eq('id', id);
    if (error) throw new Error(error.message);
  }

  async logEvent(event: { status: 'sent' | 'failed'; error: string | null; payload: Record<string, unknown> }): Promise<void> {
    // Written directly and already processed: emit_system_event would post to
    // system-notify, which mails the operator. The audit trail is what is wanted.
    const { error } = await this.db.from('system_events').insert({
      event_type: 'automation.forward_notice',
      payload: event.payload as { [key: string]: Json | undefined },
      status: event.status,
      error: event.error?.slice(0, 120) ?? null,
      processed_at: new Date().toISOString(),
    });
    if (error) console.error('[forward-notices] system event not written:', error.message);
  }
}
