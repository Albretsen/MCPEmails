import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { chipClientFromHandshakeName } from '@/lib/onboarding/clients.mjs';
import { createBearerClient } from '@/lib/supabase/bearer';

const headers = {
  'X-MCPEmails-Mobile': 'settings-v1',
  'Cache-Control': 'private, no-store',
  'Vary': 'Authorization',
  'X-Content-Type-Options': 'nosniff',
};

function clientId(name: string | undefined) {
  return name && /\bcodex\b/i.test(name) ? 'codex' : chipClientFromHandshakeName(name) ?? 'other';
}

// Report successful calls and initialization separately. A consent, issued
// credential or local setup click alone cannot show that an assistant connected.
export async function GET(request: Request) {
  try {
    const { userId, workspaceId, fixture, db: service } = await mobileContext(request);
    if (fixture) throw new MobileError(404);
    if (new URL(request.url).search) throw new MobileError(400);
    const db = createBearerClient(request.headers.get('authorization')!.slice('Bearer '.length));
    const result = { user: { id: userId }, workspaceId };
    const now = new Date().toISOString();
    const [workspace, keys] = await Promise.all([
      db.from('workspaces').select('onboarding_reset_at').eq('id', workspaceId).is('deleted_at', null).single(),
      db.from('api_keys').select('id,expires_at').eq('workspace_id', workspaceId).eq('created_by', userId)
        .is('kind', null).is('deleted_at', null),
    ]);
    if (workspace.error || !workspace.data || keys.error) throw new MobileError(503);
    const active: string[] = [];
    const expired: string[] = [];
    for (const key of keys.data) {
      (key.expires_at && Date.parse(key.expires_at) <= Date.parse(now) ? expired : active).push(key.id);
    }
    // OAuth rotates the same api_keys row. An idle access token expires
    // after an hour, but its connection may still be refreshable. RLS hides
    // refresh grants. Check only the IDs the user already owns and can read.
    if (expired.length) {
      const grants = await service.from('oauth_refresh_tokens').select('api_key_id')
        .eq('user_id', userId).eq('workspace_id', workspaceId).in('api_key_id', expired)
        .is('revoked_at', null).gt('expires_at', now);
      if (grants.error) throw new MobileError(503);
      for (const grant of grants.data) if (grant.api_key_id && expired.includes(grant.api_key_id)) active.push(grant.api_key_id);
    }
    if (!active.length) return Response.json(result, { headers });
    let calls = db.from('activity_log').select('api_key_id,created_at').eq('workspace_id', workspaceId)
      .eq('user_id', userId).eq('status', 'success').not('tool_name', 'like', 'triage_%')
      .in('api_key_id', active).lte('created_at', now);
    let handshakes = db.from('mcp_client_capabilities').select('api_key_id,client_name,first_seen,last_seen')
      .eq('workspace_id', workspaceId).in('api_key_id', active).lte('last_seen', now);
    const reset = workspace.data.onboarding_reset_at;
    if (reset) {
      calls = calls.gte('created_at', reset);
      handshakes = handshakes.gte('last_seen', reset);
    }
    const [call, clients] = await Promise.all([
      calls.order('created_at', { ascending: false }).limit(1).maybeSingle(),
      handshakes.order('last_seen', { ascending: false }).limit(64),
    ]);
    if (call.error || clients.error) throw new MobileError(503);
    const initialized = [...new Set(clients.data.map(row => clientId(row.client_name)))];
    const status = initialized.length ? { ...result, initialized } : result;
    const event = call.data;
    if (!event?.api_key_id) return Response.json(status, { headers });
    // Preserve the v23 meaning of assistant. Never attribute a tool call to
    // a client that first initialized later or to another assistant's key.
    const source = clients.data.find(row => row.api_key_id === event.api_key_id &&
      Date.parse(row.first_seen) <= Date.parse(event.created_at));
    const assistant = { client: clientId(source?.client_name), connectedAt: new Date(event.created_at).toISOString() };
    return Response.json({ ...status, assistant }, { headers });
  } catch (error) {
    return Response.json({}, { status: error instanceof MobileError ? error.status : 503, headers });
  }
}
