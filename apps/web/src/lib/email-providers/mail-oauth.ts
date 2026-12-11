/**
 * "Sign in with Yahoo" for IMAP mailboxes (Yahoo and AOL), MCPE-20.
 *
 * A mailbox connected this way stays `provider = 'imap'` with the Yahoo/AOL
 * host preset; only the login differs (SASL XOAUTH2 with an access token
 * instead of an app password, the same path as Sign in with Zoho). The row is
 * recognised by shape: a Yahoo/AOL host, an OAuth refresh token and no
 * `imap_password` (see isYahooOAuthRow). The edge function's twin is
 * supabase/functions/mcp-server/mail-oauth.ts.
 *
 * Endpoints come from each provider's OpenID discovery document
 * (/.well-known/openid-configuration, read 2026-12-02): PKCE S256 is
 * supported, there is a userinfo endpoint, and there is NO revocation
 * endpoint. Disconnecting therefore drops our tokens; the user removes the
 * app grant in their Yahoo/AOL account settings.
 *
 * Shipped dark: nothing here runs unless NEXT_PUBLIC_YAHOO_OAUTH_ENABLED is
 * 'true'. Mail scopes (mail-r, mail-w) are granted by Yahoo per app after a
 * review (applied 2026-12-02); until then a sign-in returns a token that IMAP
 * refuses, and the callback says so instead of saving an inbox.
 */

import { createHash, createHmac } from 'crypto';
import { decryptToken, encryptToken } from '@/lib/crypto';

export type MailOAuthProvider = 'yahoo' | 'aol';

export interface MailOAuthProviderConfig {
  id: MailOAuthProvider;
  label: string;
  authorizeUrl: string;
  tokenUrl: string;
  userinfoUrl: string;
  clientIdEnv: string;
  clientSecretEnv: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  /** Where the user removes the app's access (there is no revoke endpoint). */
  revokeHelpUrl: string;
}

export const MAIL_OAUTH_PROVIDERS: Record<MailOAuthProvider, MailOAuthProviderConfig> = {
  yahoo: {
    id: 'yahoo',
    label: 'Yahoo Mail',
    authorizeUrl: 'https://api.login.yahoo.com/oauth2/request_auth',
    tokenUrl: 'https://api.login.yahoo.com/oauth2/get_token',
    userinfoUrl: 'https://api.login.yahoo.com/openid/v1/userinfo',
    clientIdEnv: 'YAHOO_CLIENT_ID',
    clientSecretEnv: 'YAHOO_CLIENT_SECRET',
    imapHost: 'imap.mail.yahoo.com',
    imapPort: 993,
    smtpHost: 'smtp.mail.yahoo.com',
    smtpPort: 465,
    revokeHelpUrl: 'https://help.yahoo.com/kb/SLN2631.html',
  },
  aol: {
    id: 'aol',
    label: 'AOL Mail',
    authorizeUrl: 'https://api.login.aol.com/oauth2/request_auth',
    tokenUrl: 'https://api.login.aol.com/oauth2/get_token',
    userinfoUrl: 'https://api.login.aol.com/openid/v1/userinfo',
    clientIdEnv: 'AOL_CLIENT_ID',
    clientSecretEnv: 'AOL_CLIENT_SECRET',
    imapHost: 'imap.aol.com',
    imapPort: 993,
    smtpHost: 'smtp.aol.com',
    smtpPort: 465,
    revokeHelpUrl: 'https://login.aol.com/myaccount/security/',
  },
};

/** Read and write mail over IMAP/SMTP, plus the address (OpenID email claim). */
export const MAIL_OAUTH_DEFAULT_SCOPES = 'openid email mail-r mail-w';

/** Redirect codes the dashboard reads (?error=...). */
export const MAIL_OAUTH_NO_MAIL_ACCESS = 'mail_oauth_no_mail_access';
export const MAIL_OAUTH_EMAIL_MISSING = 'mail_oauth_email_missing';

/** The callback path, as registered on the Yahoo developer app. */
export const MAIL_OAUTH_CALLBACK_PATH = '/auth/mail-oauth/callback';

/** Feature flag. Inlined at build time, so the button and the routes agree. */
export function mailOAuthEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.NEXT_PUBLIC_YAHOO_OAUTH_ENABLED === 'true';
}

export function isMailOAuthProvider(value: unknown): value is MailOAuthProvider {
  return value === 'yahoo' || value === 'aol';
}

/**
 * The scope string to request. MAIL_OAUTH_SCOPES overrides it so the sign-in
 * and token handling can be exercised with `openid email` before Yahoo grants
 * the mail scopes.
 */
export function mailOAuthScopes(env: Record<string, string | undefined> = process.env): string {
  return env.MAIL_OAUTH_SCOPES?.trim() || MAIL_OAUTH_DEFAULT_SCOPES;
}

export function mailOAuthRedirectUri(appUrl: string | undefined = process.env.NEXT_PUBLIC_APP_URL): string {
  return `${appUrl}${MAIL_OAUTH_CALLBACK_PATH}`;
}

/**
 * True for a Yahoo/AOL IMAP inbox that signs in with OAuth instead of an app
 * password. Zoho and Fastmail OAuth rows never match (different hosts).
 */
export function isYahooOAuthRow(row: {
  provider?: string | null;
  imap_host?: string | null;
  imap_password?: string | null;
  oauth_refresh_token?: string | null;
}): boolean {
  return row.provider === 'imap' && !row.imap_password && !!row.oauth_refresh_token &&
    mailOAuthProviderForHost(row.imap_host) !== null;
}

/** Which provider issued an IMAP row's tokens, from its host. */
export function mailOAuthProviderForHost(host: string | null | undefined): MailOAuthProvider | null {
  const h = (host ?? '').trim().toLowerCase();
  if (h === MAIL_OAUTH_PROVIDERS.yahoo.imapHost || h === MAIL_OAUTH_PROVIDERS.yahoo.smtpHost) return 'yahoo';
  if (h === MAIL_OAUTH_PROVIDERS.aol.imapHost || h === MAIL_OAUTH_PROVIDERS.aol.smtpHost) return 'aol';
  return null;
}

function base64url(buf: Buffer): string {
  return buf.toString('base64url');
}

/**
 * The PKCE code verifier for a state nonce: HMAC-SHA256 keyed with a server
 * secret, so it never needs storing (oauth_states has no column for it) and
 * cannot be derived by anyone who only sees the state in the URL.
 */
export function pkceVerifierForState(state: string, secret: string | undefined = process.env.ENCRYPTION_KEY): string {
  if (!secret) throw new Error('ENCRYPTION_KEY is required for the PKCE verifier');
  return base64url(createHmac('sha256', secret).update(`mail-oauth-pkce:${state}`).digest());
}

export function pkceChallenge(verifier: string): string {
  return base64url(createHash('sha256').update(verifier).digest());
}

export function buildMailOAuthAuthorizeUrl(input: {
  provider: MailOAuthProvider;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scope: string;
  loginHint?: string | null;
}): string {
  const cfg = MAIL_OAUTH_PROVIDERS[input.provider];
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: input.scope,
    state: input.state,
    // OpenID requires a nonce; the state is already single-use and random.
    nonce: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: 'S256',
  });
  if (input.loginHint) params.set('login_hint', input.loginHint);
  return `${cfg.authorizeUrl}?${params.toString()}`;
}

export interface MailOAuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string | null;
}

export class MailOAuthEmailMissingError extends Error {}

function credentials(provider: MailOAuthProvider, env: Record<string, string | undefined>): { id: string; secret: string } {
  const cfg = MAIL_OAUTH_PROVIDERS[provider];
  const id = env[cfg.clientIdEnv];
  const secret = env[cfg.clientSecretEnv];
  if (!id || !secret) throw new Error(`${cfg.clientIdEnv} or ${cfg.clientSecretEnv} is not configured`);
  return { id, secret };
}

export function mailOAuthClientId(provider: MailOAuthProvider, env: Record<string, string | undefined> = process.env): string | null {
  return env[MAIL_OAUTH_PROVIDERS[provider].clientIdEnv] || null;
}

async function tokenRequest(
  provider: MailOAuthProvider,
  body: Record<string, string>,
  fetchImpl: typeof fetch,
  env: Record<string, string | undefined>,
): Promise<Response> {
  const { id, secret } = credentials(provider, env);
  return await fetchImpl(MAIL_OAUTH_PROVIDERS[provider].tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`,
    },
    body: new URLSearchParams(body).toString(),
    cache: 'no-store',
  });
}

/** Exchange the authorization code (with its PKCE verifier) for tokens and the address. */
export async function exchangeMailOAuthCode(input: {
  provider: MailOAuthProvider;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}): Promise<MailOAuthTokens & { email: string }> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const env = input.env ?? process.env;
  const resp = await tokenRequest(input.provider, {
    grant_type: 'authorization_code',
    code: input.code,
    redirect_uri: input.redirectUri,
    code_verifier: input.codeVerifier,
  }, fetchImpl, env);
  if (!resp.ok) {
    let error = `${resp.status}`;
    try {
      error = ((await resp.json()) as { error?: string }).error ?? error;
    } catch { /* non-JSON */ }
    throw new Error(`token exchange failed: ${error}`);
  }
  const json = (await resp.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string };
  if (!json.access_token || !json.refresh_token) throw new Error('token exchange returned no tokens');

  const info = await fetchImpl(MAIL_OAUTH_PROVIDERS[input.provider].userinfoUrl, {
    headers: { Authorization: `Bearer ${json.access_token}` },
    cache: 'no-store',
  });
  const claims = info.ok ? ((await info.json()) as { email?: string; email_verified?: boolean }) : {};
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  if (!email || !email.includes('@')) throw new MailOAuthEmailMissingError('no email claim');

  return {
    email,
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresIn: json.expires_in ?? 3600,
    scope: json.scope ?? null,
  };
}

export class MailOAuthRevokedError extends Error {}

/** Refresh an access token. Throws MailOAuthRevokedError when the grant is gone. */
export async function refreshMailOAuthToken(input: {
  provider: MailOAuthProvider;
  refreshToken: string;
  redirectUri?: string;
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
}): Promise<{ accessToken: string; refreshToken: string | null; expiresIn: number }> {
  const resp = await tokenRequest(input.provider, {
    grant_type: 'refresh_token',
    refresh_token: input.refreshToken,
    redirect_uri: input.redirectUri ?? mailOAuthRedirectUri(),
  }, input.fetchImpl ?? fetch, input.env ?? process.env);
  if (!resp.ok) {
    let error: string | undefined;
    try {
      error = ((await resp.json()) as { error?: string }).error;
    } catch { /* non-JSON */ }
    if (error === 'invalid_grant' || error === 'invalid_token' || resp.status === 401) {
      throw new MailOAuthRevokedError(error ?? 'revoked');
    }
    throw new Error(`token refresh failed: ${error ?? resp.status}`);
  }
  const json = (await resp.json()) as { access_token: string; refresh_token?: string; expires_in?: number };
  return { accessToken: json.access_token, refreshToken: json.refresh_token ?? null, expiresIn: json.expires_in ?? 3600 };
}

/** The token columns freshYahooAccessToken reads. */
export interface YahooTokenRow {
  imap_host: string | null;
  oauth_access_token: string | null;
  oauth_refresh_token: string | null;
  oauth_token_expires_at: string | null;
}

/**
 * A usable access token for a Yahoo/AOL OAuth row, refreshed when less than
 * five minutes are left. Same contract as freshZohoAccessToken: `patch` holds
 * the encrypted columns to persist, or null when nothing was refreshed.
 *
 * @throws MailOAuthRevokedError when the provider refused the refresh token.
 */
export async function freshYahooAccessToken(
  row: YahooTokenRow,
  fetchImpl: typeof fetch = fetch,
  now: number = Date.now(),
  env: Record<string, string | undefined> = process.env,
): Promise<{
  accessToken: string;
  patch: { oauth_access_token: string; oauth_token_expires_at: string; oauth_refresh_token?: string } | null;
}> {
  const expiresAt = row.oauth_token_expires_at ? Date.parse(row.oauth_token_expires_at) : NaN;
  if (row.oauth_access_token && Number.isFinite(expiresAt) && expiresAt - now > 5 * 60_000) {
    return { accessToken: decryptToken(row.oauth_access_token), patch: null };
  }
  const provider = mailOAuthProviderForHost(row.imap_host);
  if (!provider || !row.oauth_refresh_token) throw new MailOAuthRevokedError('not a Yahoo/AOL OAuth inbox');
  const fresh = await refreshMailOAuthToken({
    provider,
    refreshToken: decryptToken(row.oauth_refresh_token),
    fetchImpl,
    env,
  });
  const patch: { oauth_access_token: string; oauth_token_expires_at: string; oauth_refresh_token?: string } = {
    oauth_access_token: encryptToken(fresh.accessToken),
    oauth_token_expires_at: new Date(now + fresh.expiresIn * 1000).toISOString(),
  };
  if (fresh.refreshToken) patch.oauth_refresh_token = encryptToken(fresh.refreshToken);
  return { accessToken: fresh.accessToken, patch };
}
