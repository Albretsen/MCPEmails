import { NextRequest, NextResponse, after } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { ACTIVE_WORKSPACE_COOKIE } from '@/lib/workspace/active';
import { fetchWorkspaceRole } from '@/lib/workspace/roles';
import { removeWorkspaceMember } from '@/lib/workspace/membership';
import { syncBusinessSeatsForWorkspace } from '@/lib/stripe/business-seats';
import { syncMailboxAddonForWorkspace } from '@/lib/stripe/mailbox-addon';
import { parkMovedMailboxes } from '@/lib/workspace/park-moved-mailboxes';
import { recordWorkspaceAuditEvent } from '@/lib/workspace/audit-events';

/**
 * POST /api/workspaces/[id]/leave
 *
 * The caller removes THEMSELVES from a workspace they were invited to.
 *
 * WHY THIS EXISTS. DELETE /api/workspaces/members/[userId] has always refused
 * self-removal with the sentence 'You cannot remove yourself. Use "Leave
 * workspace" instead.' There was no "Leave workspace": no route, no dashboard
 * control, no translation key anywhere in the app. A person who accepted an
 * invite could not get back out of the workspace by any means, and had to ask
 * an owner or admin to eject them. This is that flow.
 *
 * Rules:
 *  - The OWNER cannot leave: a workspace whose owner walked away has no one
 *    who can delete it, manage billing, or change roles. An owner who wants
 *    out hands the workspace to another member first
 *    (POST /api/workspaces/[id]/transfer-ownership), or deletes it.
 *  - The leaver's private mailboxes go with them, to a workspace they own,
 *    with the same ids; company mailboxes they connected stay and pass to the
 *    owner (move_member_mailboxes_on_leave, MCPE-6).
 *  - Anyone else may leave, with no approval from anybody.
 *  - Leaving soft-revokes the leaver's API keys in this workspace, using the
 *    same helper the admin-removal path uses. A leaver whose MCP credential
 *    kept working would be the same hole as a removed member's.
 *
 * The active-workspace cookie is cleared when it pointed at the workspace just
 * left. Verified against resolveActiveWorkspaceId rather than assumed: it only
 * honours the cookie after re-checking membership
 * (`.eq('workspace_id', preferred)` on workspace_members) and otherwise falls
 * back to the user's earliest-joined workspace, so a stale cookie already
 * resolves cleanly. Clearing it is belt and braces, and matches what the
 * workspace-delete route does with the same cookie.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const supabase = await createClient();

  // 1. Authenticate.
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const { id: workspaceId } = await params;
  if (!workspaceId) {
    return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 });
  }

  // 2. Resolve the caller's own role with the USER client, which is both the
  //    authorization check (RLS on workspace_members proves the membership is
  //    real) and the owner guard's input.
  const callerRole = await fetchWorkspaceRole(supabase, workspaceId, user.id);
  if (!callerRole) {
    return NextResponse.json({ error: 'Workspace not found.' }, { status: 403 });
  }

  // 3. The owner cannot leave their own workspace.
  if (callerRole === 'owner') {
    return NextResponse.json(
      {
        error: 'You own this workspace, so you cannot leave it yet. Make another member the owner first, from Members.',
        error_code: 'owner_cannot_leave',
      },
      { status: 403 },
    );
  }

  // 4. Revoke the leaver's keys in this workspace and drop the membership row.
  //    Service-role: setting api_keys.deleted_at moves the row out of its own
  //    RLS SELECT policy, which Postgres refuses under the user's context.
  //    Authorization was fully established in step 2 and every write below is
  //    scoped to this workspace and this user.
  const service = createServiceRoleClient();
  const { error: leaveError, mailboxes } = await removeWorkspaceMember(service, workspaceId, user.id);

  if (leaveError) {
    console.error('[workspaces/leave] Leave failed:', leaveError.message);
    return NextResponse.json({ error: 'Failed to leave the workspace.' }, { status: 500 });
  }

  // Business billed per person: someone who leaves stops being billed
  // (business-seats.ts). After the response; never throws.
  // Moved mailboxes count against the plan of the workspace they landed in:
  // above its inbox cap they are parked, as on a downgrade (never deleted).
  const parkedInboxIds = mailboxes?.movedInboxIds.length
    ? await parkMovedMailboxes(service, mailboxes.targetWorkspaceId, mailboxes.movedInboxIds)
    : [];

  // Moved mailboxes change the mailbox count on both sides.
  after(async () => {
    await syncBusinessSeatsForWorkspace(workspaceId);
    if (mailboxes?.movedInboxIds.length) {
      await syncMailboxAddonForWorkspace(workspaceId);
      if (mailboxes.targetWorkspaceId) await syncMailboxAddonForWorkspace(mailboxes.targetWorkspaceId);
    }
  });

  // Security audit view (never throws).
  await recordWorkspaceAuditEvent(service, {
    workspaceId,
    actorUserId: user.id,
    kind: 'member_left',
    target: user.id,
    details: {
      role: callerRole,
      mailboxes_moved: mailboxes?.movedInboxIds.length ?? 0,
      mailboxes_parked: parkedInboxIds.length,
      company_mailboxes_handed_over: mailboxes?.companyInboxesHandedOver ?? 0,
    },
  });

  const res = NextResponse.json({
    left: true,
    workspaceId,
    mailboxesMoved: mailboxes?.movedInboxIds.length ?? 0,
    mailboxesParked: parkedInboxIds.length,
    movedToWorkspaceId: mailboxes?.movedInboxIds.length ? mailboxes.targetWorkspaceId : null,
  });
  if (request.cookies.get(ACTIVE_WORKSPACE_COOKIE)?.value === workspaceId) {
    res.cookies.set(ACTIVE_WORKSPACE_COOKIE, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 0,
    });
  }
  return res;
}
