import type { NextRequest } from 'next/server';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { disambiguateApiKeyName, getActiveApiKeyNames } from '@/lib/api-keys/unique-name';
import { credentialHash, resource } from '@/lib/inbox-host/config';
import {
  ACCESS_TOKEN_SECONDS, CORS, clientIp, endGrant, findClient, keyIdForCode, logEvent, mintAccessToken, mintRefreshToken, readBody,
} from '@/lib/inbox-host/grants';
import { resolveTokenClientId } from '@/lib/oauth/basic-client-id';
import { computeS256Challenge } from '@/lib/oauth/crypto';
import { oauthError } from '@/lib/oauth/errors';
import { checkGrantForMember, scopesAllowedForRole } from '@/lib/oauth/grant-role';
import { validateResourceIndicator } from '@/lib/oauth/resource';
import { checkRateLimit } from '@/lib/rate-limit';
import { createServiceRoleClient } from '@/lib/supabase/service';

/**
 * POST /oauth/token: the authorization_code and refresh_token grants, with the
 * order of checks and writes of the main server's /api/oauth/token. What
 * differs: public clients only, one resource, codes and tokens hashed with
 * this issuer's domain, `directory_grant` on every key, and a replayed code
 * ends the grant it issued.
 */
export async function token(request: NextRequest): Promise<Response> {
  if (await checkRateLimit(`inbox:token:${clientIp(request) ?? 'unknown'}`, 10, 60_000)) {
    return oauthError('access_denied', 'Too many requests.', 429, { 'Retry-After': '60' });
  }
  const body = await readBody(request);
  if (!body) return oauthError('invalid_request', 'Body must be application/x-www-form-urlencoded or JSON.');
  if (!body.grant_type) return oauthError('invalid_request', 'grant_type is required.');

  const named = resolveTokenClientId(body.client_id, request.headers.get('authorization'));
  if (!named.ok) return oauthError(named.error, named.description, named.error === 'invalid_client' ? 401 : 400);

  const target = validateResourceIndicator(body.resource, resource());
  if (!target.ok) return oauthError(target.error, target.description);

  const service = createServiceRoleClient();
  const client = await findClient(service, named.clientId);
  if (!client) return oauthError('invalid_client', 'Unknown application, or one that is not a public client.');

  if (body.grant_type === 'authorization_code') return redeemCode(request, service, client.clientId, body);
  if (body.grant_type === 'refresh_token') return refresh(request, service, client.clientId, body);
  return oauthError('unsupported_grant_type', `grant_type "${body.grant_type}" is not supported.`);
}

type Service = ReturnType<typeof createServiceRoleClient>;
type Body = Record<string, string>;

function issued(accessToken: string, refreshToken: string, scopes: string[]): Response {
  return Response.json({
    access_token: accessToken,
    token_type: 'bearer',
    expires_in: ACCESS_TOKEN_SECONDS,
    refresh_token: refreshToken,
    scope: scopes.join(' '),
  }, { headers: { ...CORS, 'Cache-Control': 'no-store', Pragma: 'no-cache' } });
}

async function redeemCode(request: NextRequest, service: Service, clientId: string, body: Body): Promise<Response> {
  const code = body.code?.trim();
  const verifier = body.code_verifier?.trim();
  const redirectUri = body.redirect_uri?.trim();
  if (!code) return oauthError('invalid_request', 'code is required.');
  if (!verifier) return oauthError('invalid_request', 'code_verifier is required (PKCE S256).');
  if (!redirectUri) return oauthError('invalid_request', 'redirect_uri is required.');

  const challenge = computeS256Challenge(verifier);
  const keyId = keyIdForCode(code, clientId, challenge);
  const used = async () => {
    if (await endGrant(service, keyId)) await logEvent(request, 'oauth_code_replayed', { client_id: clientId, api_key_id: keyId });
    return oauthError('invalid_grant', 'Authorization code is invalid or has expired.');
  };

  const { data: grant, error } = await service
    .from('oauth_auth_codes')
    .select('id, workspace_id, user_id, client_name, redirect_uri, code_challenge, code_challenge_method, scopes, inbox_ids, resource')
    .eq('code_hash', credentialHash(code))
    .eq('client_id', clientId)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) {
    console.error('inbox_token_lookup_error', error.message);
    return oauthError('server_error', 'Failed to validate authorization code.', 500);
  }
  if (!grant) return used();
  if (!grant.inbox_ids?.length) return oauthError('invalid_grant', 'Authorization code is invalid or has expired.');
  if (grant.redirect_uri !== redirectUri) return oauthError('invalid_grant', 'redirect_uri does not match the code.');
  if (grant.resource !== resource()) return oauthError('invalid_grant', 'resource does not match the authorization request.');
  if (grant.code_challenge_method !== 'S256' || grant.code_challenge !== challenge) {
    return oauthError('invalid_grant', 'PKCE code_verifier does not match the code_challenge.');
  }

  // Before the code is consumed, so a failed read leaves it redeemable.
  const member = await checkGrantForMember(service, { workspaceId: grant.workspace_id, userId: grant.user_id, scopes: grant.scopes });
  if (!member.ok && member.reason === 'lookup_failed') {
    console.error('inbox_token_membership_lookup_error', member.message);
    return oauthError('server_error', 'Failed to validate the authorization. Try again.', 500);
  }

  // Only the request whose delete removed the row goes on.
  const { data: claimed, error: claimError } = await service.from('oauth_auth_codes').delete().eq('id', grant.id).select('id');
  if (claimError) {
    console.error('inbox_token_code_delete_error', claimError.message);
    return oauthError('server_error', 'Failed to consume authorization code. Restart the flow.', 500);
  }
  if (!claimed?.length) return used();
  if (!member.ok) {
    await logEvent(request, 'oauth_token_refused_membership', {
      client_id: clientId, reason: member.reason, grant: 'authorization_code',
    }, { user_id: grant.user_id, workspace_id: grant.workspace_id });
    return oauthError('invalid_grant', member.message);
  }

  const access = mintAccessToken();
  const refreshToken = mintRefreshToken();
  // The edge function reads the "OAuth: " prefix to tell connections from keys.
  const name = disambiguateApiKeyName(await getActiveApiKeyNames(service, grant.workspace_id), `OAuth: ${grant.client_name}`);
  const { error: keyError } = await service.from('api_keys').insert({
    id: keyId,
    workspace_id: grant.workspace_id,
    created_by: grant.user_id,
    name,
    scopes: member.scopes,
    inbox_ids: grant.inbox_ids,
    directory_grant: grant.inbox_ids,
    ...access.columns,
  });
  if (keyError) {
    console.error('inbox_token_key_insert_error', keyError.message);
    return oauthError('server_error', 'Failed to issue access token. Restart the flow.', 500);
  }
  const { error: refreshError } = await service.from('oauth_refresh_tokens').insert({
    client_id: clientId,
    workspace_id: grant.workspace_id,
    user_id: grant.user_id,
    client_name: grant.client_name,
    scopes: member.scopes,
    inbox_ids: grant.inbox_ids,
    api_key_id: keyId,
    resource: resource(),
    ...refreshToken.columns,
  });
  if (refreshError) {
    console.error('inbox_token_refresh_insert_error', refreshError.message);
    await endGrant(service, keyId);
    return oauthError('server_error', 'Failed to issue refresh token. Restart the flow.', 500);
  }

  await recordProductFunnelEvent(service, {
    workspaceId: grant.workspace_id, stage: 'credential_created', outcome: 'success', category: 'oauth',
  });
  await logEvent(request, 'oauth_token_issued', {
    client_id: clientId, key_prefix: access.columns.key_prefix, scopes: member.scopes, resource: resource(),
  }, { user_id: grant.user_id, workspace_id: grant.workspace_id });
  return issued(access.token, refreshToken.token, member.scopes);
}

async function refresh(request: NextRequest, service: Service, clientId: string, body: Body): Promise<Response> {
  const presented = body.refresh_token?.trim();
  if (!presented) return oauthError('invalid_request', 'refresh_token is required.');

  const { data: old, error } = await service
    .from('oauth_refresh_tokens')
    .select('id, workspace_id, user_id, client_name, scopes, inbox_ids, api_key_id, resource')
    .eq('refresh_hash', credentialHash(presented))
    .eq('client_id', clientId)
    .is('revoked_at', null)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) {
    console.error('inbox_refresh_lookup_error', error.message);
    return oauthError('server_error', 'Failed to validate refresh token.', 500);
  }
  if (!old?.api_key_id || !old.inbox_ids?.length || old.resource !== resource()) {
    return oauthError('invalid_grant', 'Refresh token is invalid, revoked, or expired.');
  }
  const keyId = old.api_key_id;

  const member = await checkGrantForMember(service, { workspaceId: old.workspace_id, userId: old.user_id, scopes: old.scopes });
  if (!member.ok) {
    if (member.reason === 'lookup_failed') {
      console.error('inbox_refresh_membership_lookup_error', member.message);
      return oauthError('server_error', 'Failed to validate refresh token. Try again.', 500);
    }
    await endGrant(service, keyId);
    await logEvent(request, 'oauth_token_refused_membership', {
      client_id: clientId, reason: member.reason, grant: 'refresh_token',
    }, { user_id: old.user_id, workspace_id: old.workspace_id });
    return oauthError('invalid_grant', member.message);
  }

  // The new refresh token is stored first and the old one ended last: if a
  // write in between fails, the client can retry with the token it holds.
  const access = mintAccessToken();
  const next = mintRefreshToken();
  const { data: added, error: addError } = await service.from('oauth_refresh_tokens').insert({
    client_id: clientId,
    workspace_id: old.workspace_id,
    user_id: old.user_id,
    client_name: old.client_name,
    scopes: member.scopes,
    inbox_ids: old.inbox_ids,
    api_key_id: keyId,
    resource: resource(),
    ...next.columns,
  }).select('id').single();
  if (addError || !added) {
    console.error('inbox_refresh_insert_error', addError?.message);
    return oauthError('server_error', 'Failed to rotate refresh token. Try again.', 500);
  }
  const endToken = async (id: string) => {
    const { error: endError } = await service.from('oauth_refresh_tokens').update({ revoked_at: new Date().toISOString() }).eq('id', id);
    if (endError) console.error('inbox_refresh_revoke_error', endError.message);
  };

  // A narrowed role narrows the key from its own scopes, which may already be
  // fewer than the chain's. Otherwise the key keeps what it has.
  let narrowed = {};
  if (member.narrowed) {
    const { data: key } = await service.from('api_keys').select('scopes').eq('id', keyId).maybeSingle();
    narrowed = { scopes: scopesAllowedForRole(member.role, key?.scopes ?? member.scopes) };
  }
  // Never revives a connection that was ended.
  const { data: rotated, error: rotateError } = await service.from('api_keys')
    .update({ ...access.columns, ...narrowed })
    .eq('id', keyId).is('deleted_at', null).not('directory_grant', 'is', null)
    .select('id');
  if (rotateError || !rotated?.length) {
    await endToken(added.id);
    if (!rotateError) return oauthError('invalid_grant', 'This connection has been revoked.');
    console.error('inbox_refresh_key_rotate_error', rotateError.message);
    return oauthError('server_error', 'Failed to issue access token. Try again.', 500);
  }
  await endToken(old.id);

  await logEvent(request, 'oauth_token_refreshed', {
    client_id: clientId, key_prefix: access.columns.key_prefix, scopes: member.scopes, resource: resource(),
  }, { user_id: old.user_id, workspace_id: old.workspace_id });
  return issued(access.token, next.token, member.scopes);
}
