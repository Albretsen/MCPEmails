import { isStaging } from '@/lib/env/app-env';
import { NextRequest, NextResponse, after } from 'next/server';
import { syncMailboxAddonForWorkspace } from '@/lib/stripe/mailbox-addon';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { isJsonRequest, isSameOrigin } from '@/lib/http/same-origin';
import { isInboxVisibility, ownsInbox, privateInboxLimitErrorBody } from '@/lib/inboxes/visibility';
import { checkPrivateInboxLimit } from '@/lib/plans/check-private-inbox-limit';
import { canManageInboxes, canManageWorkspace, fetchWorkspaceRole, insufficientRoleBody } from '@/lib/workspace/roles';
import { recordWorkspaceAuditEvent } from '@/lib/workspace/audit-events';
import { withMailSettingsSchema } from '@/lib/workspace/mail-settings-db';

/**
 * PATCH /api/inboxes/[id]/visibility
 *   { visibility: 'private' | 'company', owner_user_id?: string }
 *
 * Personal ('private') or company mailbox (migrations 20261111190000 and
 * 20261201220000_mailbox_access_read_send, MCPE-3/MCPE-4):
 *
 *   personal -> company  only the person who connected it hands it to the
 *                        company (everyone can send until owner/admins change
 *                        that, PUT /api/inboxes/[id]/access).
 *   company -> personal  only the workspace owner or an admin, handing it to
 *                        one member (`owner_user_id`; defaults to the caller
 *                        when the caller connected it). make_inbox_personal()
 *                        does it; everyone else loses access at once. A
 *                        member who connected a company mailbox gets 403.
 *
 * The row is read with the service role (an admin decides company mailboxes
 * they cannot open); someone else's personal mailbox and a mailbox outside
 * the caller's workspaces answer 404 either way, so there is no oracle.
 *
 * Also { workspace_instructions_opt_in: boolean } (MCPE-13), owner only.
 * GET and PATCH are the exported methods; any other answers 405 from Next.js.
 */

type Params = { params: Promise<{ id: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MAKE_PERSONAL_ERRORS: Record<string, { status: number; error: string }> = {
  not_found: { status: 404, error: 'Inbox not found.' },
  not_admin: { status: 403, error: 'Only owners and admins can make a company mailbox personal.' },
  not_company: { status: 409, error: 'This mailbox is already personal.' },
  not_member: { status: 400, error: 'The new owner must be a member of this workspace.' },
};

function scheduleAddonSync(workspaceId: string): void {
  // Company-wide mailboxes past the included ten are billed by the mailbox
  // add-on (and, on seat pricing, the sync also brings the seats in step), so
  // a switch either way re-syncs. After the response; a failure is logged and
  // never fails the change, which is already saved.
  after(() =>
    syncMailboxAddonForWorkspace(workspaceId)
      .then(() => undefined)
      .catch((err: unknown) => {
        if (isStaging()) console.error('[inbox-visibility] mailbox add-on sync failed:');
        else console.error('[inbox-visibility] mailbox add-on sync failed:', err instanceof Error ? err.message : String(err));
      }),
  );
}

/**
 * The inbox as its owner may change it: read through the RLS-scoped client
 * (a returned row proves membership and visibility), refused for a viewer
 * and for anyone but the person who connected it.
 */
async function ownedInbox(inboxId: string) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return { ok: false, response: NextResponse.json({ error: 'Unauthorized.' }, { status: 401 }) } as const;
  const { data: inbox, error } = await supabase
    .from('inboxes')
    .select('id, workspace_id, owner_user_id, visibility')
    .eq('id', inboxId)
    .is('deleted_at', null)
    .single();
  if (error || !inbox) return { ok: false, response: NextResponse.json({ error: 'Inbox not found.' }, { status: 404 }) } as const;
  const role = await fetchWorkspaceRole(supabase, inbox.workspace_id, user.id);
  if (!canManageInboxes(role)) {
    return {
      ok: false,
      response: NextResponse.json(insufficientRoleBody('Workspace viewers cannot change inbox settings.'), { status: 403 }),
    } as const;
  }
  if (!ownsInbox(inbox, user.id)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Only the person who connected this mailbox can change this.', error_code: 'not_inbox_owner' },
        { status: 403 },
      ),
    } as const;
  }
  return { ok: true, inbox, userId: user.id } as const;
}

/**
 * GET /api/inboxes/[id]/visibility (owner only):
 * { visibility, workspace_instructions_opt_in }. The opt-in is read on the
 * service role in its own query, so before the migration lands it answers
 * null rather than failing.
 */
export async function GET(_request: NextRequest, { params }: Params): Promise<NextResponse> {
  const { id: inboxId } = await params;
  if (!inboxId || typeof inboxId !== 'string' || inboxId.length > 100) {
    return NextResponse.json({ error: 'Invalid inbox ID.' }, { status: 400 });
  }
  const owned = await ownedInbox(inboxId);
  if (!owned.ok) return owned.response;
  const { data, error } = await withMailSettingsSchema(createServiceRoleClient())
    .from('inboxes')
    .select('workspace_instructions_opt_in')
    .eq('id', inboxId)
    .eq('workspace_id', owned.inbox.workspace_id)
    .is('deleted_at', null)
    .maybeSingle();
  const optIn = error ? null : (data as { workspace_instructions_opt_in?: unknown } | null)?.workspace_instructions_opt_in;
  return NextResponse.json({
    visibility: owned.inbox.visibility,
    workspace_instructions_opt_in: typeof optIn === 'boolean' ? optIn : null,
  });
}

async function setWorkspaceInstructionsOptIn(inboxId: string, value: unknown): Promise<NextResponse> {
  if (typeof value !== 'boolean') {
    return NextResponse.json({ error: 'workspace_instructions_opt_in must be a boolean.' }, { status: 400 });
  }
  const owned = await ownedInbox(inboxId);
  if (!owned.ok) return owned.response;
  const { data: saved, error } = await withMailSettingsSchema(createServiceRoleClient())
    .from('inboxes')
    .update({ workspace_instructions_opt_in: value, updated_at: new Date().toISOString() })
    .eq('id', inboxId)
    .eq('workspace_id', owned.inbox.workspace_id)
    .eq('owner_user_id', owned.userId)
    .is('deleted_at', null)
    .select('workspace_instructions_opt_in')
    .maybeSingle();
  if (error || !saved) {
    if (isStaging()) console.error('[inbox-visibility] opt-in update failed:');
    else console.error('[inbox-visibility] opt-in update failed:', error?.message ?? 'no row');
    return NextResponse.json({ error: 'Could not save this setting.' }, { status: 500 });
  }
  return NextResponse.json({ workspace_instructions_opt_in: (saved as { workspace_instructions_opt_in: boolean }).workspace_instructions_opt_in });
}

export async function PATCH(request: NextRequest, { params }: Params): Promise<NextResponse> {
  if (!isSameOrigin(request) || !isJsonRequest(request)) {
    return NextResponse.json({ error: 'Bad request.' }, { status: 403 });
  }

  const { id: inboxId } = await params;
  if (!inboxId || typeof inboxId !== 'string' || inboxId.length > 100) {
    return NextResponse.json({ error: 'Invalid inbox ID.' }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  const fields = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  // The other setting this route owns: whether a PRIVATE mailbox follows the
  // workspace AI instructions (MCPE-13). Same owner-only rule.
  if (!('visibility' in fields) && 'workspace_instructions_opt_in' in fields) {
    return await setWorkspaceInstructionsOptIn(inboxId, fields.workspace_instructions_opt_in);
  }
  const visibility = fields.visibility;
  if (!isInboxVisibility(visibility)) {
    return NextResponse.json({ error: "visibility must be 'private' or 'company'." }, { status: 400 });
  }
  const requestedOwner = fields.owner_user_id;
  if (requestedOwner !== undefined && requestedOwner !== null && (typeof requestedOwner !== 'string' || !UUID_RE.test(requestedOwner))) {
    return NextResponse.json({ error: 'owner_user_id must be a member id.' }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });

  const service = createServiceRoleClient();
  const { data: inbox, error: fetchError } = await service
    .from('inboxes')
    .select('id, workspace_id, owner_user_id, visibility, email_address')
    .eq('id', inboxId)
    .is('deleted_at', null)
    .maybeSingle();
  if (fetchError || !inbox) return NextResponse.json({ error: 'Inbox not found.' }, { status: 404 });

  // Role through the USER client (fetchWorkspaceRole's contract): no role
  // means not a member of this mailbox's workspace.
  const role = await fetchWorkspaceRole(supabase, inbox.workspace_id, user.id);
  const isMailboxOwner = ownsInbox(inbox, user.id);
  if (!role || (inbox.visibility !== 'company' && !isMailboxOwner)) {
    return NextResponse.json({ error: 'Inbox not found.' }, { status: 404 });
  }
  if (!canManageInboxes(role)) {
    return NextResponse.json(insufficientRoleBody('Workspace viewers cannot change inbox settings.'), { status: 403 });
  }

  if (inbox.visibility === visibility) return NextResponse.json({ visibility });

  // ── company -> personal: owner and admins only ─────────────────────────
  if (visibility === 'private') {
    if (!canManageWorkspace(role)) {
      return NextResponse.json(
        { error: MAKE_PERSONAL_ERRORS.not_admin.error, error_code: 'not_admin' },
        { status: 403 },
      );
    }
    const newOwner = typeof requestedOwner === 'string' ? requestedOwner.toLowerCase() : isMailboxOwner ? user.id : null;
    if (!newOwner) {
      return NextResponse.json({ error: 'Choose who keeps this mailbox (owner_user_id).' }, { status: 400 });
    }
    // The new owner's private count grows by one, so the per-person cap of
    // Business seat pricing applies exactly as on connect.
    const privateLimit = await checkPrivateInboxLimit({ db: service, workspaceId: inbox.workspace_id, userId: newOwner });
    if (privateLimit.atLimit) {
      return NextResponse.json(privateInboxLimitErrorBody(privateLimit), { status: 402 });
    }
    const { data: moved, error: rpcError } = await service.rpc('make_inbox_personal', {
      p_inbox_id: inbox.id,
      p_actor: user.id,
      p_new_owner: newOwner,
    });
    if (rpcError) {
      const known = MAKE_PERSONAL_ERRORS[String(rpcError.message ?? '').trim()];
      if (known) return NextResponse.json({ error: known.error, error_code: rpcError.message.trim() }, { status: known.status });
      if (isStaging()) console.error('[inbox-visibility] make_inbox_personal failed:');
      else console.error('[inbox-visibility] make_inbox_personal failed:', rpcError.message);
      return NextResponse.json({ error: 'Could not change who can use this mailbox.' }, { status: 500 });
    }
    const result = (moved ?? {}) as { from_owner?: unknown; to_owner?: unknown };
    // Security audit view (never throws).
    await recordWorkspaceAuditEvent(service, {
      workspaceId: inbox.workspace_id,
      actorUserId: user.id,
      kind: 'inbox_made_personal',
      target: inbox.id,
      details: {
        inbox: inbox.email_address,
        from_owner: result.from_owner ?? inbox.owner_user_id ?? null,
        to_owner: result.to_owner ?? newOwner,
      },
    });
    scheduleAddonSync(inbox.workspace_id);
    return NextResponse.json({ visibility: 'private', owner_user_id: newOwner });
  }

  // ── personal -> company: only the person who connected it ──────────────
  if (!isMailboxOwner) {
    return NextResponse.json(
      {
        error: 'Only the person who connected this mailbox can share it with the company.',
        error_code: 'not_inbox_owner',
      },
      { status: 403 },
    );
  }
  const { data: saved, error: updateError } = await service
    .from('inboxes')
    .update({ visibility, updated_at: new Date().toISOString() })
    .eq('id', inboxId)
    .eq('workspace_id', inbox.workspace_id)
    .eq('owner_user_id', user.id)
    .is('deleted_at', null)
    .select('visibility')
    .maybeSingle();
  if (updateError || !saved) {
    if (isStaging()) console.error('[inbox-visibility] update failed:');
    else console.error('[inbox-visibility] update failed:', updateError?.message ?? 'no row');
    return NextResponse.json({ error: 'Could not change who can use this mailbox.' }, { status: 500 });
  }
  // Security audit view (never throws).
  await recordWorkspaceAuditEvent(service, {
    workspaceId: inbox.workspace_id,
    actorUserId: user.id,
    kind: 'inbox_visibility_changed',
    target: inboxId,
    details: {
      from: inbox.visibility,
      to: saved.visibility,
      ...(typeof inbox.email_address === 'string' ? { inbox: inbox.email_address } : {}),
    },
  });
  scheduleAddonSync(inbox.workspace_id);
  return NextResponse.json({ visibility: saved.visibility });
}
