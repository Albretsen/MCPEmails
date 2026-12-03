import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { handleInboxSettingsEventRequest } from '@/lib/analytics/inbox-settings-events';

/**
 * POST /api/analytics/inbox-settings-event
 * body: {"event": "panel_opened" | "tab_viewed" | "setting_saved" | "load_failed", "setting"?, "outcome"?}
 *
 * The inbox settings panel's release-health beacons
 * (lib/analytics/inbox-settings-events.ts). Authenticated only; the workspace
 * is the session's active workspace, never a value from the body.
 */
export async function POST(request: Request): Promise<NextResponse> {
  try {
    const body = await request.json().catch(() => null);
    const supabase = await createClient();
    const status = await handleInboxSettingsEventRequest(body, {
      userId: async () => (await supabase.auth.getUser()).data.user?.id ?? null,
      workspaceId: (userId) => resolveActiveWorkspaceId(supabase, userId),
      db: createServiceRoleClient,
    });
    return status === 204
      ? new NextResponse(null, { status })
      : NextResponse.json({ error: 'Not recorded.' }, { status });
  } catch (err) {
    console.error('[inbox-settings-event] record failed', { error: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: 'Not recorded.' }, { status: 500 });
  }
}
