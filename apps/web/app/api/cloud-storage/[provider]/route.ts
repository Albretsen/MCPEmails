import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { cloudProviderFromSlug } from '@/lib/cloud-storage/config';
import { disconnectCloudStorage } from '@/lib/cloud-storage/oauth';

/**
 * DELETE /api/cloud-storage/google_drive | onedrive
 *
 * Disconnects the signed-in person's own drive in the active workspace
 * (MCPE-33). Only their own row can be touched: the lookup is keyed on their
 * user id. DELETE needs a CORS preflight, so another site cannot send it.
 */

type Params = { params: Promise<{ provider: string }> };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function DELETE(_request: NextRequest, { params }: Params): Promise<NextResponse> {
  const provider = cloudProviderFromSlug((await params).provider);
  if (!provider) return json({ error: 'Not found.' }, 404);
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: 'Unauthorized.' }, 401);
  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId) return json({ error: 'No workspace.' }, 404);
  try {
    const removed = await disconnectCloudStorage(workspaceId, user.id, provider);
    if (!removed) return json({ error: 'Not connected.' }, 404);
    return json({ ok: true });
  } catch {
    return json({ error: 'Could not disconnect.' }, 500);
  }
}
