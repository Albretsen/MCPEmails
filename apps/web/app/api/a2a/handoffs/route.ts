import { a2aEnabled } from '@/lib/a2a/gate';
import { listInboxes, listMessages, readSource } from '@/lib/a2a/mail';
import { listJobs, createGrant, cancelGrant } from '@/lib/a2a/service';
import { checkRateLimit } from '@/lib/rate-limit';
import { createClient } from '@/lib/supabase/server';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { readBodyWithLimit } from '@/lib/support/read-body';

export const runtime = 'nodejs';
export const preferredRegion = 'arn1';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

function uuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

function label(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 64 && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);
}

export async function POST(request: Request) {
  if (!a2aEnabled()) return new Response(null, { status: 404 });
  if (request.headers.get('origin') !== 'https://staging.mcpemails.com' ||
      request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return reply({ error: 'forbidden' }, 403);
  }
  const invalid = () => reply({ error: 'invalid' }, 400);
  const body = await readBodyWithLimit(request, 8192);
  if (!body.ok) return invalid();
  let payload: unknown;
  try { payload = JSON.parse(body.text); } catch { return invalid(); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return invalid();
  const { action, inboxId, id, messageId, sourceHash, agent, reference } = payload as Record<string, unknown>;
  try {
    const db = await createClient();
    const { data: { user }, error } = await db.auth.getUser();
    if (error || !user) return reply({ error: 'unauthorized' }, 401);
    const workspaceId = await resolveActiveWorkspaceId(db, user.id);
    if (!workspaceId) return reply({ error: 'forbidden' }, 403);
    const owner = await db.from('workspaces').select('id').eq('id', workspaceId)
      .eq('owner_id', user.id).is('deleted_at', null).maybeSingle();
    if (owner.error || !owner.data) return reply({ error: 'forbidden' }, 403);
    const actor = { workspaceId, userId: user.id };
    if (await checkRateLimit('a2a:owner:' + user.id, 45, 60_000, { onError: true })) {
      return reply({ error: 'rate_limited' }, 429);
    }
    if (action === 'list') {
      const inboxes = await listInboxes(actor);
      return reply({ inboxes, jobs: await listJobs(actor, inboxes.map(box => box.id)) });
    }
    if (action === 'cancel' && uuid(id)) {
      const job = await cancelGrant(actor, id);
      return job ? reply({ job }) : reply({ error: 'conflict' }, 409);
    }
    if (!uuid(inboxId)) return invalid();
    if (action === 'messages') return reply({ messages: await listMessages(actor, inboxId) });
    if (action !== 'create' || !label(agent) || (reference != null && !label(reference)) ||
        typeof messageId !== 'string' || !messageId || Buffer.byteLength(messageId) > 2048 ||
        typeof sourceHash !== 'string' || !/^[0-9a-f]{64}$/.test(sourceHash)) return invalid();
    if (await checkRateLimit('a2a:issue:' + user.id, 20, 3600_000, { onError: true })) {
      return reply({ error: 'rate_limited' }, 429);
    }
    const source = await readSource(actor, inboxId, messageId);
    if (source.sourceHash !== sourceHash) return reply({ error: 'changed' }, 409);
    return reply(await createGrant(actor, inboxId, source, agent.trim(), reference?.trim() ?? null), 201);
  } catch {
    return reply({ error: 'unavailable' }, 503);
  }
}
