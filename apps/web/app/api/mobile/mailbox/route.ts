import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { managedMobileReady, mobileOrigin } from '@/lib/mobile/deployment';
import { verifiedMailbox } from '@/lib/mobile/inbox-receipt';
import { canManageMailbox } from '@/lib/workspace/roles';
import { normalizeSenderName } from '@/lib/inboxes/sender-name';
import { VerifiedInboxRequest } from '@/lib/inboxes/session';
import { CARD_LISTING_STALE } from '@/lib/mcp/card-listing';
import { createBearerClient } from '@/lib/supabase/bearer';
import { checkRateLimit } from '@/lib/rate-limit';
import { POST as check } from '../../inboxes/[id]/check/route';
import { readBody } from '../settings/handler';

export const maxDuration = 90;
const headers = { 'Cache-Control': 'private, no-store', 'x-mcpemails-mobile': 'settings-v1', Vary: 'Authorization' };

export async function POST(request: Request) {
  try {
    if (!managedMobileReady()) throw new MobileError(404);
    const ctx = await mobileContext(request);
    const { userId, workspaceId, db } = ctx;
    if (ctx.fixture) throw new MobileError(403);
    const body = await readBody(request, 2048) as Record<string, unknown>;
    if (!body || body.workspaceId !== workspaceId || request.signal.aborted) throw new MobileError(409);
    const reply = (result: object) => Response.json({ user: { id: userId }, workspaceId, ...result }, { headers });
    if (body.action === 'verify' && typeof body.attempt === 'string') {
      const mailboxId = await verifiedMailbox(ctx, body.attempt);
      return reply({ mailboxId, attempt: mailboxId ? body.attempt : undefined });
    }

    const id = body.mailboxId;
    if (typeof id !== 'string' || !ctx.inboxIds.includes(id)) throw new MobileError(403);
    const [mailbox, workspace] = await Promise.all([
      db.from('inboxes').select('id,visibility,owner_user_id,display_name,draft_editor_hidden,updated_at')
        .eq('id', id).eq('workspace_id', workspaceId).is('deleted_at', null).is('parked_at', null).maybeSingle(),
      db.from('workspaces').select('draft_editor_enabled,draft_editor_hidden').eq('id', workspaceId).is('deleted_at', null).single(),
    ]);
    const box = mailbox.data;
    if (mailbox.error || workspace.error) throw new MobileError(503);
    if (!box || !canManageMailbox(ctx.role, box, userId)) throw new MobileError(403);
    const card = workspace.data.draft_editor_enabled && !workspace.data.draft_editor_hidden;
    if (body.action === 'check') {
      if (await checkRateLimit('mobile-health:' + userId, 10, 60000)) throw new MobileError(429);
      const verified = new VerifiedInboxRequest(mobileOrigin() + '/api/inboxes/' + id + '/check', {
        workspaceId, user: { id: userId }, supabase: createBearerClient(request.headers.get('authorization')!.slice(7)),
      }, {});
      const result = await check(verified, { params: Promise.resolve({ id }) });
      if (!result.ok) throw new MobileError(result.status);
      const status = await result.json();
      return reply({ mailboxId: id, health: status.ok === true ? 'healthy' : status.transient ? 'retry' : 'rejected' });
    }
    if (body.action === 'details') return reply({ mailboxId: id, name: box.display_name ?? '',
      showDraft: card ? !box.draft_editor_hidden : undefined });
    const update: { display_name?: string | null; draft_editor_hidden?: boolean } = {};
    if (body.action === 'sender') {
      const name = normalizeSenderName(body.name);
      if (!name.ok) throw new MobileError(400);
      if ((box.display_name ?? '') !== body.previous) throw new MobileError(409);
      update.display_name = name.value;
    } else if (body.action === 'draft' && card && typeof body.showDraft === 'boolean') {
      if (!box.draft_editor_hidden !== body.previous) throw new MobileError(409);
      update.draft_editor_hidden = !body.showDraft;
    } else throw new MobileError(400);
    if (request.signal.aborted) throw new MobileError(408);
    const saved = await db.from('inboxes').update({ ...update, updated_at: new Date().toISOString() })
      .eq('workspace_id', workspaceId).eq('id', id).eq('updated_at', box.updated_at)
      .is('deleted_at', null).is('parked_at', null).select('display_name,draft_editor_hidden').maybeSingle();
    if (saved.error || !saved.data) throw new MobileError(409);
    if (body.action === 'draft') await db.from('api_keys').update({ card_build_notified: CARD_LISTING_STALE })
      .eq('workspace_id', workspaceId).is('deleted_at', null);
    return reply({ mailboxId: id, name: saved.data.display_name ?? '',
      showDraft: card ? !saved.data.draft_editor_hidden : undefined });
  } catch (error) {
    return Response.json({}, { status: error instanceof MobileError ? error.status : 503, headers });
  }
}
