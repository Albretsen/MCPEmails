import { limitedStagingFeatures } from '@/lib/env/app-env';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { cloudOAuthClient } from '@/lib/cloud-storage/config';
import { listCloudConnections } from '@/lib/cloud-storage/oauth';

/**
 * GET /api/cloud-storage
 *
 * The signed-in person's Google Drive and OneDrive connections in the active
 * workspace (MCPE-33), without tokens, plus which providers can be connected
 * on this deployment.
 */

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function GET(): Promise<NextResponse> {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: 'Unauthorized.' }, 401);
  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId) return json({ error: 'No workspace.' }, 404);
  try {
    const connections = await listCloudConnections(workspaceId, user.id);
    return json({
      connections,
      available: {
        google_drive: !limitedStagingFeatures() && cloudOAuthClient('google_drive') !== null,
        onedrive: !limitedStagingFeatures() && cloudOAuthClient('onedrive') !== null,
      },
    });
  } catch {
    return json({ error: 'Could not load.' }, 500);
  }
}
