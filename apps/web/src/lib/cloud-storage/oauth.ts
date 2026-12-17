import { claimCallback, rememberSuccess } from './callback-state';
import { limitedStagingFeatures } from '@/lib/env/app-env';
import { randomBytes } from 'crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { resolveActiveWorkspaceId } from '@/lib/workspace/active';
import { encryptToken, decryptToken } from '@/lib/crypto';
import { captureError } from '@/lib/errors/capture';
import {
  CLOUD_STATE_PREFIX,
  type CloudProvider,
  cloudAuthorizeUrl,
  cloudOAuthClient,
  cloudRedirectUri,
  cloudSettingsUrl,
  cloudTokenEndpoint,
  GOOGLE_DRIVE_SCOPES,
  GOOGLE_REVOKE_ENDPOINT,
  ONEDRIVE_SCOPES,
} from './config';

/**
 * The connect flow for Google Drive and OneDrive (MCPE-33). See config.ts for
 * why the callback rides on the mail callbacks' redirect URIs.
 *
 * Any workspace member may connect their OWN drive: it is stored against
 * (workspace, person) and only that person's keys use it. Unlike a mailbox it
 * gives nobody else access to anything, so no role is required.
 */

const STATE_TTL_MS = 10 * 60 * 1000;

function appUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL ?? '';
}

/** GET /auth/cloud-storage/<provider>: store a state nonce and send the person to the provider. */
export async function startCloudStorageConnect(provider: CloudProvider): Promise<NextResponse> {
  if (limitedStagingFeatures()) return NextResponse.json({ error: 'Cloud exports are disabled on EU staging.' }, { status: 403 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.redirect(`${appUrl()}/login?redirect=${encodeURIComponent('/dashboard/settings?cloud_setup=' + provider)}`);
  }
  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId) return NextResponse.redirect(cloudSettingsUrl(appUrl(), { error: 'no_workspace', setup: provider }));
  const client = cloudOAuthClient(provider);
  if (!client) return NextResponse.redirect(cloudSettingsUrl(appUrl(), { error: 'unavailable', setup: provider }));

  const state = `${CLOUD_STATE_PREFIX}${randomBytes(32).toString('base64url')}`;
  const redirectUri = cloudRedirectUri(provider, appUrl());
  const { error } = await supabase.from('oauth_states').insert({
    workspace_id: workspaceId,
    user_id: user.id,
    provider,
    state,
    redirect_uri: redirectUri,
    expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
  });
  if (error) return NextResponse.redirect(cloudSettingsUrl(appUrl(), { error: 'state_store_failed', setup: provider }));

  const response = NextResponse.redirect(cloudAuthorizeUrl(provider, { clientId: client.clientId, redirectUri, state }));
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

interface ExchangedTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string;
}

async function exchangeCode(provider: CloudProvider, code: string, redirectUri: string): Promise<ExchangedTokens> {
  const client = cloudOAuthClient(provider);
  if (!client) throw new Error('cloud storage OAuth client is not configured');
  const body = new URLSearchParams({
    code,
    client_id: client.clientId,
    client_secret: client.clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  if (provider === 'onedrive') body.set('scope', ONEDRIVE_SCOPES.join(' '));
  const resp = await fetch(cloudTokenEndpoint(provider), {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const json = (await resp.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    scope?: string;
    error?: string;
    error_description?: string;
  };
  if (!resp.ok || !json.access_token) {
    throw new Error(`token exchange failed: ${json.error ?? resp.status} ${json.error_description ?? ''}`.trim());
  }
  if (!json.refresh_token) throw new Error('token exchange returned no refresh token');
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresIn: json.expires_in ?? 3600,
    scope: json.scope ?? (provider === 'google_drive' ? GOOGLE_DRIVE_SCOPES.join(' ') : ONEDRIVE_SCOPES.join(' ')),
  };
}

/** Whether the grant includes what the save needs (the person can untick drive.file on Google's screen). */
export function grantCoversSave(provider: CloudProvider, scope: string): boolean {
  const granted = scope.split(/\s+/).map((s) => s.toLowerCase());
  return provider === 'google_drive'
    ? granted.includes('https://www.googleapis.com/auth/drive.file')
    : granted.some((s) => s === 'files.readwrite' || s.endsWith('/files.readwrite'));
}

/** The account the grant belongs to, for the dashboard line. Best effort. */
async function accountEmail(provider: CloudProvider, accessToken: string): Promise<string | null> {
  try {
    if (provider === 'google_drive') {
      const resp = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!resp.ok) return null;
      const info = (await resp.json()) as { email?: string };
      return info.email ?? null;
    }
    const resp = await fetch('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) return null;
    const me = (await resp.json()) as { mail?: string | null; userPrincipalName?: string | null };
    return me.mail ?? me.userPrincipalName ?? null;
  } catch {
    return null;
  }
}

/**
 * The provider's redirect back, for a state that starts with CLOUD_STATE_PREFIX.
 * Called first thing by /auth/gmail/callback and /auth/outlook/callback.
 */
export async function handleCloudStorageCallback(request: NextRequest, provider: CloudProvider): Promise<NextResponse> {
  if (limitedStagingFeatures()) return NextResponse.json({ error: 'Cloud exports are disabled on EU staging.' }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const state = params.get('state');
  const code = params.get('code');
  const providerError = params.get('error');
  const back = (outcome: { connected?: CloudProvider; error?: string }) => {
    const response = NextResponse.redirect(cloudSettingsUrl(appUrl(), outcome.error ? { ...outcome, setup: provider } : outcome));
    response.headers.set('Cache-Control', 'no-store');
    return response;
  };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return back({ error: 'session_expired' });

  const workspaceId = await resolveActiveWorkspaceId(supabase, user.id);
  if (!workspaceId || !state) return back({ error: 'invalid_state' });
  const redirectUri = cloudRedirectUri(provider, appUrl());
  const oauthState = { user_id: user.id, workspace_id: workspaceId, provider, state, redirect_uri: redirectUri };
  const claim = await claimCallback(supabase, oauthState, providerError ? null : code);
  if (!claim) return back({ error: 'invalid_state' });
  if ('replay' in claim) {
    // Let Settings render the current connection, including a later disconnect.
    return back({});
  }

  if (providerError) return back({ error: providerError === 'access_denied' ? 'cancelled' : 'oauth_error' });
  if (!code) return back({ error: 'oauth_error' });

  let tokens: ExchangedTokens;
  try {
    tokens = await exchangeCode(provider, code, redirectUri);
  } catch (err) {
    await captureError(err, {
      severity: 'medium',
      route: `auth/cloud-storage/${provider}`,
      reason: 'token_exchange_failed',
      workspaceId: oauthState.workspace_id,
      userId: user.id,
    });
    return back({ error: 'token_exchange_failed' });
  }
  if (!grantCoversSave(provider, tokens.scope)) return back({ error: 'scope_missing' });

  const email = await accountEmail(provider, tokens.accessToken);
  const service = createServiceRoleClient();
  const now = new Date();
  const { error } = await service.from('cloud_storage_connections').upsert(
    {
      workspace_id: oauthState.workspace_id,
      user_id: user.id,
      provider,
      account_email: email,
      oauth_access_token: encryptToken(tokens.accessToken),
      oauth_refresh_token: encryptToken(tokens.refreshToken),
      oauth_token_expires_at: new Date(now.getTime() + tokens.expiresIn * 1000).toISOString(),
      oauth_scope: tokens.scope,
      status: 'active',
      last_error: null,
      updated_at: now.toISOString(),
    },
    { onConflict: 'workspace_id,user_id,provider' },
  );
  if (error) {
    await captureError(new Error(error.message), {
      severity: 'high',
      route: `auth/cloud-storage/${provider}`,
      reason: 'connection_upsert_failed',
      workspaceId: oauthState.workspace_id,
      userId: user.id,
    });
    return back({ error: 'save_failed' });
  }
  // A failed receipt write must not undo a successful connection.
  await rememberSuccess(supabase, oauthState, code, claim.expires).catch(() => {});
  return back({ connected: provider });
}

export interface CloudConnectionView {
  provider: CloudProvider;
  account_email: string | null;
  status: string;
  created_at: string;
  last_used_at: string | null;
}

/** The signed-in person's connections in a workspace, without any token. */
export async function listCloudConnections(workspaceId: string, userId: string): Promise<CloudConnectionView[]> {
  const { data, error } = await createServiceRoleClient()
    .from('cloud_storage_connections')
    .select('provider, account_email, status, created_at, last_used_at')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .order('provider');
  if (error) throw new Error(error.message);
  return (data ?? []) as CloudConnectionView[];
}

/**
 * Remove a connection. Google's grant is revoked too (best effort), so the app
 * disappears from the person's Google account page. Microsoft has no per-app
 * token revoke; the person can remove the app at account.microsoft.com.
 */
export async function disconnectCloudStorage(workspaceId: string, userId: string, provider: CloudProvider): Promise<boolean> {
  const service = createServiceRoleClient();
  const { data } = await service
    .from('cloud_storage_connections')
    .select('id, oauth_refresh_token')
    .eq('workspace_id', workspaceId)
    .eq('user_id', userId)
    .eq('provider', provider)
    .maybeSingle();
  if (!data) return false;
  const { error } = await service.from('cloud_storage_connections').delete().eq('id', data.id);
  if (error) throw new Error(error.message);
  if (provider === 'google_drive') {
    try {
      const token = decryptToken(data.oauth_refresh_token);
      await fetch(GOOGLE_REVOKE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
      });
    } catch {
      // The row is gone either way; the grant only lingers on Google's page.
    }
  }
  return true;
}
