/**
 * What the newsletter and approval pages load, and the one handler behind their
 * four buttons (POST /api/newsletters/<id>/approve, reject, cancel, test).
 *
 * WHO MAY DO WHAT. Signed in and a member of the newsletter's OWN workspace
 * (not whichever one the browser had selected), or the same 404 as a wrong id.
 * Owner or admin for every POST. Same origin, JSON and a single-use CSRF token,
 * like the send review's decide route. Every answer carries the next token and
 * the newsletter as it stands now.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { issueCsrfToken, validateCsrfToken } from '@/lib/oauth/csrf';
import { isJsonRequest, isSameOrigin } from '@/lib/http/same-origin';
import { newsletterContextFor, type NewsletterContext } from '@/lib/newsletters/context';
import {
  approveNewsletter, approveRemoval, cancelNewsletter, openRequest, readNewsletter, rejectRequest, testNewsletter,
} from '../../../../../supabase/functions/mcp-server/newsletters/core.ts';
import { previewHtml } from '../../../../../supabase/functions/mcp-server/newsletters/layout.ts';
import { LIMITS } from '../../../../../supabase/functions/mcp-server/newsletters/contract.ts';
import type { NewsletterView, Refusal, RemovalView } from '../../../../../supabase/functions/mcp-server/newsletters/views.ts';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type PageData =
  | { kind: 'send'; view: NewsletterView; preview: string | null }
  | { kind: 'unsubscribe'; view: RemovalView; timeZone: string };

export type NewsletterAction = 'approve' | 'reject' | 'cancel' | 'test';

/** A newsletter made in the platform has no row here; see externalId in state.ts. */
export const EXTERNAL_RE = /^ext-[0-9a-f]{8}-[A-Za-z0-9_-]{1,200}$/;

/** The frame's document. Scripts, forms and links are already taken out by previewHtml. */
export function previewOf(view: NewsletterView): string | null {
  return view.content ? previewHtml(view.content.html, view.platform.key) : null;
}

/** The zone of the account a removal request belongs to, for its times. */
async function zoneOfRequest(ctx: NewsletterContext, requestId: string): Promise<string> {
  const { data: request } = await ctx.deps.db.from('newsletter_requests').select('connection_id').eq('id', requestId).maybeSingle();
  if (!request?.connection_id) return 'UTC';
  const { data } = await ctx.deps.db.from('newsletter_connections').select('time_zone').eq('id', request.connection_id).maybeSingle();
  return data?.time_zone || 'UTC';
}

/** A refusal: the request is theirs, but its platform cannot be asked right now. */
export async function loadRequest(ctx: NewsletterContext, requestId: string): Promise<PageData | Refusal | null> {
  const open = await openRequest(ctx.deps, ctx.policy, ctx.person.workspaceId, null, requestId);
  if (!open) return null;
  if (!('kind' in open)) return open;
  if (open.kind === 'unsubscribe') return { ...open, timeZone: await zoneOfRequest(ctx, requestId) };
  return { kind: 'send', view: open.view, preview: previewOf(open.view) };
}

export async function loadNewsletter(ctx: NewsletterContext, id: string): Promise<PageData | Refusal> {
  const answer = await readNewsletter(ctx.deps, ctx.policy, ctx.person.workspaceId, null, id);
  return answer.ok ? { kind: 'send', view: answer.view, preview: previewOf(answer.view) } : answer;
}

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const notFound = () => ({ ok: false as const, code: 'not_found' });

/** A waiting tab needs only the request row. Never refresh the platform or issue a new token here. */
export async function newsletterRequestStatus(requestId: string): Promise<NextResponse> {
  if (!UUID_RE.test(requestId)) return json(notFound(), 404);
  const ctx = await newsletterContextFor('newsletter_requests', requestId);
  if (!ctx) return json(notFound(), 404);
  const { data, error } = await ctx.deps.db.from('newsletter_requests')
    .select('status')
    .eq('id', requestId)
    .eq('workspace_id', ctx.person.workspaceId)
    .eq('kind', 'send')
    .maybeSingle();
  if (error || !data) return json(notFound(), 404);
  // A scheduling attempt can still be refused and return the same request to waiting.
  return json({ closed: data.status !== 'waiting' && data.status !== 'scheduling' });
}

interface Result {
  ok: boolean;
  code?: string;
  view?: NewsletterView | RemovalView;
  [key: string]: unknown;
}

export async function newsletterAction(request: NextRequest, id: string, action: NewsletterAction): Promise<NextResponse> {
  if (!isSameOrigin(request) || !isJsonRequest(request)) return json({ ok: false, code: 'generic' }, 403);

  const auth = await createClient();
  const {
    data: { user },
  } = await auth.auth.getUser();
  if (!user) return json({ ok: false, code: 'csrf' }, 401);

  if (!UUID_RE.test(id)) return json(notFound(), 404);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.csrf_token !== 'string' || !(await validateCsrfToken(body.csrf_token, user.id))) {
    return json({ ok: false, code: 'csrf' }, 403);
  }
  // The token is spent now; every answer from here hands over the next one.
  const reply = async (result: Result, status = result.ok ? 200 : 409) =>
    json({ ...result, csrf_token: await issueCsrfToken(user.id) }, status);

  const requestId = typeof body.request_id === 'string' && UUID_RE.test(body.request_id) ? body.request_id : null;
  if ((body.request_id !== undefined && !requestId) || (action === 'reject' && !requestId)) return reply(notFound(), 404);

  const ctx = requestId
    ? await newsletterContextFor('newsletter_requests', requestId)
    : await newsletterContextFor('newsletters', id);
  if (!ctx) return reply(notFound(), 404);

  // The request must be the one of the address posted to: a removal is posted
  // to its own id, a send to its newsletter's.
  let removal = false;
  if (requestId) {
    const { data: row } = await ctx.deps.db
      .from('newsletter_requests')
      .select('kind, newsletter_id')
      .eq('id', requestId)
      .eq('workspace_id', ctx.person.workspaceId)
      .maybeSingle();
    removal = row?.kind === 'unsubscribe';
    if (!row || (removal ? requestId !== id : row.newsletter_id !== id)) return reply(notFound(), 404);
  }
  if (!ctx.canManage) return reply({ ok: false, code: 'not_allowed' }, 403);
  if (removal && (action === 'cancel' || action === 'test')) return reply(notFound(), 404);
  // Leaving a list is somebody's right: a request for it can be approved on any plan.
  if (ctx.planAllows === false && !removal && (action === 'approve' || action === 'test')) {
    return reply({ ok: false, code: 'plan_required' });
  }

  /** The newsletter as it stands after the action. Never turns an answer into a failure. */
  const now = async (): Promise<PageData | null> => {
    try {
      const read = requestId ? await loadRequest(ctx, requestId) : await loadNewsletter(ctx, id);
      return read && 'kind' in read ? read : null;
    } catch {
      return null;
    }
  };
  const actor = { workspaceId: ctx.person.workspaceId, userId: user.id, app: null };

  try {
    let result: Result;
    if (action === 'approve' && removal) {
      result = { ...(await approveRemoval(ctx.deps, ctx.policy, ctx.person, requestId!)) };
    } else if (action === 'approve') {
      const { hash, people, sendAt, listConfirmed } = body;
      if (typeof hash !== 'string' || typeof sendAt !== 'string' || typeof listConfirmed !== 'boolean'
        || !(people === null || Number.isInteger(people))) {
        return reply({ ok: false, code: 'generic' }, 400);
      }
      result = {
        ...(await approveNewsletter(ctx.deps, ctx.policy, ctx.person,
          requestId ? { requestId } : { newsletterId: id }, { hash, people, sendAt, listConfirmed })),
      };
    } else if (action === 'reject') {
      const note = typeof body.note === 'string' ? body.note.trim() : '';
      if (note.length > LIMITS.note) return reply({ ok: false, code: 'too_long' }, 400);
      result = { ...(await rejectRequest(ctx.deps, ctx.person, requestId!, note)) };
    } else if (action === 'cancel') {
      result = { ...(await cancelNewsletter(ctx.deps, ctx.policy, actor, null, id)) };
    } else {
      // A test only ever goes to the signed-in person's own address.
      result = { ...(await testNewsletter(ctx.deps, ctx.policy, actor, null, id, ctx.user.email)) };
    }

    // What the platform confirmed is shown as it is; otherwise look again.
    const data: PageData | null = result.ok && result.view && !removal
      ? { kind: 'send', view: result.view as NewsletterView, preview: previewOf(result.view as NewsletterView) }
      : await now();
    return reply({
      ...result,
      ...(data ? { view: data.view, preview: data.kind === 'send' ? data.preview : null } : {}),
    });
  } catch (error) {
    console.error('[newsletters] action failed:', action, error instanceof Error ? error.name : 'unknown');
    // An approve or a cancel may have reached the platform before it broke.
    const code = action === 'approve' || action === 'cancel' ? 'unknown_outcome' : 'generic';
    return reply({ ok: false, code }, 500);
  }
}
