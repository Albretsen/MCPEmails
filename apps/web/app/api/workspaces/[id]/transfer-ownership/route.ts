import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { fetchWorkspaceRole } from '@/lib/workspace/roles';
import { recordWorkspaceAuditEvent } from '@/lib/workspace/audit-events';

/**
 * POST /api/workspaces/[id]/transfer-ownership   body: { userId }
 *
 * The owner hands the workspace to another member (MCPE-6). The new owner
 * gets the owner role; the old owner becomes an admin and can then leave like
 * anyone else. Billing stays on the workspace: the subscription, card and
 * invoices do not change, and the new owner manages them from Billing.
 *
 * Only the current owner may do this. Viewers cannot become owner (the SQL
 * refuses with viewer_cannot_own); make them a member first.
 */
const SQL_ERRORS: Record<string, { status: number; error: string }> = {
  not_a_member: { status: 404, error: 'That person is not a member of this workspace.' },
  viewer_cannot_own: {
    status: 400,
    error: 'A viewer cannot become the owner. Change their role to member or admin first.',
  },
  already_owner: { status: 400, error: 'That person already owns this workspace.' },
  workspace_not_found: { status: 404, error: 'Workspace not found.' },
};

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const { id: workspaceId } = await params;
  let body: { userId?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    // fall through to the validation below
  }
  const newOwnerId = typeof body.userId === 'string' ? body.userId : '';
  if (!workspaceId || !newOwnerId) {
    return NextResponse.json({ error: 'userId is required.', error_code: 'user_required' }, { status: 400 });
  }

  const callerRole = await fetchWorkspaceRole(supabase, workspaceId, user.id);
  if (!callerRole) {
    return NextResponse.json({ error: 'Workspace not found.' }, { status: 403 });
  }
  if (callerRole !== 'owner') {
    return NextResponse.json(
      { error: 'Only the workspace owner can hand over ownership.', error_code: 'owner_only' },
      { status: 403 },
    );
  }
  if (newOwnerId === user.id) {
    return NextResponse.json({ error: 'You already own this workspace.', error_code: 'already_owner' }, { status: 400 });
  }

  const service = createServiceRoleClient();
  const { data, error } = await service.rpc('transfer_workspace_ownership', {
    p_workspace_id: workspaceId,
    p_new_owner_id: newOwnerId,
  });

  if (error) {
    const known = Object.entries(SQL_ERRORS).find(([code]) => error.message?.includes(code));
    if (known) {
      return NextResponse.json({ ...known[1], error_code: known[0] }, { status: known[1].status });
    }
    console.error('[workspaces/transfer-ownership] failed:', error.message);
    return NextResponse.json({ error: 'Failed to transfer ownership.' }, { status: 500 });
  }

  const previousRole =
    data && typeof data === 'object' && 'previous_role_of_new_owner' in data
      ? (data as Record<string, unknown>).previous_role_of_new_owner
      : null;

  await recordWorkspaceAuditEvent(service, {
    workspaceId,
    actorUserId: user.id,
    kind: 'ownership_transferred',
    target: newOwnerId,
    details: { from_role: typeof previousRole === 'string' ? previousRole : null },
  });

  return NextResponse.json({ transferred: true, ownerId: newOwnerId, yourRole: 'admin' });
}
