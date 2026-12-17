import { mobileRuleFlags, sendingRollout } from '../approvals/sending-rollout.ts';
import { readActivity } from './activity.ts';
import { MobileError, type MobileContext } from './auth.ts';
import { readApprovals } from './approvals.ts';
import { canEditPolicy } from './settings.ts';

export async function snapshot(ctx: MobileContext) {
  const { db, userId, workspaceId, inboxIds } = ctx;
  const [profile, workspace, rows, preferences, failures] = await Promise.all([
    db.from('users').select('display_name').eq('id', userId).is('deleted_at', null).single(),
    db.from('workspaces').select('display_name,chat_send_confirm_enabled')
      .eq('id', workspaceId).is('deleted_at', null).single(),
    inboxIds.length ? db.from('inboxes')
      .select('id,email_address,display_name,provider,status,visibility,owner_user_id,send_review_mode,send_approval_required,updated_at', { count: 'exact' })
      .eq('workspace_id', workspaceId).in('id', inboxIds).is('deleted_at', null).is('parked_at', null)
      .order('email_address') : null,
    inboxIds.length ? db.from('push_preferences')
      .select('inbox_id,enabled,payload_mode,quiet_start,quiet_end,quiet_timezone', { count: 'exact' })
      .eq('user_id', userId).in('inbox_id', inboxIds) : null,
    inboxIds.length ? db.from('scheduled_sends').select('id,inbox_id,created_at', { count: 'exact' })
      .eq('workspace_id', workspaceId).in('inbox_id', inboxIds).eq('status', 'error').is('sent_at', null) : null,
  ]);
  if (profile.error || workspace.error || [rows, preferences, failures].some(r => r && (r.error || r.count !== r.data?.length)))
    throw new MobileError(503);
  const prefs = new Map(preferences?.data?.map(p => [p.inbox_id, p]));
  const mailboxes = (rows?.data ?? []).map(box => {
    const p = prefs.get(box.id);
    return {
      id: box.id, email: box.email_address, displayName: box.display_name || undefined, provider: box.provider,
      status: box.status, policy: box.send_review_mode ?? (box.send_approval_required ? 'dashboard' : 'off'),
      canEdit: canEditPolicy(ctx, box),
      notifications: { enabled: p?.enabled ?? true, payloadMode: p?.payload_mode ?? 'rich',
        quietStart: p?.quiet_start ?? null, quietEnd: p?.quiet_end ?? null, quietTimezone: p?.quiet_timezone ?? null },
    };
  });
  const visible = new Set(mailboxes.map(box => box.id));
  const [approvals, activity] = await Promise.all([readApprovals({ ...ctx, inboxIds: [...visible] }), readActivity(ctx, rows?.data ?? [])]);
  const attention = [
    ...approvals,
    ...(rows?.data ?? []).filter(box => box.status !== 'active').map(box => ({
      kind: 'disconnected', id: box.id, mailboxId: box.id, createdAt: box.updated_at,
      revision: 0, recipients: [], subject: 'Mailbox disconnected',
    })),
    ...(failures?.data ?? []).map(row => ({
      kind: 'failed', id: row.id, mailboxId: row.inbox_id, createdAt: row.created_at,
      revision: 0, recipients: [], subject: 'Scheduled send failed',
    })),
  ].filter(item => item.mailboxId && visible.has(item.mailboxId))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return {
    user: { id: userId, email: ctx.email, displayName: profile.data.display_name || undefined },
    workspaceId, workspaceName: workspace.data.display_name || undefined,
    ...mobileRuleFlags(sendingRollout(workspaceId)),
    chatEnabled: workspace.data.chat_send_confirm_enabled, canWrite: true,
    noDelivery: ctx.fixture, recipientDomain: ctx.fixture ? 'fixture.invalid' : undefined,
    mailboxes, attention, activity,
  };
}
