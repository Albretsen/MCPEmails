import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';
import { CORS, clientIp, logEvent } from '@/lib/inbox-host/grants';
import { describeClientIdentity } from '@/lib/oauth/client-identity';
import { oauthError } from '@/lib/oauth/errors';
import { isValidRedirectUri } from '@/lib/oauth/redirect-uri';
import { checkRateLimit } from '@/lib/rate-limit';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { INBOX_SCOPES } from '../../../../../supabase/functions/mcp-server/inbox-surface.ts';

/**
 * POST /oauth/register (RFC 7591). The same rules as the main server's
 * /api/oauth/register, with this host's scopes as the most a client may ask
 * for. Every client is public; a request for a secret is answered with "none".
 */
export async function register(request: NextRequest): Promise<Response> {
  if (await checkRateLimit(`inbox:register:${clientIp(request) ?? 'unknown'}`, 10, 3_600_000)) {
    return oauthError('rate_limit_exceeded', 'Too many registration requests from this IP. Try again in 1 hour.', 429, { 'Retry-After': '3600' });
  }

  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return oauthError('invalid_client_metadata', 'Request body must be a JSON object.');
  }
  const { client_name, client_uri, redirect_uris } = body as Record<string, unknown>;

  const redirectUris = Array.isArray(redirect_uris)
    ? redirect_uris.filter((uri): uri is string => typeof uri === 'string')
    : [];
  if (!redirectUris.length) {
    return oauthError('invalid_client_metadata', 'redirect_uris is required and must be a non-empty array of strings.');
  }
  for (const uri of redirectUris) {
    if (!await isValidRedirectUri(uri)) {
      return oauthError('invalid_redirect_uri', 'Redirect URI is not allowed. Use https, a loopback http URI or a native-app scheme.');
    }
  }

  const clientId = `dyn_${crypto.randomBytes(12).toString('hex')}`;
  // Both are what the client says about itself. The consent page treats them so.
  const clientName = (typeof client_name === 'string' && client_name.trim().slice(0, 80)) || 'Dynamic Client';
  const clientUri = typeof client_uri === 'string' ? client_uri.trim().slice(0, 255) : '';

  const { error } = await createServiceRoleClient().from('oauth_clients').insert({
    client_id: clientId,
    client_name: clientName,
    client_byline: clientUri,
    redirect_uris: redirectUris,
    scopes_allowed: [...INBOX_SCOPES],
    is_first_party: false,
  });
  if (error) {
    console.error('inbox_register_insert_error', error.message);
    return oauthError('server_error', 'Failed to register client. Try again.', 500);
  }

  const imitates = redirectUris
    .map((redirectUri) => describeClientIdentity({ clientId, clientName, isCimd: false, redirectUri }).impersonates)
    .find(Boolean);
  await logEvent(request, 'oauth_client_registered', {
    client_id: clientId,
    client_name: clientName,
    redirect_uris: redirectUris,
    ...(imitates ? { name_imitates_vendor: imitates } : {}),
  });

  return Response.json({
    client_id: clientId,
    client_name: clientName,
    redirect_uris: redirectUris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
    scope: INBOX_SCOPES.join(' '),
    ...(clientUri ? { client_uri: clientUri } : {}),
  }, { status: 201, headers: { ...CORS, 'Cache-Control': 'no-store' } });
}
