import { t } from '../i18n/index.ts';
// Shared RLS reads for the device and Mac helper. The caller authenticates
// the client and supplies the fixed workspace and mailbox allowlist.
import type { PostgrestClient } from '@supabase/postgrest-js';
import {
  isAppData, isApprovalDraft, isId, isPolicy, isRecord,
  type AppData, type AttentionItem, type NotificationPreferences,
} from './contract.ts';

type Scope = {
  client: Pick<PostgrestClient, 'from'>;
  userId: string;
  workspaceId: string;
  inboxIds: string[];
};

function complete<T>(result: { data: T[] | null; error: unknown; count: number | null }): T[] {
  if (result.error || !Array.isArray(result.data) || result.data.length !== result.count) throw new Error('Incomplete read');
  return result.data;
}

export const isolated = (address: string) => /^[a-z0-9._+%-]+@fixture\.invalid$/i.test(address);

const defaults: NotificationPreferences = {
  enabled: true, payloadMode: 'rich', quietStart: null, quietEnd: null, quietTimezone: null,
};

export async function snapshot({ client, userId, workspaceId, inboxIds }: Scope, canWrite = false): Promise<AppData | null> {
  if (!isId(userId) || !isId(workspaceId) || !inboxIds.length ||
      !inboxIds.every(isId) || new Set(inboxIds).size !== inboxIds.length) return null;
  const [profile, workspace, owner, rows, preferences, pending, failures] = await Promise.all([
    client.from('users').select('id,email,display_name').eq('id', userId).is('deleted_at', null).maybeSingle(),
    client.from('workspaces').select('id,owner_id,display_name,chat_send_confirm_enabled')
      .eq('id', workspaceId).eq('owner_id', userId).is('deleted_at', null).maybeSingle(),
    client.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', userId).maybeSingle(),
    client.from('inboxes').select('id,email_address,display_name,provider,status,send_review_mode,send_approval_required,updated_at', { count: 'exact' })
      .eq('workspace_id', workspaceId).eq('owner_user_id', userId).eq('visibility', 'private')
      .is('deleted_at', null).is('parked_at', null).in('id', inboxIds).order('email_address'),
    client.from('push_preferences').select('inbox_id,enabled,payload_mode,quiet_start,quiet_end,quiet_timezone', { count: 'exact' })
      .eq('user_id', userId).in('inbox_id', inboxIds),
    client.from('send_approvals').select('id,inbox_id,summary,revision,created_at,send_at', { count: 'exact' })
      .eq('workspace_id', workspaceId).in('inbox_id', inboxIds).eq('status', 'pending')
      .eq('operation', 'email_send').eq('requested_by', userId).eq('payload_encrypted', true)
      .eq('payload', '{}').is('api_key_id', null).is('dispatch_scheduled_send_id', null)
      .or('expires_at.is.null,expires_at.gt.' + new Date().toISOString()).order('created_at', { ascending: false }),
    client.from('scheduled_sends').select('id,inbox_id,created_at', { count: 'exact' })
      .eq('workspace_id', workspaceId).in('inbox_id', inboxIds).eq('status', 'error').is('sent_at', null),
  ]);
  if (profile.error || workspace.error || owner.error) throw new Error('Account unavailable');
  if (profile.data?.email !== 'mobile@fixture.invalid' || profile.data.id !== userId ||
      workspace.data?.owner_id !== userId || workspace.data.id !== workspaceId || owner.data?.role !== 'owner') return null;
  const visible = complete(rows);
  if (visible.length !== inboxIds.length || visible.some(row => !inboxIds.includes(row.id) ||
      !/^mobile-\d+@fixture\.invalid$/.test(row.email_address))) return null;
  const byMailbox = new Map(complete(preferences).map(row => [row.inbox_id, row]));
  const attention: AttentionItem[] = [];
  const mailboxes = visible.map(row => {
    if (!isPolicy(row.send_review_mode) || row.send_approval_required !== ['dashboard', 'inline'].includes(row.send_review_mode)) {
      throw new Error('Inconsistent review policy');
    }
    const p = byMailbox.get(row.id);
    if (row.status !== 'active') attention.push({
      id: row.id, kind: 'disconnected', mailboxId: row.id, createdAt: row.updated_at,
      subject: t('Mailbox disconnected'), revision: 0, recipients: [],
    });
    return {
      id: row.id, email: row.email_address, displayName: row.display_name || row.email_address,
      provider: row.provider, status: row.status, canEdit: canWrite, policy: row.send_review_mode,
      notifications: p ? {
        enabled: p.enabled, payloadMode: p.payload_mode, quietStart: p.quiet_start,
        quietEnd: p.quiet_end, quietTimezone: p.quiet_timezone,
      } : defaults,
    };
  });
  for (const row of complete(pending)) {
    const summary = isRecord(row.summary) ? row.summary : {};
    const subject = typeof summary.subject === 'string' && summary.subject.trim() ? summary.subject : t('Send awaiting approval');
    const draft = {
      subject, to: summary.to, cc: summary.cc ?? [], bcc: summary.bcc ?? [],
      body: summary.body,
      sendAt: summary.sendAt ?? row.send_at ?? null,
    };
    // Never show a partially redacted draft as actionable.
    const editable = isApprovalDraft(draft) && [...draft.to, ...draft.cc, ...draft.bcc].every(isolated);
    attention.push({
      id: row.id, mailboxId: row.inbox_id, kind: 'approval', createdAt: row.created_at,
      subject, recipients: editable ? draft.to : [], revision: row.revision,
      ...(editable ? { draft } : {}),
    });
  }
  for (const row of complete(failures)) attention.push({
    id: row.id, mailboxId: row.inbox_id, kind: 'failed', subject: t('Scheduled send failed'),
    createdAt: row.created_at, revision: 0, recipients: [],
  });
  attention.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const data = {
    user: { id: userId, email: profile.data.email, displayName: profile.data.display_name ?? undefined },
    workspaceId, workspaceName: workspace.data.display_name ?? undefined, chatEnabled: workspace.data.chat_send_confirm_enabled,
    canWrite, mailboxes, attention, noDelivery: true, recipientDomain: 'fixture.invalid',
  };
  if (!isAppData(data)) throw new Error('Unexpected data');
  return data;
}
