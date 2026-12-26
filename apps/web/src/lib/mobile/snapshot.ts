import type { Database } from '@/types/database.types';
import { mobileRuleFlags, sendingRollout } from '../approvals/sending-rollout.ts';
import { readActivity, type ActivityTarget } from './activity.ts';
import { assistantNames, type Askers } from './assistants.ts';
import { MobileError, type MobileContext } from './auth.ts';
import { notificationApproval, readApprovals } from './approvals.ts';
import { canManageInboxes } from '@/lib/workspace/roles';
import { canEditPolicy } from './settings.ts';
import { connectionStatus, readConnections } from './connection.ts';

type Box = Pick<Database['public']['Tables']['inboxes']['Row'],
  'id' | 'email_address' | 'provider' | 'status' | 'send_review_mode' | 'send_approval_required' |
  'visibility' | 'owner_user_id'> & { display_name?: string | null };
type Preferences = Pick<Database['public']['Tables']['push_preferences']['Row'],
  'enabled' | 'payload_mode' | 'quiet_start' | 'quiet_end' | 'quiet_timezone'>;

function mailbox(ctx: MobileContext, box: Box, p?: Preferences) {
  return {
    id: box.id, email: box.email_address, displayName: box.display_name || undefined, provider: box.provider,
    status: box.status, policy: box.send_review_mode ?? (box.send_approval_required ? 'dashboard' : 'off'),
    canEdit: canEditPolicy(ctx, box),
    notifications: { enabled: p?.enabled ?? true, payloadMode: p?.payload_mode ?? 'rich',
      quietStart: p?.quiet_start ?? null, quietEnd: p?.quiet_end ?? null, quietTimezone: p?.quiet_timezone ?? null },
  };
}

// This partial response can render a notification review only. Never merge
// it into the full settings feed or infer that unrelated rows disappeared.
export async function reviewSnapshot(ctx: MobileContext, body: unknown) {
  const { box, item, chatEnabled, row } = await notificationApproval(ctx, body);
  const names = await assistantNames(ctx, new Map([[item.id, row]]));
  const preferences = box.push_preferences.find(p => p.user_id === ctx.userId);
  return {
    user: { id: ctx.userId, email: ctx.email }, workspaceId: ctx.workspaceId,
    ...mobileRuleFlags(sendingRollout(ctx.workspaceId)),
    chatEnabled, canWrite: true, canManageInboxes: !ctx.fixture && canManageInboxes(ctx.role),
    noDelivery: ctx.fixture, recipientDomain: ctx.fixture ? 'fixture.invalid' : undefined,
    mailboxes: [mailbox(ctx, box, preferences)], attention: [{ ...item, assistant: names.get(item.id) }], activity: [],
  };
}

export async function snapshot(ctx: MobileContext, target?: ActivityTarget) {
  const { db, userId, workspaceId, inboxIds } = ctx;
  const [profile, workspace, memberships, rows, preferences, failures] = await Promise.all([
    db.from('users').select('display_name').eq('id', userId).is('deleted_at', null).single(),
    db.from('workspaces').select('display_name,chat_send_confirm_enabled')
      .eq('id', workspaceId).is('deleted_at', null).single(),
    // What this person can switch to in Settings, in the order of the web switcher.
    db.from('workspaces').select('id,display_name,workspace_members!inner(user_id)')
      .eq('workspace_members.user_id', userId).is('deleted_at', null)
      .order('created_at', { ascending: true }).limit(200),
    inboxIds.length ? db.from('inboxes')
      .select('id,email_address,display_name,provider,status,last_error,visibility,owner_user_id,send_review_mode,send_approval_required,updated_at', { count: 'exact' })
      .eq('workspace_id', workspaceId).in('id', inboxIds).is('deleted_at', null).is('parked_at', null)
      .order('email_address') : null,
    inboxIds.length ? db.from('push_preferences')
      .select('inbox_id,enabled,payload_mode,quiet_start,quiet_end,quiet_timezone', { count: 'exact' })
      .eq('user_id', userId).in('inbox_id', inboxIds) : null,
    inboxIds.length ? db.from('scheduled_sends').select('id,inbox_id,created_at', { count: 'exact' })
      .eq('workspace_id', workspaceId).in('inbox_id', inboxIds).eq('status', 'error').is('sent_at', null)
      // A draft sent from the phone is still in Drafts, with what happened to it (phoneSend in activity.ts).
      .or('error_detail.is.null,error_detail.not.like.phone_draft*') : null,
  ]);
  if (profile.error || workspace.error || memberships.error || [rows, preferences, failures].some(r => r && (r.error || r.count !== r.data?.length)))
    throw new MobileError(503);
  const prefs = new Map(preferences?.data?.map(p => [p.inbox_id, p]));
  const boxes = (rows?.data ?? []).map(box => ({ ...box, status: connectionStatus(box) }));
  const visible = new Set(boxes.map(box => box.id));
  const askers: Askers = new Map();
  const [approvals, activity, connections] = await Promise.all([
    readApprovals({ ...ctx, inboxIds: [...visible] }, askers), readActivity(ctx, boxes, target, askers), readConnections(ctx, rows?.data ?? [])]);
  const names = await assistantNames(ctx, askers);
  const mailboxes = boxes.map(box => {
    const connection = connections.get(box.id);
    return { ...mailbox(ctx, box, prefs.get(box.id)), ...(connection && { connection: {
      ...connection, held: approvals.filter(item => item.mailboxId === box.id && item.canDecide !== false).length,
    } }) };
  });
  const attention = [
    ...approvals.map(item => ({ ...item, assistant: names.get(item.id) })),
    ...boxes.filter(box => connections.has(box.id)).map(box => ({
      kind: 'disconnected', id: box.id, mailboxId: box.id, createdAt: box.updated_at,
      revision: 0, recipients: [],
      subject: connections.get(box.id)?.state === 'unavailable' ? 'Mailbox unavailable' : 'Mailbox disconnected',
    })),
    ...(failures?.data ?? []).map(row => ({
      kind: 'failed', id: row.id, mailboxId: row.inbox_id, createdAt: row.created_at,
      revision: 0, recipients: [], subject: activity.some(item => item.id === row.id && 'outcomeUnknown' in item && item.outcomeUnknown)
        ? 'Check send status' : 'Scheduled send failed',
    })),
  ].filter(item => item.mailboxId && visible.has(item.mailboxId))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return {
    user: { id: userId, email: ctx.email, displayName: profile.data.display_name || undefined },
    workspaceId, workspaceName: workspace.data.display_name || undefined,
    workspaces: memberships.data.map(row => ({ id: row.id, name: row.display_name || undefined })),
    ...mobileRuleFlags(sendingRollout(workspaceId)),
    chatEnabled: workspace.data.chat_send_confirm_enabled, canWrite: true,
    canManageInboxes: !ctx.fixture && canManageInboxes(ctx.role),
    noDelivery: ctx.fixture, recipientDomain: ctx.fixture ? 'fixture.invalid' : undefined,
    mailboxes, attention,
    // A send says who asked for its approval.
    activity: activity.map(entry => ({ ...entry, assistant: names.get(('approvalId' in entry && entry.approvalId) || entry.id) })),
  };
}
