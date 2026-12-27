import { MobileError, mobileContext } from '@/lib/mobile/auth';
import { identifyStepUpLimitedClient } from '@/lib/oauth/consent-presets';
import { connectionAttempt, connectionId } from '@/lib/mobile/assistant-attempt';
import { chipClientFromHandshakeName, chipClientFromUrl } from '@/lib/onboarding/clients.mjs';
import { createBearerClient } from '@/lib/supabase/bearer';

const headers = {
  'X-MCPEmails-Mobile': 'settings-v1',
  'Cache-Control': 'private, no-store',
  'Vary': 'Authorization',
  'X-Content-Type-Options': 'nosniff',
};

// Builds 11 and 14 reject the entire snapshot on an unfamiliar client ID.
// Their "gemini" means Gemini CLI. Keep new apps connected as "other" without
// attributing their activity to a named native guide.
const namedClients = new Set([
  'claude', 'chatgpt', 'cursor', 'vscode', 'claude_code', 'codex', 'muse',
  'windsurf', 'zed', 'raycast', 'warp', 'cline', 'jetbrains', 'curl',
]);
function mobileId(client: string | null | undefined) {
  if (client === 'gemini_cli') return 'gemini';
  return client && namedClients.has(client) ? client : 'other';
}

function clientId(name: string | undefined) {
  if (name && /\bcodex\b/i.test(name)) return 'codex';
  const client = chipClientFromHandshakeName(name);
  // The previous web matcher returned "gemini" for both the app and the CLI.
  if (client === 'gemini' && name && /gemini[-_ ]cli/i.test(name)) return 'gemini';
  return mobileId(client);
}

// Historical completion persists across disconnects. Live status separately
// requires an active credential and never treats bare key creation as OAuth.
export async function GET(request: Request) {
  try {
    const { userId, workspaceId, sessionId, fixture, db: service } = await mobileContext(request);
    if (fixture) throw new MobileError(404);
    if (new URL(request.url).search) throw new MobileError(400);
    const db = createBearerClient(request.headers.get('authorization')!.slice('Bearer '.length));
    const result = { user: { id: userId }, workspaceId };
    const now = new Date().toISOString();
    const [workspace, keys] = await Promise.all([
      db.from('workspaces').select('onboarding_reset_at').eq('id', workspaceId).is('deleted_at', null).single(),
      // RLS hides soft-deleted credentials and all refresh grants. Read only
      // this actor's key metadata and the oldest linked grant, never secrets.
      service.from('api_keys').select('id,created_at,expires_at,deleted_at,inbox_ids,oauth_refresh_tokens(created_at,client_id),activity_log(created_at)')
        .eq('workspace_id', workspaceId).eq('created_by', userId).is('kind', null)
        .eq('activity_log.workspace_id', workspaceId).eq('activity_log.user_id', userId)
        .eq('activity_log.status', 'success').not('activity_log.tool_name', 'like', 'triage_%')
        .lte('activity_log.created_at', now)
        .order('created_at', { ascending: false, referencedTable: 'activity_log' })
        .limit(1, { referencedTable: 'activity_log' })
        .eq('oauth_refresh_tokens.workspace_id', workspaceId).eq('oauth_refresh_tokens.user_id', userId)
        .order('created_at', { ascending: true, referencedTable: 'oauth_refresh_tokens' })
        .limit(1, { referencedTable: 'oauth_refresh_tokens' }).order('created_at', { ascending: false }),
    ]);
    if (workspace.error || !workspace.data || keys.error) throw new MobileError(503);
    const reset = workspace.data.onboarding_reset_at;
    const floor = reset ? Date.parse(reset) : 0;
    const milestone = { completed: false, resetAt: reset ? new Date(floor).toISOString() : null };
    const resultBase = { ...result, milestone };
    if (!keys.data.length) return Response.json(resultBase, { headers });
    const active: string[] = [];
    const expired: string[] = [];
    for (const key of keys.data) {
      if (key.deleted_at) continue;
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
    // A refresh rotates the original key in place. Only the initial
    // creation can count, never a refreshed token, approval or bare API key.
    const redeemed = keys.data.filter(key => {
      const first = key.oauth_refresh_tokens?.[0];
      const created = Date.parse(key.created_at);
      return first && created >= floor && Date.parse(first.created_at) >= created && Date.parse(first.created_at) <= Date.parse(now);
    });
    milestone.completed = redeemed.length > 0;
    const latest = redeemed.find(key => active.includes(key.id));
    const attempt = latest && Date.now() - Date.parse(latest.created_at) <= 300000
      ? await connectionAttempt(userId, workspaceId, latest.id, sessionId) : undefined;
    function vendor(id: string) {
      // The Claude Code metadata document shares claude.ai with the web app.
      if (id === "https://claude.ai/oauth/claude-code-client-metadata") return "claude_code";
      const client = identifyStepUpLimitedClient({ clientId: id, redirectUri: null }) ?? chipClientFromUrl(id);
      return client ? mobileId(client) : null;
    }
    // A client this person authorized, none of whose access is usable now.
    // Clients we cannot name, and manual keys, prove nothing.
    const using = new Set(keys.data.filter(key => active.includes(key.id) && key.oauth_refresh_tokens?.[0])
      .map(key => vendor(key.oauth_refresh_tokens[0].client_id)));
    const lost = new Set<string>();
    for (const key of redeemed) {
      const client = vendor(key.oauth_refresh_tokens[0].client_id);
      if (client && client !== 'other' && !using.has(client)) lost.add(client);
    }
    const ended = (live: (string | undefined)[] = []) => {
      const disconnected = [...lost].filter(client => !live.includes(client));
      return disconnected.length ? { disconnected } : {};
    };
    const connection = latest ? {
      id: connectionId(userId, workspaceId, latest.id),
      connectedAt: new Date(latest.created_at).toISOString(),
      client: attempt?.client ?? vendor(latest.oauth_refresh_tokens[0].client_id) ?? 'other',
      attempt: attempt?.attempt,
    } : undefined;
    // Include revoked history only when needed to establish a milestone.
    const owned = milestone.completed ? active : keys.data.map(key => key.id);
    if (!owned.length) return Response.json({ ...resultBase, ...ended() }, { headers });
    let calls = db.from('activity_log').select('api_key_id,created_at').eq('workspace_id', workspaceId)
      .eq('user_id', userId).eq('status', 'success').not('tool_name', 'like', 'triage_%')
      .in('api_key_id', owned).lte('created_at', now);
    let handshakes = db.from('mcp_client_capabilities').select('api_key_id,client_name,first_seen,last_seen')
      .eq('workspace_id', workspaceId).in('api_key_id', owned).lte('last_seen', now);
    if (reset) {
      calls = calls.gte('created_at', reset);
      handshakes = handshakes.gte('last_seen', reset);
    }
    const [call, clients] = await Promise.all([
      calls.order('created_at', { ascending: false }).limit(1).maybeSingle(),
      handshakes.order('last_seen', { ascending: false }).limit(64),
    ]);
    if (call.error || clients.error) throw new MobileError(503);
    milestone.completed ||= !!call.data || clients.data.length > 0;
    const initialized = [...new Set(clients.data.filter(row => active.includes(row.api_key_id)).map(row => clientId(row.client_name)))];
    // Newest active credential per client. Keep earlier activity on an older
    // grant from verifying its replacement. Return counts, never mailbox IDs.
    const profiles = new Map<string, { client: string; authorizedAt?: string; verifiedAt?: string; inboxCount: number | null }>();
    for (const key of keys.data) {
      if (!active.includes(key.id)) continue;
      const grant = redeemed.includes(key);
      const sources = clients.data.filter(row => row.api_key_id === key.id);
      const names = new Set(sources.map(row => clientId(row.client_name)));
      const known = grant ? (key === latest ? attempt?.client : undefined) ?? vendor(key.oauth_refresh_tokens[0].client_id) : null;
      const client = known ?? (names.size === 1 ? clientId(sources[0].client_name) : 'other');
      if (client === 'other' || profiles.has(client)) continue;
      const last = key.activity_log?.[0]?.created_at;
      const event = last ? Date.parse(last) : NaN;
      const verified = event >= floor && event >= Date.parse(key.created_at) && event <= Date.parse(now) &&
        (known || (names.size === 1 && sources.some(row => Date.parse(row.first_seen) <= event)));
      if (grant || verified) profiles.set(client, {
        client, inboxCount: key.inbox_ids?.length ?? null,
        authorizedAt: grant ? new Date(key.created_at).toISOString() : undefined,
        verifiedAt: verified ? new Date(event).toISOString() : undefined,
      });
    }
    const status = { ...resultBase, ...ended([connection?.client, ...initialized, ...profiles.keys()]), connection, profiles: profiles.size ? [...profiles.values()] : undefined, initialized: initialized.length ? initialized : undefined };
    const event = call.data;
    if (!event?.api_key_id || !active.includes(event.api_key_id)) return Response.json(status, { headers });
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
