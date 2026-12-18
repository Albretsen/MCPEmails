import { DIRECTORY_CLIENT } from '@/lib/oauth/directory';
import { managedMobileReady } from '@/lib/mobile/deployment';
import { NextRequest } from 'next/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { generateApiKey } from '@/lib/api-keys/generate';
import { getActiveApiKeyNames, disambiguateApiKeyName } from '@/lib/api-keys/unique-name';
import { recordProductFunnelEvent } from '@/lib/analytics/product-funnel';
import { sha256hex, computeS256Challenge, generateRefreshToken } from '@/lib/oauth/crypto';
import { oauthError } from '@/lib/oauth/errors';
import { resourceMatchesGrant, validateResourceIndicator } from '@/lib/oauth/resource';
import { looksLikeUrlClientId, parseCimdClientId } from '@/lib/oauth/cimd';
import { checkRateLimit } from '@/lib/rate-limit';
import { checkGrantForMember, scopesAllowedForRole } from '@/lib/oauth/grant-role';
import { resolveTokenClientId } from '@/lib/oauth/basic-client-id';
import { presentedSecret, secretMatchesAny } from '@/lib/oauth/client-secret';
import type { Json } from '@/types/database.types';

/**
 * POST /api/oauth/token
 *
 * Exchanges an authorization code or refresh token for an access token.
 * Implements RFC 6749 §4.1.3 (authorization_code) and §6 (refresh_token).
 * PKCE S256 is mandatory for authorization_code (RFC 7636).
 *
 * Access tokens are short-lived mcpe_ API keys (1 hour).
 * Refresh tokens are mcpr_ values stored as SHA-256 hashes in oauth_refresh_tokens.
 * Refresh token rotation is enforced: each refresh issues a new pair and revokes the old one.
 *
 * RFC 8707 resource indicators (MCP authorization spec 2025-06-18+): an
 * optional `resource` is accepted on both grants. When present it must be the
 * canonical MCP endpoint (else `invalid_target`) and must agree with the
 * resource recorded on the code or refresh-token chain (else `invalid_grant`).
 * When absent the request behaves as before, so pre-2025-06-18 clients keep
 * working, and the absence is recorded as NULL rather than defaulted.
 *
 * Why the resource server (the mcp-server edge function) does not itself check
 * a token's audience: this AS issues tokens for exactly ONE resource, the MCP
 * endpoint the Protected Resource Metadata advertises, and every token it
 * mints is an mcpe_ API key that only that endpoint accepts. There is no
 * second resource server a token could be replayed against, so the audience
 * binding is total by construction; the explicit `resource` validation here
 * is what keeps that true when a client asks for a token for somewhere else.
 *
 * Client identification: a client_id that is an HTTPS URL is a Client ID
 * Metadata Document client (draft-ietf-oauth-client-id-metadata-document) and
 * has no oauth_clients row at all, so the existence check below is skipped for
 * it and the grant itself carries the binding: a code or refresh token is only
 * ever found when the client_id presented here is the one it was issued to.
 * The document is deliberately NOT re-fetched here. It was already fetched and
 * verified at /authorize, before any grant existed; refetching would put an
 * outbound request on the hot path and would let a client's own site going
 * down break token exchange for a code it legitimately holds.
 *
 * Either way the client authenticates as a PUBLIC client: no secret is read,
 * and PKCE S256 is what proves possession.
 *
 * The one exception is a CONFIDENTIAL client (oauth_clients.client_type
 * 'confidential', made on /admin/oauth-clients for Slack, the M365 Agent Store
 * and Copilot Studio). It must authenticate with client_secret_basic or
 * client_secret_post on both grants, and PKCE is optional for it: a code
 * issued without a code_challenge needs no verifier. A code that has a
 * challenge still needs the verifier, whoever redeems it. See
 * lib/oauth/client-secret.ts.
 *
 * Machine-to-machine: no user session required. Service-role client throughout.
 */

// ── CORS ─────────────────────────────────────────────────────────────────────

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

// ── Body parsing ──────────────────────────────────────────────────────────────

async function parseBody(req: NextRequest): Promise<Record<string, string> | null> {
  const ct = req.headers.get('content-type') ?? '';
  try {
    if (ct.includes('application/x-www-form-urlencoded')) {
      const params = new URLSearchParams(await req.text());
      return Object.fromEntries(params.entries());
    }
    const json = await req.json() as unknown;
    if (json !== null && typeof json === 'object' && !Array.isArray(json)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(json as Record<string, unknown>)) {
        if (typeof v === 'string') out[k] = v;
      }
      return out;
    }
    return null;
  } catch {
    return null;
  }
}

// ── Audit logging ─────────────────────────────────────────────────────────────

async function logEvent(
  req: NextRequest,
  eventType: string,
  meta: Json
): Promise<void> {
  try {
    const service = createServiceRoleClient();
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? null;
    await service.from('auth_logs').insert({
      event_type: eventType,
      metadata: meta,
      ip_address: ip,
      user_agent: req.headers.get('user-agent') ?? null,
    });
  } catch {
    // Non-fatal; never let logging break the token response.
  }
}

// ── Ending a chain whose grantee lost access ─────────────────────────────────

/**
 * Revoke the presented refresh row and, when the chain hangs off an api_keys
 * row, that key and every live row of its chain: the same two halves
 * /api/oauth/revoke and the dashboard revoke button end. Best effort; the
 * caller refuses the grant whatever happens here.
 */
async function endChain(
  service: ReturnType<typeof createServiceRoleClient>,
  refreshRowId: string,
  apiKeyId: string | null,
): Promise<void> {
  const stamp = new Date().toISOString();
  // Each write is attempted even if an earlier one failed, and every failure
  // is logged by name: a half-ended chain must be visible in the logs, since
  // the dormant-grant sweep or a later refresh is what finishes it.
  const steps: Array<[string, () => PromiseLike<{ error: { message: string } | null }>]> = [
    ['refresh_row', () => service.from('oauth_refresh_tokens').update({ revoked_at: stamp }).eq('id', refreshRowId).is('revoked_at', null)],
  ];
  if (apiKeyId) {
    steps.push(
      ['api_key', () => service.from('api_keys').update({ deleted_at: stamp }).eq('id', apiKeyId).is('deleted_at', null)],
      ['chain', () => service.from('oauth_refresh_tokens').update({ revoked_at: stamp }).eq('api_key_id', apiKeyId).is('revoked_at', null)],
    );
  }
  for (const [name, run] of steps) {
    try {
      const { error } = await run();
      if (error) console.error('oauth_refresh_end_chain_error', name, error.message);
    } catch (err) {
      console.error('oauth_refresh_end_chain_error', name, err instanceof Error ? err.message : String(err));
    }
  }
}

// ── Route handler ─────────────────────────────────────────────────────────────

export async function POST(req: NextRequest): Promise<Response> {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
  if (await checkRateLimit(`oauth:token:${ip}`, 10, 60_000)) {
    return oauthError('access_denied', 'Too many requests.', 429, { 'Retry-After': '60' });
  }

  const body = await parseBody(req);
  if (!body) {
    return oauthError('invalid_request', 'Body must be application/x-www-form-urlencoded or JSON.');
  }

  const grantType = body['grant_type'];
  if (!grantType) return oauthError('invalid_request', 'grant_type is required.');

  // client_id comes from the body, or from an HTTP Basic header for clients
  // configured with an ID and secret (Gemini Enterprise, and every
  // confidential client). The secret is checked only for a confidential
  // client, below; for a public client PKCE proves possession.
  const resolvedClient = resolveTokenClientId(body['client_id'], req.headers.get('authorization'));
  if (!resolvedClient.ok) {
    return oauthError(resolvedClient.error, resolvedClient.description, resolvedClient.error === 'invalid_client' ? 401 : 400);
  }
  const clientId = resolvedClient.clientId;

  // RFC 8707 §2: a resource we do not serve is `invalid_target`, decided
  // before any lookup so it never depends on whether the client or code exists.
  const resourceCheck = validateResourceIndicator(body['resource']);
  if (!resourceCheck.ok) {
    return oauthError(resourceCheck.error, resourceCheck.description);
  }
  const requestedResource = resourceCheck.resource;

  const service = createServiceRoleClient();

  // ── Client status check ────────────────────────────────────────────────────
  // Re-verify the client hasn't been deactivated between authorization and token exchange.
  //
  // `lookupClientId` is what every query and insert below uses. For a
  // registered client it is the client_id as sent. For a CIMD client it is the
  // NORMALISED URL, matching what /authorize wrote onto the code, so a client
  // that spells its own URL differently on the two requests still matches.
  let lookupClientId = clientId;
  // True only for a registered client_type 'confidential' row that has just
  // authenticated with its secret.
  let confidential = false;

  if (looksLikeUrlClientId(clientId)) {
    const parsed = parseCimdClientId(clientId);
    // Catches an http:// client_id, a non-default port, credentials in the
    // URL: none of those could have produced a grant, so none can redeem one.
    if (!parsed.ok) {
      return oauthError('invalid_client', parsed.message);
    }
    lookupClientId = parsed.value.normalized;

    // A CIMD client has no row of its own; the only way to stop one is a
    // hand-inserted oauth_clients row for that URL with deactivated_at set.
    const { data: blocked } = await service
      .from('oauth_clients')
      .select('deactivated_at')
      .eq('client_id', lookupClientId)
      .not('deactivated_at', 'is', null)
      .maybeSingle();

    if (blocked) {
      return oauthError('invalid_client', 'Unknown or deactivated application.');
    }
  } else {
    const { data: oauthClient } = await service
      .from('oauth_clients')
      .select('deactivated_at, client_type')
      .eq('client_id', clientId)
      .maybeSingle();

    if (!oauthClient || oauthClient.deactivated_at) {
      return oauthError('invalid_client', 'Unknown or deactivated application.');
    }

    // ── Confidential client authentication (RFC 6749 §2.3.1) ─────────────────
    if (oauthClient.client_type === 'confidential') {
      const presented = presentedSecret(resolvedClient.basicSecret, body['client_secret']);
      const usedBasic = resolvedClient.basicSecret !== null;
      // §5.2: a client that tried Basic gets 401 with a matching challenge.
      const challenge: Record<string, string> = usedBasic ? { 'WWW-Authenticate': 'Basic realm="mcpemails"' } : {};
      if (presented.kind === 'invalid') {
        return oauthError('invalid_request', presented.description);
      }
      if (presented.kind === 'none') {
        return oauthError('invalid_client', 'Client authentication is required for this client.', 401, { 'WWW-Authenticate': 'Basic realm="mcpemails"' });
      }
      const { data: secrets, error: secretsErr } = await service
        .from('oauth_client_secrets')
        .select('secret_hash')
        .eq('client_id', clientId)
        .is('revoked_at', null);
      if (secretsErr) {
        console.error('oauth_token_secret_lookup_error', secretsErr.message);
        return oauthError('server_error', 'Failed to authenticate the client. Try again.', 500);
      }
      if (!secretMatchesAny(presented.secret, (secrets ?? []).map((r) => r.secret_hash))) {
        void logEvent(req, 'oauth_client_auth_failed', { client_id: clientId, method: presented.method });
        return oauthError('invalid_client', 'Client authentication failed.', 401, challenge);
      }
      confidential = true;
    }
  }

  // ── Authorization Code grant ────────────────────────────────────────────────

  if (grantType === 'authorization_code') {
    const code         = body['code']?.trim() ?? '';
    const codeVerifier = body['code_verifier']?.trim() ?? '';
    const redirectUri  = body['redirect_uri']?.trim() ?? '';

    if (!code)         return oauthError('invalid_request', 'code is required.');
    // A public client always needs the verifier. A confidential client needs
    // it only when its code carries a challenge, checked after the lookup.
    if (!codeVerifier && !confidential) return oauthError('invalid_request', 'code_verifier is required (PKCE S256).');
    if (!redirectUri)  return oauthError('invalid_request', 'redirect_uri is required.');

    const codeHash = sha256hex(code);

    const { data: authCode, error: lookupErr } = await service
      .from('oauth_auth_codes')
      .select('id, client_id, workspace_id, user_id, client_name, redirect_uri, code_challenge, code_challenge_method, scopes, inbox_ids, resource')
      .eq('code_hash', codeHash)
      .eq('client_id', lookupClientId)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();

    if (lookupErr) {
      console.error('oauth_token_lookup_error', lookupErr.message);
      return oauthError('server_error', 'Failed to validate authorization code.', 500);
    }
    if (!authCode || (lookupClientId === DIRECTORY_CLIENT && !authCode.inbox_ids?.length)) {
      return oauthError('invalid_grant', 'Authorization code is invalid or has expired.');
    }

    // redirect_uri exact match (RFC 6749 §4.1.3)
    if (authCode.redirect_uri !== redirectUri) {
      return oauthError('invalid_grant', 'redirect_uri does not match the code.');
    }

    // A code without a challenge was issued to a confidential client that
    // skipped PKCE. Only an authenticated confidential client may redeem one.
    const codeHasChallenge = authCode.code_challenge !== null;
    if (!codeHasChallenge && !confidential) {
      return oauthError('invalid_grant', 'This authorization code requires client authentication.');
    }

    // Re-enforce S256 from stored method (never trust the incoming request for this)
    if (codeHasChallenge && authCode.code_challenge_method !== 'S256') {
      return oauthError('invalid_grant', 'Only S256 PKCE is supported.');
    }

    // Audience binding (RFC 8707 §2.1): the resource named now must be the one
    // the code was issued for. Either side may be absent (older client).
    if (!resourceMatchesGrant(requestedResource, authCode.resource)) {
      return oauthError('invalid_grant', 'resource does not match the authorization request.');
    }
    const boundResource = requestedResource ?? authCode.resource;

    // PKCE verification: BASE64URL(SHA-256(code_verifier)) must equal stored
    // challenge. A code that has a challenge always needs the verifier, even
    // when the client also authenticated with a secret.
    if (codeHasChallenge) {
      if (!codeVerifier) return oauthError('invalid_request', 'code_verifier is required (PKCE S256).');
      const computedChallenge = computeS256Challenge(codeVerifier);
      if (computedChallenge !== authCode.code_challenge) {
        return oauthError('invalid_grant', 'PKCE code_verifier does not match the code_challenge.');
      }
    }

    // Membership + role, re-checked NOW rather than trusted from consent time.
    // A code lives a few minutes, and in that window the user can be removed
    // from the workspace or demoted to viewer; removal deletes pending codes,
    // but this is the check that does not depend on that sweep having run.
    //
    // Run BEFORE the code is consumed, so a transient lookup failure leaves the
    // code redeemable and the client can retry without sending the user back
    // through consent. A definite refusal consumes the code first, so it can
    // never be retried.
    const codeGrant = await checkGrantForMember(service, {
      workspaceId: authCode.workspace_id,
      userId:      authCode.user_id,
      scopes:      authCode.scopes,
    });
    if (!codeGrant.ok) {
      if (codeGrant.reason === 'lookup_failed') {
        console.error('oauth_token_membership_lookup_error', codeGrant.message);
        return oauthError('server_error', 'Failed to validate the authorization. Try again.', 500);
      }
      const { error: refusedDeleteErr } = await service.from('oauth_auth_codes').delete().eq('id', authCode.id);
      if (refusedDeleteErr) console.error('oauth_token_code_delete_error', refusedDeleteErr.message);
      void logEvent(req, 'oauth_token_refused_membership', {
        client_id:    lookupClientId,
        workspace_id: authCode.workspace_id,
        reason:       codeGrant.reason,
        grant:        'authorization_code',
      });
      return oauthError('invalid_grant', codeGrant.message);
    }
    const grantedScopes = codeGrant.scopes;

    // Single-use: hard-delete before issuing token (prevents replay even if
    // insert fails). Atomic consume: only the request whose DELETE actually
    // removed the row may continue, so two concurrent redemptions of the same
    // code cannot both mint a key now that the check above sits between the
    // lookup and the delete.
    const { data: consumed, error: deleteErr } = await service
      .from('oauth_auth_codes')
      .delete()
      .eq('id', authCode.id)
      .select('id');

    if (deleteErr) {
      console.error('oauth_token_code_delete_error', deleteErr.message);
      return oauthError('server_error', 'Failed to consume authorization code. Restart the flow.');
    }
    if (!consumed || consumed.length === 0) {
      return oauthError('invalid_grant', 'Authorization code is invalid or has expired.');
    }

    // Issue 1-hour access token. This single api_keys row is the durable
    // identity of the connection: every later refresh rotates it in place
    // (see the refresh_token grant) rather than inserting a new row.
    const { rawKey, keyHash, keyPrefix } = generateApiKey();
    const accessExpiresAt = new Date(Date.now() + 3600 * 1000).toISOString();

    // Keep OAuth-issued key names distinguishable in the audit log: when the
    // same client is authorized more than once, suffix " (2)", " (3)", … rather
    // than minting another indistinguishable "OAuth: <client>" row.
    const existingNames = await getActiveApiKeyNames(service, authCode.workspace_id);
    const keyName = disambiguateApiKeyName(existingNames, `OAuth: ${authCode.client_name}`);

    const { data: keyRow, error: keyInsertErr } = await service
      .from('api_keys')
      .insert({
        workspace_id: authCode.workspace_id,
        created_by:   authCode.user_id,
        name:         keyName,
        key_prefix:   keyPrefix,
        key_hash:     keyHash,
        scopes:       grantedScopes,
        inbox_ids:    authCode.inbox_ids ?? null,
        ...(lookupClientId === DIRECTORY_CLIENT ? { directory_grant: authCode.inbox_ids } : {}),
        expires_at:   accessExpiresAt,
      })
      .select('id')
      .single();

    if (keyInsertErr || !keyRow) {
      console.error('oauth_token_key_insert_error', keyInsertErr?.message);
      return oauthError('server_error', 'Failed to issue access token. Restart the flow.');
    }

    // Issue refresh token, linked to the access-token row above. Sliding
    // 180-day window: as long as the client keeps refreshing, the connection
    // never expires; only 6 continuous months of inactivity ends it.
    const refreshToken = generateRefreshToken();
    const refreshHash  = sha256hex(refreshToken);
    const refreshExpiresAt = new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString();

    const receipt = await service.from('oauth_refresh_tokens').insert({
      refresh_hash: refreshHash,
      client_id:    lookupClientId,
      workspace_id: authCode.workspace_id,
      user_id:      authCode.user_id,
      client_name:  authCode.client_name,
      scopes:       grantedScopes,
      inbox_ids:    authCode.inbox_ids ?? null,
      expires_at:   refreshExpiresAt,
      api_key_id:   keyRow.id,
      resource:     boundResource,
    });

    if (managedMobileReady() && receipt && !receipt.error) {
      try {
        const { redeemedAttempt } = await import('@/lib/mobile/assistant-attempt');
        await redeemedAttempt(authCode.user_id, authCode.workspace_id, codeHash, keyRow.id);
      } catch { /* Optional browser dismissal must never affect OAuth. */ }
    }

    await recordProductFunnelEvent(service, { workspaceId: authCode.workspace_id, stage: 'credential_created', outcome: 'success', category: 'oauth' });

    void logEvent(req, 'oauth_token_issued', {
      client_id:  lookupClientId,
      key_prefix: keyPrefix,
      scopes:     grantedScopes,
      workspace_id: authCode.workspace_id,
      resource:   boundResource,
    });

    return Response.json(
      {
        access_token:  rawKey,
        token_type:    'bearer',
        expires_in:    3600,
        refresh_token: refreshToken,
        scope:         grantedScopes.join(' '),
      },
      { headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store', Pragma: 'no-cache' } }
    );
  }

  // ── Refresh Token grant ─────────────────────────────────────────────────────

  if (grantType === 'refresh_token') {
    const refreshToken = body['refresh_token']?.trim() ?? '';
    if (!refreshToken) return oauthError('invalid_request', 'refresh_token is required.');

    const refreshHash = sha256hex(refreshToken);

    const { data: rt, error: rtLookupErr } = await service
      .from('oauth_refresh_tokens')
      .select('id, client_id, workspace_id, user_id, client_name, scopes, inbox_ids, expires_at, api_key_id, resource')
      .eq('refresh_hash', refreshHash)
      .eq('client_id', lookupClientId)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .maybeSingle();

    if (rtLookupErr) {
      console.error('oauth_refresh_lookup_error', rtLookupErr.message);
      return oauthError('server_error', 'Failed to validate refresh token.', 500);
    }
    if (!rt || (lookupClientId === DIRECTORY_CLIENT && (!rt.inbox_ids?.length || !rt.api_key_id))) {
      return oauthError('invalid_grant', 'Refresh token is invalid, revoked, or expired.');
    }

    // Audience binding survives rotation: a refresh naming a different
    // resource than the chain was issued for is refused, and the resource
    // (or its recorded absence) carries forward onto the new token.
    if (!resourceMatchesGrant(requestedResource, rt.resource)) {
      return oauthError('invalid_grant', 'resource does not match the grant this refresh token belongs to.');
    }
    const boundResource = requestedResource ?? rt.resource;

    // Membership + role, re-checked on every rotation. The chain was issued to
    // rt.user_id as a member of rt.workspace_id; if that is no longer true the
    // chain is dead, even for a legacy chain with no api_keys row behind it
    // (which would otherwise mint a brand-new key below). A demoted member's
    // chain is narrowed to what their role allows now, or ended if that leaves
    // no permission at all.
    const refreshGrant = await checkGrantForMember(service, {
      workspaceId: rt.workspace_id,
      userId:      rt.user_id,
      scopes:      rt.scopes,
    });
    if (!refreshGrant.ok) {
      if (refreshGrant.reason === 'lookup_failed') {
        // Transient: leave the chain alone so the client can simply retry.
        console.error('oauth_refresh_membership_lookup_error', refreshGrant.message);
        return oauthError('server_error', 'Failed to validate refresh token. Try again.', 500);
      }
      await endChain(service, rt.id, rt.api_key_id);
      void logEvent(req, 'oauth_token_refused_membership', {
        client_id:    lookupClientId,
        workspace_id: rt.workspace_id,
        reason:       refreshGrant.reason,
        grant:        'refresh_token',
      });
      return oauthError('invalid_grant', refreshGrant.message);
    }
    const grantedScopes = refreshGrant.scopes;

    // Crash-safe rotation: we mint the new pair and persist the new refresh
    // token FIRST, then rotate the access token in place, and only revoke the
    // old refresh token last. If any earlier step fails, the old refresh token
    // is still valid, so the client can simply retry; the connection never
    // ends up in a state where it holds a token the server doesn't recognise.
    const { rawKey, keyHash, keyPrefix } = generateApiKey();
    const accessExpiresAt = new Date(Date.now() + 3600 * 1000).toISOString();

    const newRefreshToken = generateRefreshToken();
    const newRefreshHash  = sha256hex(newRefreshToken);
    // Sliding window: each refresh pushes the idle deadline 180 days out, so an
    // actively-used connection stays open indefinitely.
    const newRefreshExpiresAt = new Date(Date.now() + 180 * 24 * 3600 * 1000).toISOString();

    const { data: newRtRow, error: newRtErr } = await service
      .from('oauth_refresh_tokens')
      .insert({
        refresh_hash: newRefreshHash,
        client_id:    lookupClientId,
        workspace_id: rt.workspace_id,
        user_id:      rt.user_id,
        client_name:  rt.client_name,
        scopes:       grantedScopes,
        inbox_ids:    rt.inbox_ids ?? null,
        expires_at:   newRefreshExpiresAt,
        api_key_id:   rt.api_key_id,
        resource:     boundResource,
      })
      .select('id')
      .single();

    if (newRtErr || !newRtRow) {
      console.error('oauth_refresh_insert_error', newRtErr?.message);
      return oauthError('server_error', 'Failed to rotate refresh token. Try again.');
    }

    // Rotate the access token. Normally this updates the connection's existing
    // api_keys row in place (one row per connection, no dashboard flooding).
    // The deleted_at guard means a connection revoked from the dashboard can
    // NOT be silently resurrected here.
    if (rt.api_key_id) {
      // When the role narrowed the chain, the key it rotates is narrowed the
      // same way, from the KEY's own scopes (which may already be narrower than
      // the chain's, if they were edited on the API keys page), so this can
      // only ever remove scopes from the key, never add one.
      const rotation: { key_hash: string; key_prefix: string; expires_at: string; scopes?: string[] } = {
        key_hash: keyHash, key_prefix: keyPrefix, expires_at: accessExpiresAt,
      };
      if (refreshGrant.narrowed) {
        const { data: currentKey } = await service
          .from('api_keys')
          .select('scopes')
          .eq('id', rt.api_key_id)
          .maybeSingle();
        rotation.scopes = scopesAllowedForRole(refreshGrant.role, currentKey?.scopes ?? grantedScopes);
      }

      const { data: rotated, error: rotateErr } = await service
        .from('api_keys')
        .update(rotation)
        .eq('id', rt.api_key_id)
        .is('deleted_at', null)
        .select('id');

      if (rotateErr) {
        console.error('oauth_refresh_key_rotate_error', rotateErr.message);
        await service.from('oauth_refresh_tokens').update({ revoked_at: new Date().toISOString() }).eq('id', newRtRow.id);
        return oauthError('server_error', 'Failed to issue access token. Try again.');
      }
      if (!rotated || rotated.length === 0) {
        // The api_keys row was revoked/deleted: the connection is gone. Roll
        // back the refresh token we just issued and reject.
        await service.from('oauth_refresh_tokens').update({ revoked_at: new Date().toISOString() }).eq('id', newRtRow.id);
        return oauthError('invalid_grant', 'This connection has been revoked.');
      }
    } else {
      // Legacy refresh token (issued before connections were linked to a single
      // api_keys row): create the row now and point this chain at it so all
      // future refreshes rotate in place.
      const legacyExistingNames = await getActiveApiKeyNames(service, rt.workspace_id);
      const legacyKeyName = disambiguateApiKeyName(legacyExistingNames, `OAuth: ${rt.client_name}`);
      const { data: keyRow, error: keyInsertErr } = await service
        .from('api_keys')
        .insert({
          workspace_id: rt.workspace_id,
          created_by:   rt.user_id,
          name:         legacyKeyName,
          key_prefix:   keyPrefix,
          key_hash:     keyHash,
          scopes:       grantedScopes,
          inbox_ids:    rt.inbox_ids ?? null,
          expires_at:   accessExpiresAt,
        })
        .select('id')
        .single();

      if (keyInsertErr || !keyRow) {
        console.error('oauth_refresh_key_insert_error', keyInsertErr?.message);
        await service.from('oauth_refresh_tokens').update({ revoked_at: new Date().toISOString() }).eq('id', newRtRow.id);
        return oauthError('server_error', 'Failed to issue access token. Try again.');
      }

      await service.from('oauth_refresh_tokens').update({ api_key_id: keyRow.id }).eq('id', newRtRow.id);
    }

    // Success: revoke the old refresh token (rotation complete).
    const { error: revokeErr } = await service
      .from('oauth_refresh_tokens')
      .update({ revoked_at: new Date().toISOString() })
      .eq('id', rt.id);

    if (revokeErr) {
      // Non-fatal: the new token is already valid and returned below. A
      // lingering old token expires on its own; worst case it is usable once.
      console.warn('oauth_refresh_old_revoke_failed', revokeErr.message);
    }

    void logEvent(req, 'oauth_token_refreshed', {
      client_id:  lookupClientId,
      key_prefix: keyPrefix,
      scopes:     grantedScopes,
      workspace_id: rt.workspace_id,
      resource:   boundResource,
    });

    return Response.json(
      {
        access_token:  rawKey,
        token_type:    'bearer',
        expires_in:    3600,
        refresh_token: newRefreshToken,
        scope:         grantedScopes.join(' '),
      },
      { headers: { ...CORS_HEADERS, 'Cache-Control': 'no-store', Pragma: 'no-cache' } }
    );
  }

  return oauthError('unsupported_grant_type', `grant_type "${grantType}" is not supported.`);
}
