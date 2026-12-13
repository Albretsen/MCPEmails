import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { validateCsrfToken } from '@/lib/oauth/csrf';
import { isJsonRequest, isSameOrigin } from '@/lib/http/same-origin';
import { decideApproval, parseRenderedRevision } from '@/lib/approvals/decide';
import { approvalAccess, embeddedInbox, holdReasonOf } from '@/lib/approvals/access';
import { canAccessInbox } from '@/lib/inboxes/visibility';
import { checkLink, loadApprovalLink, spendApprovalLinks } from '@/lib/approvals/request-links';

/**
 * Decision endpoint for the authenticated review page (/approvals/[id]).
 *
 * This module deliberately exports ONLY `POST`. There is no GET handler: a
 * link that sends an email by being fetched would be a serious bug, and this
 * URL is reachable from inside an AI conversation where link-preview bots and
 * scanners routinely issue GETs. Any other method falls through to Next.js's
 * 405.
 *
 * It differs from `PATCH /api/approvals` in exactly one way: the workspace is
 * resolved from the approval row itself rather than from the active-workspace
 * cookie. A review link arrives from a Claude conversation and has no
 * relationship to whichever workspace the browser last had selected.
 *
 * The decision itself is delegated to `decideApproval` so the atomic claim and
 * the `scheduled_sends` dispatcher marker stay on one shared code path with
 * the dashboard panel. See `docs/mcp-apps/contract.md` §6.
 *
 * FROM AN EMAIL OR SLACK LINK (MCPE-12). /approvals/link/<token> posts here
 * with `link_token`. Everything above still applies (session, CSRF, role,
 * revision); the token only narrows it: it must belong to this approval, to
 * this person (an email link) or to nobody in particular (a Slack link), be
 * unused and unexpired. The decision is then recorded as `email` or `slack`,
 * and every link of the send is used up. A token never stands in for a session.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  if (!isSameOrigin(request) || !isJsonRequest(request)) {
    return NextResponse.json({ error: 'Bad request.' }, { status: 403 });
  }

  const auth = await createClient();
  const {
    data: { user },
  } = await auth.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });

  const body = await request.json().catch(() => null);
  const decision = body?.decision;
  const csrfToken = body?.csrf_token;
  // The version of the request the page rendered. An approve of any other
  // version is refused as `changed` (see decideApproval).
  const revision = parseRenderedRevision(body?.revision);

  if (decision !== 'approve' && decision !== 'reject') {
    return NextResponse.json({ error: 'A decision is required.' }, { status: 400 });
  }
  if (typeof csrfToken !== 'string' || !(await validateCsrfToken(csrfToken, user.id))) {
    return NextResponse.json(
      { error: 'This page expired. Reload it and try again.', code: 'csrf' },
      { status: 403 },
    );
  }

  const db = createServiceRoleClient();

  const { data: approval } = await db
    .from('send_approvals')
    .select('id, workspace_id, inbox_id, hold_reason, inboxes(owner_user_id, visibility)')
    .eq('id', id)
    .maybeSingle();

  const { data: membership } = approval
    ? await db
        .from('workspace_members')
        .select('role')
        .eq('workspace_id', approval.workspace_id)
        .eq('user_id', user.id)
        .maybeSingle()
    : { data: null };

  // A missing approval and an approval in someone else's workspace return the
  // same 404: this endpoint must not confirm that an id exists.
  if (!approval || !membership) {
    return NextResponse.json({ error: 'Not found.', code: 'not_found' }, { status: 404 });
  }

  // Privacy model (src/lib/approvals/access.ts): owner/admin decide any send;
  // the owner of a private inbox decides that inbox's sends; a send from
  // someone else's private inbox is the same 404 for everyone else.
  const row = approval as unknown as Record<string, unknown>;
  const access = approvalAccess(
    membership.role,
    user.id,
    embeddedInbox(row),
    holdReasonOf(row),
    approval.inbox_id ? await canAccessInbox(db, approval.inbox_id, user.id) : undefined,
  );
  if (access.hidden) {
    return NextResponse.json({ error: 'Not found.', code: 'not_found' }, { status: 404 });
  }
  if (!access.canDecide) {
    return NextResponse.json(
      {
        error: 'Only workspace owners and admins can decide sends.',
        code: 'role',
      },
      { status: 403 },
    );
  }

  let via: 'review_page' | 'email' | 'slack' = 'review_page';
  if (body?.link_token !== undefined) {
    const link = await loadApprovalLink(db, body.link_token);
    const check = checkLink(link, user.id);
    if (!check.ok || check.link.approval_id !== id) {
      const used = !check.ok && (check.reason === 'used' || check.reason === 'expired');
      return NextResponse.json(
        { error: used ? 'This link was already used or has expired.' : 'Not found.', code: used ? 'link_used' : 'not_found' },
        { status: used ? 409 : 404 },
      );
    }
    via = check.link.channel;
  }

  const outcome = await decideApproval({
    db,
    approvalId: id,
    workspaceId: approval.workspace_id,
    userId: user.id,
    decision,
    via,
    revision,
  });

  if (!outcome.ok) {
    return NextResponse.json({ error: outcome.error, code: outcome.code }, { status: outcome.status });
  }

  // Single-use: once the send is decided, none of its links decides again.
  if (via !== 'review_page') await spendApprovalLinks(db, id);

  return NextResponse.json({ success: true, decision });
}
