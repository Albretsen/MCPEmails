import { createHash, createHmac } from 'crypto';

/**
 * "Sign in with Fastmail" (Fastmail OAuth), web half.
 *
 * Design, verified 2026-12-09:
 *
 *  - Reading, organising and sending stay IMAP and SMTP, signed in with SASL
 *    XOAUTH2. imap.fastmail.com:993 and smtp.fastmail.com:465 both advertise
 *    XOAUTH2 and OAUTHBEARER, and Fastmail confirmed OAuth over IMAP and SMTP
 *    is supported for our client (2026-12-11). Every existing IMAP/SMTP path
 *    in the MCP server serves these inboxes unchanged. Stored as provider
 *    'imap', service 'fastmail', no password, like Sign in with Zoho.
 *  - ONE scope, urn:ietf:params:oauth:scope:mail, which Fastmail registered on
 *    client cb5641ac: mail and submission over any protocol, plus JMAP core,
 *    which the callback uses to read the account's address from the JMAP
 *    session object. Fastmail asked us to use this scope and nothing else.
 *  - Fastmail is a public client (client id cb5641ac, registered 2026-12-09):
 *    PKCE S256, no client secret. The PKCE verifier is not stored: it is an
 *    HMAC of the single-use state under ENCRYPTION_KEY, so only this server
 *    can recompute it, and the state row already binds the browser and user.
 *  - Refresh tokens ROTATE, and replaying an old one revokes the grant. Every
 *    refresh therefore goes through the row lease in
 *    supabase/functions/mcp-server/fastmail-oauth.ts; refreshFastmailUnderLease
 *    below is the same protocol for the dashboard's connection check.
 *
 * Endpoints: https://www.fastmail.com/dev/#oauth-at-fastmail
 */

export const FASTMAIL_AUTHORIZE_URL = 'https://api.fastmail.com/oauth/authorize';
export const FASTMAIL_TOKEN_URL = 'https://api.fastmail.com/oauth/refresh';
export const FASTMAIL_JMAP_SESSION_URL = 'https://api.fastmail.com/jmap/session';
export const FASTMAIL_IMAP_HOST = 'imap.fastmail.com';
export const FASTMAIL_SMTP_HOST = 'smtp.fastmail.com';

/** Scopes requested at sign-in, space separated on the wire. */
export const FASTMAIL_SCOPES = ['urn:ietf:params:oauth:scope:mail'] as const;

/** The client id, or null while unset (the routes 404 and the button hides). */
export function fastmailClientId(env: Record<string, string | undefined> = process.env): string | null {
  const id = env.FASTMAIL_CLIENT_ID?.trim();
  return id ? id : null;
}

export function fastmailOAuthConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return fastmailClientId(env) !== null;
}

function base64url(buf: Buffer): string {
  return buf.toString('base64url');
}

/** The PKCE verifier for a state: 43 base64url chars, recomputable only here. */
export function fastmailPkceVerifier(state: string, key: string = process.env.ENCRYPTION_KEY ?? ''): string {
  if (!key) throw new Error('ENCRYPTION_KEY is not configured');
  return base64url(createHmac('sha256', key).update(`fastmail-pkce:${state}`).digest());
}

export function fastmailPkceChallenge(verifier: string): string {
  return base64url(createHash('sha256').update(verifier).digest());
}

export function fastmailAuthorizeUrl(input: { clientId: string; redirectUri: string; state: string; verifier: string }): string {
  const url = new URL(FASTMAIL_AUTHORIZE_URL);
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', FASTMAIL_SCOPES.join(' '));
  url.searchParams.set('code_challenge', fastmailPkceChallenge(input.verifier));
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', input.state);
  return url.toString();
}

export type FastmailCallbackError = 'fastmail_cancelled' | 'oauth_error';

/** Fastmail's `error` on the callback: access_denied is the person saying no. */
export function classifyFastmailAuthError(error: string | null): FastmailCallbackError | null {
  if (!error) return null;
  return error === 'access_denied' ? 'fastmail_cancelled' : 'oauth_error';
}

export class FastmailAuthError extends Error {
  /** True when the grant is gone and the person must sign in again. */
  readonly permanent: boolean;
  constructor(message: string, permanent: boolean) {
    super(message);
    this.name = 'FastmailAuthError';
    this.permanent = permanent;
  }
}

export interface FastmailTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  scope: string | null;
}

async function tokenRequest(params: Record<string, string>, fetchImpl: typeof fetch): Promise<FastmailTokens> {
  const resp = await fetchImpl(FASTMAIL_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
    body: new URLSearchParams(params).toString(),
  });
  let body: Record<string, unknown> = {};
  try {
    body = await resp.json();
  } catch { /* not JSON */ }
  const error = typeof body.error === 'string' ? body.error : null;
  if (error) {
    // Never echo a token; error codes and descriptions are Fastmail's own text.
    const detail = typeof body.error_description === 'string' ? `${error}: ${body.error_description}` : error;
    const permanent = error === 'invalid_grant' ? body.temporary !== true : error === 'invalid_client';
    throw new FastmailAuthError(`Fastmail token request failed (${detail})`, permanent);
  }
  const accessToken = typeof body.access_token === 'string' ? body.access_token : '';
  const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token : '';
  if (!resp.ok || !accessToken || !refreshToken) {
    throw new FastmailAuthError(`Fastmail token request failed (HTTP ${resp.status})`, false);
  }
  return {
    accessToken,
    refreshToken,
    expiresIn: typeof body.expires_in === 'number' && body.expires_in > 0 ? body.expires_in : 3600,
    scope: typeof body.scope === 'string' ? body.scope : null,
  };
}

export async function exchangeFastmailCode(
  input: { clientId: string; code: string; redirectUri: string; verifier: string },
  fetchImpl: typeof fetch = fetch,
): Promise<FastmailTokens> {
  return await tokenRequest(
    {
      client_id: input.clientId,
      redirect_uri: input.redirectUri,
      grant_type: 'authorization_code',
      code: input.code,
      code_verifier: input.verifier,
    },
    fetchImpl,
  );
}

/** The signed-in account's address, from the JMAP session object's `username`. */
export async function fetchFastmailAddress(accessToken: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const resp = await fetchImpl(FASTMAIL_JMAP_SESSION_URL, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  });
  if (!resp.ok) throw new FastmailAuthError(`Fastmail session lookup failed (HTTP ${resp.status})`, resp.status === 401);
  const body = (await resp.json().catch(() => ({}))) as { username?: unknown };
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  return /^[^\s@]+@[^\s@]+$/.test(username) ? username : null;
}

/** Is this row a Fastmail inbox that signs in with OAuth? (mcp-server twin: isFastmailOAuthInbox) */
export function isFastmailOAuthRow(row: {
  provider: string;
  imap_host: string | null;
  imap_password: string | null;
  oauth_refresh_token: string | null;
}): boolean {
  return row.provider === 'imap' &&
    !row.imap_password &&
    !!row.oauth_refresh_token &&
    (row.imap_host ?? '').trim().toLowerCase() === FASTMAIL_IMAP_HOST;
}

// ─── Refresh under the row lease (same protocol as mcp-server) ───────────────

export interface FastmailLeaseStore {
  reload(): Promise<{ oauth_access_token: string | null; oauth_refresh_token: string | null; oauth_token_expires_at: string | null } | null>;
  claim(expectedRefreshCipher: string, untilIso: string, nowIso: string): Promise<boolean>;
  commit(expectedRefreshCipher: string, patch: { oauth_access_token: string; oauth_refresh_token: string; oauth_token_expires_at: string }): Promise<boolean>;
  release(expectedRefreshCipher: string): Promise<void>;
}

const LEASE_MS = 30_000;
const THRESHOLD_MS = 5 * 60_000;

/**
 * A usable access token. Returns the stored one when it is fresh; otherwise
 * refreshes only if this caller wins the lease, and otherwise waits briefly for
 * the winner. Throws FastmailAuthError (permanent) when the grant is gone.
 */
export async function refreshFastmailUnderLease(input: {
  clientId: string;
  store: FastmailLeaseStore;
  decrypt: (c: string) => string;
  encrypt: (p: string) => string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<string> {
  const now = input.now ?? Date.now;
  const sleep = input.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const fresh = (t: { oauth_access_token: string | null; oauth_token_expires_at: string | null }, margin: number) => {
    const exp = t.oauth_token_expires_at ? Date.parse(t.oauth_token_expires_at) : NaN;
    return !!t.oauth_access_token && Number.isFinite(exp) && exp - now() > margin;
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const stored = await input.store.reload();
    if (!stored?.oauth_refresh_token) throw new FastmailAuthError('No refresh token', true);
    if (fresh(stored, THRESHOLD_MS)) return input.decrypt(stored.oauth_access_token!);
    const expected = stored.oauth_refresh_token;
    const t = now();
    if (await input.store.claim(expected, new Date(t + LEASE_MS).toISOString(), new Date(t).toISOString())) {
      let tokens: FastmailTokens;
      try {
        tokens = await tokenRequest(
          { client_id: input.clientId, grant_type: 'refresh_token', refresh_token: input.decrypt(expected) },
          input.fetchImpl ?? fetch,
        );
      } catch (err) {
        await input.store.release(expected).catch(() => {});
        throw err;
      }
      await input.store.commit(expected, {
        oauth_access_token: input.encrypt(tokens.accessToken),
        oauth_refresh_token: input.encrypt(tokens.refreshToken),
        oauth_token_expires_at: new Date(now() + tokens.expiresIn * 1000).toISOString(),
      });
      return tokens.accessToken;
    }
    const deadline = now() + 15_000;
    while (now() < deadline) {
      await sleep(400);
      const latest = await input.store.reload();
      if (latest && latest.oauth_refresh_token !== expected && fresh(latest, 0)) {
        return input.decrypt(latest.oauth_access_token!);
      }
    }
  }
  throw new FastmailAuthError('Fastmail token refresh is busy', false);
}
