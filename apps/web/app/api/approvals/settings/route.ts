import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { isJsonRequest, isSameOrigin } from '@/lib/http/same-origin';
import { canManageWorkspace, fetchWorkspaceRole } from '@/lib/workspace/roles';
import { recordWorkspaceAuditEvent } from '@/lib/workspace/audit-events';
import { isApprovalWindowHours, storedApprovalWindowHours } from '@/lib/approvals/window';
import {
  fanoutLimitColumnValue,
  isFanoutRecipientLimit,
  MAX_FANOUT_RECIPIENT_LIMIT,
  MIN_FANOUT_RECIPIENT_LIMIT,
  storedFanoutRecipientLimit,
} from '@/lib/approvals/fanout-limit';

/**
 * The active workspace's approval settings:
 *
 *   windowHours           workspaces.approval_window_hours (migration
 *                         20261114110000): how long a held send stays decidable.
 *   fanoutRecipientLimit  workspaces.fanout_recipient_limit (migrations
 *                         20261103120000, 20261201150000): distinct recipients
 *                         one identical message may reach from one inbox in an
 *                         hour before further copies are held for approval.
 *
 *   GET  any member: { windowHours, fanoutRecipientLimit, canEdit }
 *   PUT  owner or admin, same origin, JSON, either or both of
 *        { windowHours: 24 | 72 | 168 | 336, fanoutRecipientLimit: 5..500 }.
 *        Written with the service role (workspaces has no user write
 *        privilege); every change lands in workspace_audit_events.
 */

type SettingsRow = { approval_window_hours?: unknown; fanout_recipient_limit?: unknown } | null;

async function caller() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId) return null;
  const role = await fetchWorkspaceRole(supabase, workspaceId, user.id);
  return role ? { user, workspaceId, role } : null;
}

async function readSettings(workspaceId: string) {
  return createServiceRoleClient()
    .from('workspaces')
    .select('approval_window_hours, fanout_recipient_limit')
    .eq('id', workspaceId)
    .is('deleted_at', null)
    .maybeSingle();
}

function settingsOf(row: SettingsRow) {
  return {
    windowHours: storedApprovalWindowHours(row?.approval_window_hours),
    fanoutRecipientLimit: storedFanoutRecipientLimit(row?.fanout_recipient_limit),
  };
}

export async function GET(): Promise<NextResponse> {
  const c = await caller();
  if (!c) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  const { data, error } = await readSettings(c.workspaceId);
  if (error) {
    console.error('[approvals/settings] read failed:', error.message);
    return NextResponse.json({ error: 'Could not load the approval settings.' }, { status: 500 });
  }
  if (!data) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 });
  return NextResponse.json({ ...settingsOf(data as SettingsRow), canEdit: canManageWorkspace(c.role) });
}

export async function PUT(request: NextRequest): Promise<NextResponse> {
  if (!isSameOrigin(request) || !isJsonRequest(request)) {
    return NextResponse.json({ error: 'Bad request.' }, { status: 403 });
  }
  const c = await caller();
  if (!c) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  if (!canManageWorkspace(c.role)) {
    return NextResponse.json(
      { error: 'Only workspace owners and admins can change approval settings.', error_code: 'insufficient_role' },
      { status: 403 },
    );
  }

  const raw = await request.json().catch(() => null);
  const body = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const hasWindow = 'windowHours' in body;
  const hasLimit = 'fanoutRecipientLimit' in body;
  if (!hasWindow && !hasLimit) {
    return NextResponse.json(
      { error: 'Send windowHours or fanoutRecipientLimit.', error_code: 'nothing_to_change' },
      { status: 400 },
    );
  }
  if (hasWindow && !isApprovalWindowHours(body.windowHours)) {
    return NextResponse.json(
      { error: 'windowHours must be 24, 72, 168 or 336.', error_code: 'invalid_window' },
      { status: 400 },
    );
  }
  if (hasLimit && !isFanoutRecipientLimit(body.fanoutRecipientLimit)) {
    return NextResponse.json(
      {
        error: `fanoutRecipientLimit must be a whole number from ${MIN_FANOUT_RECIPIENT_LIMIT} to ${MAX_FANOUT_RECIPIENT_LIMIT}.`,
        error_code: 'invalid_fanout_limit',
      },
      { status: 400 },
    );
  }

  const patch: { approval_window_hours?: number; fanout_recipient_limit?: number | null } = {};
  if (hasWindow) patch.approval_window_hours = body.windowHours as number;
  if (hasLimit) patch.fanout_recipient_limit = fanoutLimitColumnValue(body.fanoutRecipientLimit as number);

  const service = createServiceRoleClient();
  const { data: before } = await readSettings(c.workspaceId);
  const previous = settingsOf(before as SettingsRow);

  const { data: saved, error } = await service
    .from('workspaces')
    .update(patch)
    .eq('id', c.workspaceId)
    .is('deleted_at', null)
    .select('approval_window_hours, fanout_recipient_limit')
    .maybeSingle();
  if (error || !saved) {
    console.error('[approvals/settings] update failed:', error?.message ?? 'no row');
    return NextResponse.json({ error: 'Could not save the approval settings.' }, { status: 500 });
  }
  const now = settingsOf(saved as SettingsRow);

  const audit = async (kind: 'approval_window_changed' | 'fanout_limit_changed', details: Record<string, unknown>) => {
    const logged = await recordWorkspaceAuditEvent(service, {
      workspaceId: c.workspaceId,
      actorUserId: c.user.id,
      kind,
      target: null,
      details,
    });
    if (!logged) {
      console.error(`[approvals/settings] AUDIT ROW LOST for a saved ${kind}`, {
        workspace_id: c.workspaceId,
        actor_user_id: c.user.id,
      });
    }
  };
  if (hasWindow && previous.windowHours !== now.windowHours) {
    await audit('approval_window_changed', { from_hours: previous.windowHours, to_hours: now.windowHours });
  }
  if (hasLimit && previous.fanoutRecipientLimit !== now.fanoutRecipientLimit) {
    await audit('fanout_limit_changed', { from: previous.fanoutRecipientLimit, to: now.fanoutRecipientLimit });
  }

  return NextResponse.json(now);
}
