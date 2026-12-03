/**
 * Network half of "Sign in with Zoho": code exchange, account lookup, token
 * refresh for the connection check. The decisions live in zoho-oauth.ts.
 *
 * Tokens are never logged. Zoho answers some token errors with HTTP 200 and an
 * `error` field, so the body is read before the status is trusted.
 */

import { encryptToken, decryptToken } from '@/lib/crypto';
import { selectZohoMailbox, zohoDataCenterForImapHost, type ZohoAccountRecord, type ZohoDataCenter, type ZohoMailbox } from '@/lib/email-providers/zoho-oauth';

export interface ZohoTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  /** As Zoho reports it, else null. */
  scope: string | null;
}

/** Zoho refused the sign-in for a reason a retry of the same grant will not fix. */
export class ZohoAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZohoAuthError';
  }
}

function credentials(): { clientId: string; clientSecret: string } {
  const clientId = process.env.ZOHO_CLIENT_ID?.trim();
  const clientSecret = process.env.ZOHO_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new Error('ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET must be set.');
  return { clientId, clientSecret };
}

type TokenBody = { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; scope?: unknown; error?: unknown };

async function tokenRequest(dataCenter: ZohoDataCenter, params: Record<string, string>, fetchImpl: typeof fetch): Promise<TokenBody> {
  const response = await fetchImpl(`${dataCenter.accounts}/oauth/v2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const body = (await response.json().catch(() => ({}))) as TokenBody;
  if (typeof body.error === 'string') {
    if (body.error === 'invalid_code' || body.error === 'invalid_grant') throw new ZohoAuthError(`Zoho token request refused: ${body.error}`);
    throw new Error(`Zoho token request failed: ${body.error}`);
  }
  if (!response.ok) throw new Error(`Zoho token request failed: HTTP ${response.status}`);
  if (typeof body.access_token !== 'string' || !body.access_token) throw new Error('Zoho token response had no access_token');
  return body;
}

/**
 * Redeem an authorization code at the person's own data center. The code
 * lives two minutes (using-oauth-2.html), so this runs before anything slow.
 */
export async function exchangeZohoCode(
  code: string,
  redirectUri: string,
  dataCenter: ZohoDataCenter,
  fetchImpl: typeof fetch = fetch,
): Promise<ZohoTokens> {
  const { clientId, clientSecret } = credentials();
  const body = await tokenRequest(dataCenter, {
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
  }, fetchImpl);
  if (typeof body.refresh_token !== 'string' || !body.refresh_token) {
    // access_type=offline and prompt=consent are always sent, so this means
    // Zoho changed behaviour; refuse rather than save an inbox that dies in an hour.
    throw new Error('Zoho token exchange returned no refresh_token');
  }
  return {
    accessToken: body.access_token as string,
    refreshToken: body.refresh_token,
    expiresIn: typeof body.expires_in === 'number' && body.expires_in > 0 ? body.expires_in : 3600,
    scope: typeof body.scope === 'string' ? body.scope : null,
  };
}

/**
 * The signed-in person's own mailbox, from the REST account list. Null when
 * the Zoho account has no Zoho Mail mailbox: an empty list, no ZOHO_ACCOUNT,
 * or HTTP 500, which is what mail.zoho.<tld>/api/accounts answers for an
 * account that never set up Zoho Mail (staging test, 2026-12-03; the web app
 * sends that person to /createMailAccount). A 401 is a token problem, and any
 * other failure is thrown as it is.
 */
export async function fetchZohoMailbox(
  accessToken: string,
  dataCenter: ZohoDataCenter,
  fetchImpl: typeof fetch = fetch,
): Promise<ZohoMailbox | null> {
  const response = await fetchImpl(`${dataCenter.mailApi}/api/accounts`, {
    headers: { Authorization: `Zoho-oauthtoken ${accessToken}`, Accept: 'application/json' },
  });
  if (response.status === 401) throw new ZohoAuthError('Zoho Mail refused the new access token');
  if (response.status === 500) {
    console.warn('[zoho] account lookup answered HTTP 500: no Zoho Mail mailbox on this account');
    return null;
  }
  if (!response.ok) throw new Error(`Zoho account lookup failed: HTTP ${response.status}`);
  const body = (await response.json().catch(() => ({}))) as { data?: unknown };
  return selectZohoMailbox(Array.isArray(body.data) ? (body.data as ZohoAccountRecord[]) : []);
}

interface ZohoTokenRow {
  id: string;
  imap_host: string | null;
  oauth_access_token: string | null;
  oauth_refresh_token: string | null;
  oauth_token_expires_at: string | null;
}

/**
 * A usable access token for a Zoho OAuth inbox, refreshed at the inbox's data
 * center when it expires within five minutes. Returns the patch to persist
 * when it refreshed (Zoho does not rotate refresh tokens, so only the access
 * token changes). Throws ZohoAuthError when the grant is gone.
 */
export async function freshZohoAccessToken(
  row: ZohoTokenRow,
  fetchImpl: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<{ accessToken: string; patch: { oauth_access_token: string; oauth_token_expires_at: string } | null }> {
  const expiresAt = row.oauth_token_expires_at ? Date.parse(row.oauth_token_expires_at) : NaN;
  if (row.oauth_access_token && Number.isFinite(expiresAt) && expiresAt - now > 5 * 60_000) {
    return { accessToken: decryptToken(row.oauth_access_token), patch: null };
  }
  const dataCenter = zohoDataCenterForImapHost(row.imap_host);
  if (!dataCenter || !row.oauth_refresh_token) throw new ZohoAuthError('Not a Zoho OAuth inbox');
  const { clientId, clientSecret } = credentials();
  const body = await tokenRequest(dataCenter, {
    grant_type: 'refresh_token',
    refresh_token: decryptToken(row.oauth_refresh_token),
    client_id: clientId,
    client_secret: clientSecret,
  }, fetchImpl);
  const expiresIn = typeof body.expires_in === 'number' && body.expires_in > 0 ? body.expires_in : 3600;
  return {
    accessToken: body.access_token as string,
    patch: {
      oauth_access_token: encryptToken(body.access_token as string),
      oauth_token_expires_at: new Date(now + expiresIn * 1000).toISOString(),
    },
  };
}
