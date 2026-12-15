import { publicOrigin } from '@/lib/deploy/direct-staging';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { canOperateWorkspace, fetchWorkspaceRole } from '@/lib/workspace/roles';
import { loadProFeatureAccess } from '@/lib/plans/pro-features';
import { decryptToken, encryptToken } from '@/lib/crypto';
import { memoryParams, unpackMemory, type MemoryArgs } from '../../../../../supabase/functions/mcp-server/inbox-memory';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function fail(status: number, error = 'unavailable') {
  return NextResponse.json({ error }, { status });
}

async function handle(request: NextRequest, input: MemoryArgs) {
  const inbox = request.nextUrl.searchParams.get('inbox');
  if (!inbox || !uuid.test(inbox)) return fail(400);
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) return fail(401);
  const workspace = await resolveActiveWorkspaceId(client, user.id);
  if (!workspace) return fail(404);
  const service = createServiceRoleClient();
  const completing = input.action === 'done' || input.action === 'later';
  const params = await memoryParams(completing ? { action: 'status' } : input, encryptToken);
  if (!params) return fail(400, 'invalid');

  // The RPC checks current membership and mailbox visibility, including for
  // status. Never fetch reminder metadata before that access check succeeds.
  const db = service as unknown as {
    rpc: (name: string, args: MemoryArgs) => Promise<{ data: MemoryArgs | null; error: unknown }>;
  };
  const { data, error } = await db.rpc('personal_inbox_memory', {
    p_workspace: workspace,
    p_user: user.id,
    p_inbox: inbox,
    ...params,
  });
  if (error || !data) return fail(503);
  if (data.error) return fail(data.error === 'unavailable' ? 404 : 409, String(data.error));
  const memory = await unpackMemory(data, decryptToken);
  if (request.method === 'POST' && !completing) return NextResponse.json({ memory });
  const [role, access] = await Promise.all([
    fetchWorkspaceRole(client, workspace, user.id),
    loadProFeatureAccess(client, service, workspace),
  ]);
  const allowed = access.visible && access.allowed;
  const canEdit = allowed && canOperateWorkspace(role);
  if (completing) {
    if (!canEdit) return fail(403);
    if (typeof input.id !== 'string' || !uuid.test(input.id)) return fail(400);
    const now = new Date().toISOString();
    const later = new Date(Date.now() + 86400000).toISOString();
    const result = await service
      .from('reminders')
      .update(
        input.action === 'done'
          ? { status: 'done', completed_at: now, next_check_at: null }
          : { status: 'pending', due_at: later, next_check_at: now },
      )
      .eq('workspace_id', workspace)
      .eq('inbox_id', inbox)
      .eq('created_by', user.id)
      .eq('kind', 'follow_up')
      .eq('id', input.id)
      .is('claimed_at', null)
      .in('status', input.action === 'done' ? ['pending', 'due'] : ['due'])
      .select('id')
      .maybeSingle();
    if (result.error || !result.data) return fail(409, 'changed');
    return NextResponse.json({ ok: true });
  }
  const [rules, brief, reminders] = await Promise.all([
    service
      .from('triage_rules')
      .select('id,name,enabled,interval_minutes,paused_reason,disabled_reason')
      .eq('workspace_id', workspace)
      .eq('inbox_id', inbox)
      .eq('created_by', user.id)
      .is('deleted_at', null)
      .order('name'),
    allowed && role === 'owner'
      ? service
          .from('morning_briefs')
          .select('hour,timezone,paused_at')
          .eq('workspace_id', workspace)
          .eq('inbox_id', inbox)
          .eq('enabled', true)
          .maybeSingle()
      : null,
    allowed
      ? service
          .from('reminders')
          .select('id,status,summary,due_at,replied_at,created_at')
          .eq('workspace_id', workspace)
          .eq('inbox_id', inbox)
          .eq('created_by', user.id)
          .eq('kind', 'follow_up')
          .in('status', ['pending', 'due', 'failed', 'replied'])
          .order('due_at', { ascending: false })
          .limit(1000)
      : null,
  ]);
  if (rules.error || brief?.error || reminders?.error) return fail(503);
  const waiting = (reminders?.data ?? [])
    .map(({ summary, ...row }) => {
      let subject = '';
      try {
        const sealed = summary as { data: string };
        const value = JSON.parse(decryptToken(sealed.data));
        if (typeof value.subject === 'string') subject = value.subject;
      } catch {
        /* Keep damaged records actionable by date and id. */
      }
      return { ...row, subject };
    })
    .sort((a, b) => a.due_at.localeCompare(b.due_at));
  return NextResponse.json(
    { memory, allowed, canEdit, waiting, rules: rules.data, brief: brief?.data ?? null },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}

export async function GET(request: NextRequest) {
  try {
    return await handle(request, { action: 'status' });
  } catch {
    return fail(503);
  }
}

export async function POST(request: NextRequest) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return fail(415);
  const origin = request.headers.get('origin');
  if (origin && origin !== publicOrigin(request.nextUrl.origin)) return fail(403);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(400);
  try {
    return await handle(request, body);
  } catch {
    return fail(503);
  }
}
