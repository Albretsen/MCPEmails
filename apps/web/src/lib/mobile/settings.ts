import { canManageMailbox, canManageWorkspace } from '@/lib/workspace/roles';
import { MobileError, type MobileContext } from './auth.ts';

type Preferences = {
  enabled: boolean;
  payloadMode: 'rich' | 'private';
  quietStart: number | null;
  quietEnd: number | null;
  quietTimezone: string | null;
};

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && !!value && !Array.isArray(value);
}

function minute(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 1440;
}

export function validPreferences(p: unknown): p is Preferences {
  if (!record(p) || Object.keys(p).length !== 5 || typeof p.enabled !== 'boolean' ||
      (p.payloadMode !== 'rich' && p.payloadMode !== 'private')) return false;
  if (p.quietStart === null && p.quietEnd === null && p.quietTimezone === null) return true;
  if (!minute(p.quietStart) || !minute(p.quietEnd) || typeof p.quietTimezone !== 'string' ||
      !/^[a-zA-Z0-9_+./-]{1,64}$/.test(p.quietTimezone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: p.quietTimezone });
    return true;
  } catch { return false; }
}

export function canEditPolicy(ctx: MobileContext, inbox: { visibility: string; owner_user_id: string | null }) {
  return canManageWorkspace(ctx.role) && canManageMailbox(ctx.role, inbox, ctx.userId);
}

export async function changeSetting(ctx: MobileContext, kind: 'policy' | 'notifications', body: unknown) {
  if (!record(body) || Object.keys(body).length !== 2 || typeof body.mailboxId !== 'string') throw new MobileError(400);
  const id = body.mailboxId;
  if (!ctx.inboxIds.includes(id)) throw new MobileError(403);
  const { db, workspaceId, userId } = ctx;
  const inbox = await db.from('inboxes').select('visibility,owner_user_id,send_review_mode,updated_at')
    .eq('workspace_id', workspaceId).eq('id', id).is('deleted_at', null).is('parked_at', null).maybeSingle();
  if (inbox.error) throw new MobileError(503);
  if (!inbox.data) throw new MobileError(403);
  const now = new Date().toISOString();

  // Browser notifications are personal to the reader. The sending rule is a
  // separate owner/admin gate governed by the mailbox management permission.
  if (kind === 'notifications') {
    const p = body.preferences;
    if (!validPreferences(p)) throw new MobileError(400);
    const result = await db.from('push_preferences').upsert({
      user_id: userId, inbox_id: id, enabled: p.enabled, payload_mode: p.payloadMode,
      quiet_start: p.quietStart, quiet_end: p.quietEnd, quiet_timezone: p.quietTimezone, updated_at: now,
    }, { onConflict: 'user_id,inbox_id' });
    if (result.error) throw new MobileError(503);
    return;
  }
  if (!canEditPolicy(ctx, inbox.data)) throw new MobileError(403);
  const mode = body.policy;
  if (mode !== 'dashboard' && mode !== 'inline' && mode !== 'chat' && mode !== 'off') throw new MobileError(400);
  if (mode === inbox.data.send_review_mode) return;
  if (mode === 'chat') {
    const flag = await db.from('workspaces').select('chat_send_confirm_enabled').eq('id', workspaceId).single();
    if (flag.error || !flag.data.chat_send_confirm_enabled) throw new MobileError(403);
  }
  const result = await db.from('inboxes').update({
    send_review_mode: mode, send_approval_required: mode === 'inline' || mode === 'dashboard', updated_at: now,
  }).eq('workspace_id', workspaceId).eq('id', id).eq('updated_at', inbox.data.updated_at)
    .is('deleted_at', null).is('parked_at', null).select('id').maybeSingle();
  if (result.error) throw new MobileError(503);
  if (!result.data) throw new MobileError(409);
}
