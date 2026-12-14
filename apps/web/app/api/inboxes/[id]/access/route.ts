import { isStaging } from '@/lib/env/app-env';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { isJsonRequest, isSameOrigin } from '@/lib/http/same-origin';
import { canManageWorkspace, fetchWorkspaceRole } from '@/lib/workspace/roles';
import { recordWorkspaceAuditEvent } from '@/lib/workspace/audit-events';

/**
 * PUT /api/inboxes/[id]/access
 *   { everyone_access?: 'read' | 'send' | null,
 *     grants?: [{ user_id, access: 'read' | 'send' | null }] }
 *
 * Who can read and who can send from a COMPANY mailbox (MCPE-3, migration
 * 20261201220000_mailbox_access_read_send). Owner and admins only.
 *
 *   everyone_access  what every member gets; null = only the chosen people.
 *                    Left out = unchanged.
 *   grants           a PATCH list of per-person rows: 'read' or 'send' sets
 *                    the person's level (overriding the everyone level), null
 *                    removes their row. People not listed are unchanged.
 *
 * A personal mailbox, a missing one and one in a workspace the caller is not
 * in all answer 404 (no oracle: a personal mailbox is nobody else's business,
 * admins included). A member gets 403 on a company mailbox.
 *
 * The write is set_inbox_access() (service role, actor = the caller), which
 * re-checks all of it under a row lock. One workspace audit event
 * 'inbox_access_changed' records what changed, including an admin adding
 * themselves ("self").
 *
 * Answers { everyone_access, grants: [{ user_id, access }] } as saved.
 * PUT is the only exported method; any other answers 405 from Next.js.
 */

type Params = { params: Promise<{ id: string }> };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_GRANTS = 500;
/** Audit details stay small: the first changes, and a count of the rest. */
const MAX_AUDIT_CHANGES = 50;

type Access = 'read' | 'send';
type Grant = { user_id: string; access: Access | null };

const isAccessOrNull = (v: unknown): v is Access | null => v === null || v === 'read' || v === 'send';

/** The body, or a one-line reason it is not acceptable. Exported for tests. */
export function parseAccessBody(
  body: unknown,
): { ok: true; setEveryone: boolean; everyone: Access | null; grants: Grant[] | null } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'Request body must be a JSON object.' };
  const b = body as Record<string, unknown>;
  const setEveryone = Object.prototype.hasOwnProperty.call(b, 'everyone_access');
  if (setEveryone && !isAccessOrNull(b.everyone_access)) {
    return { ok: false, error: "everyone_access must be 'read', 'send' or null." };
  }
  let grants: Grant[] | null = null;
  if (b.grants !== undefined) {
    if (!Array.isArray(b.grants) || b.grants.length > MAX_GRANTS) return { ok: false, error: 'grants must be a list.' };
    grants = [];
    const seen = new Set<string>();
    for (const g of b.grants) {
      const row = g && typeof g === 'object' ? (g as Record<string, unknown>) : null;
      if (!row || typeof row.user_id !== 'string' || !UUID_RE.test(row.user_id) || !isAccessOrNull(row.access)) {
        return { ok: false, error: "Each grant needs a user_id and access 'read', 'send' or null." };
      }
      const id = row.user_id.toLowerCase();
      if (seen.has(id)) return { ok: false, error: 'Each person can appear once.' };
      seen.add(id);
      grants.push({ user_id: id, access: row.access });
    }
  }
  if (!setEveryone && grants === null) return { ok: false, error: 'Nothing to change.' };
  return { ok: true, setEveryone, everyone: setEveryone ? (b.everyone_access as Access | null) : null, grants };
}

const RPC_ERRORS: Record<string, { status: number; error: string }> = {
  not_found: { status: 404, error: 'Mailbox not found.' },
  not_admin: { status: 403, error: 'Only owners and admins can change who can use a company mailbox.' },
  not_member: { status: 400, error: 'Everyone listed must be a member of this workspace.' },
  bad_access: { status: 400, error: "Access must be 'read' or 'send'." },
};

export async function PUT(request: NextRequest, { params }: Params): Promise<NextResponse> {
  if (!isSameOrigin(request) || !isJsonRequest(request)) {
    return NextResponse.json({ error: 'Bad request.' }, { status: 403 });
  }

  const { id: rawId } = await params;
  if (typeof rawId !== 'string' || !UUID_RE.test(rawId)) {
    return NextResponse.json({ error: 'Mailbox not found.' }, { status: 404 });
  }
  const inboxId = rawId.toLowerCase();

  const parsed = parseAccessBody(await request.json().catch(() => null));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });

  // Service role: an admin decides company mailboxes they cannot open
  // themselves (shared with chosen people), which RLS would hide.
  const service = createServiceRoleClient();
  const { data: inbox, error: fetchError } = await service
    .from('inboxes')
    .select('id, workspace_id, visibility, email_address')
    .eq('id', inboxId)
    .is('deleted_at', null)
    .maybeSingle();
  if (fetchError || !inbox) return NextResponse.json({ error: 'Mailbox not found.' }, { status: 404 });

  // Role through the USER client (fetchWorkspaceRole's contract).
  const role = await fetchWorkspaceRole(supabase, inbox.workspace_id, user.id);
  if (!role || inbox.visibility !== 'company') {
    return NextResponse.json({ error: 'Mailbox not found.' }, { status: 404 });
  }
  if (!canManageWorkspace(role)) {
    return NextResponse.json({ error: RPC_ERRORS.not_admin.error, error_code: 'not_admin' }, { status: 403 });
  }

  const { data: result, error: rpcError } = await service.rpc('set_inbox_access', {
    p_inbox_id: inboxId,
    p_actor: user.id,
    p_set_everyone: parsed.setEveryone,
    // The generated types say string; null (chosen people only) is valid SQL.
    p_everyone: parsed.everyone as string,
    p_grants: parsed.grants,
  });
  if (rpcError) {
    const known = RPC_ERRORS[String(rpcError.message ?? '').trim()];
    if (known) {
      return NextResponse.json({ error: known.error, error_code: rpcError.message.trim() }, { status: known.status });
    }
    if (isStaging()) console.error('[inbox-access] set_inbox_access failed:');
    else console.error('[inbox-access] set_inbox_access failed:', rpcError.message);
    return NextResponse.json({ error: 'Could not change who can use this mailbox.' }, { status: 500 });
  }

  const outcome = (result ?? {}) as {
    email_address?: unknown;
    everyone?: { from: unknown; to: unknown } | null;
    changes?: Array<{ user_id: string; from: unknown; to: unknown }>;
    self?: unknown;
  };
  const changes = Array.isArray(outcome.changes) ? outcome.changes : [];
  if (outcome.everyone || changes.length > 0) {
    // Security audit view (never throws).
    await recordWorkspaceAuditEvent(service, {
      workspaceId: inbox.workspace_id,
      actorUserId: user.id,
      kind: 'inbox_access_changed',
      target: inboxId,
      details: {
        inbox: typeof outcome.email_address === 'string' ? outcome.email_address : inbox.email_address,
        ...(outcome.everyone ? { everyone: outcome.everyone } : {}),
        changes: changes.slice(0, MAX_AUDIT_CHANGES),
        ...(changes.length > MAX_AUDIT_CHANGES ? { changes_more: changes.length - MAX_AUDIT_CHANGES } : {}),
        self: outcome.self === true,
      },
    });
  }

  // What is saved now, for the dashboard to show.
  const [{ data: saved }, { data: rows }] = await Promise.all([
    service.from('inboxes').select('everyone_access').eq('id', inboxId).maybeSingle(),
    service.from('inbox_access').select('user_id, access').eq('inbox_id', inboxId),
  ]);
  const everyone = (saved as { everyone_access?: unknown } | null)?.everyone_access;
  return NextResponse.json({
    everyone_access: everyone === 'read' || everyone === 'send' ? everyone : null,
    grants: (Array.isArray(rows) ? rows : [])
      .filter((r: { user_id?: unknown; access?: unknown }) => typeof r.user_id === 'string' && (r.access === 'read' || r.access === 'send'))
      .map((r: { user_id: string; access: string }) => ({ user_id: r.user_id, access: r.access })),
  });
}
