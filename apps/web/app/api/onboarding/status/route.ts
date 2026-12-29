import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { loadOnboardingStatus } from '@/lib/onboarding/status';

/**
 * GET /api/onboarding/status
 *
 * The /onboarding flow's one status read: inboxes, credential, MCP handshake,
 * first real call, last failed call. Shape and rules:
 * src/lib/onboarding/status.ts (OnboardingStatus). Polled by the wait step
 * (components/onboarding/useOnboardingStatus.js). RLS-scoped to the caller's
 * active workspace; never cached.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 });
  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 });
  try {
    // The display list is intentionally the ten oldest inboxes. On a return
    // from phone setup, check the newest usable inbox owned by this viewer
    // independently. Never use another member's addition as proof.
    const returning = request.headers.get('x-mcpemails-inbox-return') === '1';
    const [status, latest] = await Promise.all([
      loadOnboardingStatus(supabase, workspaceId),
      returning ? supabase.from('inboxes')
        .select('id, created_at')
        .eq('workspace_id', workspaceId)
        .eq('owner_user_id', user.id)
        .eq('status', 'active')
        .is('deleted_at', null)
        .is('parked_at', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle() : null,
    ]);
    if (latest?.error) throw latest.error;
    const newest = latest?.data;
    return NextResponse.json({
      ...status,
      viewerId: user.id,
      ...(newest ? { newestActiveInbox: { id: newest.id, createdAt: newest.created_at } } : {}),
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[onboarding] status failed', error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: 'Could not load onboarding status.' }, { status: 500 });
  }
}
