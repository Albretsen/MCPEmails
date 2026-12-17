import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { chipClientFromHandshakeName } from '@/lib/onboarding/clients.mjs';
import { createBearerClient } from '@/lib/supabase/bearer';

const headers = {
  'X-MCPEmails-Mobile': 'settings-v1',
  'Cache-Control': 'private, no-store',
  'Vary': 'Authorization',
  'X-Content-Type-Options': 'nosniff',
};

// Unlike the workspace's historical first-call milestone, mobile setup needs
// the latest successful tool call made by this person. The test prompt asks
// for the inbox list, so inbox_list counts. Opening a link or creating a key
// is never enough. Scope every lookup to the admitted workspace under RLS.
export async function GET(request: Request) {
  try {
    const { userId, workspaceId, fixture } = await mobileContext(request);
    if (fixture) throw new MobileError(404);
    if (new URL(request.url).search) throw new MobileError(400);
    const db = createBearerClient(request.headers.get('authorization')!.slice('Bearer '.length));
    const result = { user: { id: userId }, workspaceId };
    const now = new Date().toISOString();
    const [workspace, keys] = await Promise.all([
      db.from('workspaces').select('onboarding_reset_at').eq('id', workspaceId).is('deleted_at', null).single(),
      db.from('api_keys').select('id').eq('workspace_id', workspaceId).eq('created_by', userId)
        .is('kind', null).is('deleted_at', null).or('expires_at.is.null,expires_at.gt.' + now),
    ]);
    if (workspace.error || !workspace.data || keys.error) throw new MobileError(503);
    if (!keys.data.length) return Response.json(result, { headers });
    let query = db.from('activity_log').select('api_key_id,created_at').eq('workspace_id', workspaceId)
      .eq('user_id', userId).eq('status', 'success').not('tool_name', 'like', 'triage_%')
      .in('api_key_id', keys.data.map(row => row.id)).lte('created_at', now);
    if (workspace.data.onboarding_reset_at) query = query.gte('created_at', workspace.data.onboarding_reset_at);
    const call = await query.order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (call.error) throw new MobileError(503);
    if (!call.data?.api_key_id) return Response.json(result, { headers });
    const handshake = await db.from('mcp_client_capabilities').select('client_name')
      .eq('workspace_id', workspaceId).eq('api_key_id', call.data.api_key_id)
      .lte('first_seen', call.data.created_at).order('last_seen', { ascending: false }).limit(1).maybeSingle();
    if (handshake.error) throw new MobileError(503);
    const name = handshake.data?.client_name;
    const client = name && /\bcodex\b/i.test(name) ? 'codex' : chipClientFromHandshakeName(name) ?? 'other';
    return Response.json({ ...result, assistant: { client, connectedAt: new Date(call.data.created_at).toISOString() } }, { headers });
  } catch (error) {
    return Response.json({}, { status: error instanceof MobileError ? error.status : 503, headers });
  }
}
