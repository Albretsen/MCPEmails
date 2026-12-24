import { selectTolerantly } from './columns';
import { loadApprovalForReview, type ApprovalReviewModel } from './review';
import { mintApprovalLink } from './request-links';
import { APPROVAL_NOTICES_CATEGORY } from './notice-shared';
import { readSlackWebhook } from './slack';
import type { Approver, ClaimedRequest, HeldSend, RequestStore } from './request-notices';

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * The Supabase side of request-notices.ts. Service-role client only: every
 * table it reads is service-role only or RLS-scoped to the caller.
 */
export class SupabaseRequestStore implements RequestStore {
  constructor(private readonly db: any) {}

  async claim(limit: number): Promise<ClaimedRequest[]> {
    const { data, error } = await this.db.rpc('claim_approval_request_notices', { p_limit: limit });
    if (error) throw new Error(error.message);
    return ((data ?? []) as ClaimedRequest[]).filter((row) => row && row.approval_id && row.workspace_id);
  }

  async heldSend(approvalId: string): Promise<HeldSend | null> {
    const { data, error } = await selectTolerantly<any>(
      ['id', 'workspace_id', 'inbox_id', 'status', 'expires_at', 'hold_reason', 'renewed_by', 'inboxes(visibility, owner_user_id, everyone_access)'],
      ['renewed_by'],
      (columns) => this.db.from('send_approvals').select(columns).eq('id', approvalId).maybeSingle(),
    );
    if (error) throw new Error(error.message);
    if (!data) return null;
    // An inbox id whose row did not embed (hard-deleted) is nobody's to see:
    // treated as a private mailbox with no owner, so nobody is mailed.
    const inbox = data.inbox_id
      ? (data.inboxes ?? { visibility: 'private', owner_user_id: null, everyone_access: null })
      : null;
    return {
      id: data.id,
      workspace_id: data.workspace_id,
      status: data.status,
      expires_at: data.expires_at ?? null,
      hold_reason: typeof data.hold_reason === 'string' ? data.hold_reason : null,
      renewed_by: data.renewed_by ?? null,
      inbox_id: data.inbox_id ?? null,
      inbox: inbox
        ? { visibility: inbox.visibility ?? null, owner_user_id: inbox.owner_user_id ?? null, everyone_access: inbox.everyone_access ?? null }
        : null,
    };
  }

  async approvers(workspaceId: string, filter: { userIds?: string[]; roles?: string[] }): Promise<Approver[]> {
    const { data: workspace, error: workspaceError } = await this.db
      .from('workspaces')
      .select('id')
      .eq('id', workspaceId)
      .is('deleted_at', null)
      .maybeSingle();
    if (workspaceError) throw new Error(workspaceError.message);
    if (!workspace) return [];

    let query = this.db.from('workspace_members').select('user_id, role').eq('workspace_id', workspaceId);
    if (filter.userIds) query = query.in('user_id', filter.userIds);
    if (filter.roles) query = query.in('role', filter.roles);
    const { data: members, error: membersError } = await query;
    if (membersError) throw new Error(membersError.message);
    const ids = ((members ?? []) as Array<{ user_id: string; role: string }>)
      .filter((m) => m.role !== 'viewer')
      .map((m) => m.user_id);
    if (ids.length === 0) return [];

    const { data: users, error: usersError } = await this.db
      .from('users')
      .select('id, email, unsubscribe_token, unsubscribed_categories')
      .in('id', ids)
      .is('deleted_at', null);
    if (usersError) throw new Error(usersError.message);
    return ((users ?? []) as Array<{ id: string; email: string | null; unsubscribe_token: string | null; unsubscribed_categories: string[] | null }>)
      .filter((u) => u.email && u.unsubscribe_token && !(u.unsubscribed_categories ?? []).includes(APPROVAL_NOTICES_CATEGORY))
      .map((u) => ({ userId: u.id, email: u.email as string, unsubscribeToken: u.unsubscribe_token as string }));
  }

  review(approvalId: string, userId: string): Promise<ApprovalReviewModel | 'not_found'> {
    return loadApprovalForReview(this.db, approvalId, userId);
  }

  async canSend(inboxId: string, userId: string): Promise<boolean> {
    try {
      const { data, error } = await this.db.rpc('inbox_send_allowed', { p_inbox_id: inboxId, p_user_id: userId });
      if (error) {
        console.error('[approval-requests] inbox_send_allowed failed:', error.message);
        return false;
      }
      return data === true;
    } catch (error) {
      console.error('[approval-requests] inbox_send_allowed threw:', error instanceof Error ? error.message : 'unknown');
      return false;
    }
  }

  mintLink(args: { approvalId: string; workspaceId: string; userId: string | null; channel: 'email' | 'slack'; expiresAt: string }): Promise<string> {
    return mintApprovalLink(this.db, args);
  }

  slackWebhook(workspaceId: string): Promise<string | null> {
    return readSlackWebhook(this.db, workspaceId);
  }

  async logEvent(payload: Record<string, unknown>, status: 'sent' | 'failed', error: string | null): Promise<void> {
    // Written already processed: emit_system_event would mail the operator.
    const { error: insertError } = await this.db.from('system_events').insert({
      event_type: 'approval.request_notice',
      payload,
      status,
      error: error?.slice(0, 120) ?? null,
      processed_at: new Date().toISOString(),
    });
    if (insertError) console.error('[approval-requests] system event not written:', insertError.message);
  }
}
