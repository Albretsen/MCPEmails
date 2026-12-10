import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  buildMailOAuthAuthorizeUrl,
  exchangeMailOAuthCode,
  isYahooOAuthRow,
  freshYahooAccessToken,
  mailOAuthEnabled,
  mailOAuthProviderForHost,
  mailOAuthScopes,
  MailOAuthEmailMissingError,
  MailOAuthRevokedError,
  pkceChallenge,
  pkceVerifierForState,
  refreshMailOAuthToken,
} from './mail-oauth.ts';

const ENV = { YAHOO_CLIENT_ID: 'cid', YAHOO_CLIENT_SECRET: 'secret' };

test('the flag is off unless set to the string true', () => {
  assert.equal(mailOAuthEnabled({}), false);
  assert.equal(mailOAuthEnabled({ NEXT_PUBLIC_YAHOO_OAUTH_ENABLED: '1' }), false);
  assert.equal(mailOAuthEnabled({ NEXT_PUBLIC_YAHOO_OAUTH_ENABLED: 'true' }), true);
});

test('scopes default to mail read/write and can be narrowed for a pre-approval test', () => {
  assert.equal(mailOAuthScopes({}), 'openid email mail-r mail-w');
  assert.equal(mailOAuthScopes({ MAIL_OAUTH_SCOPES: 'openid email' }), 'openid email');
});

test('a Yahoo OAuth row is a Yahoo/AOL imap row with a refresh token and no password', () => {
  const y = { provider: 'imap', imap_host: 'imap.mail.yahoo.com' };
  assert.equal(isYahooOAuthRow({ ...y, imap_password: null, oauth_refresh_token: 'x' }), true);
  assert.equal(isYahooOAuthRow({ ...y, imap_host: 'imap.aol.com', imap_password: null, oauth_refresh_token: 'x' }), true);
  assert.equal(isYahooOAuthRow({ ...y, imap_password: 'enc', oauth_refresh_token: null }), false);
  assert.equal(isYahooOAuthRow({ ...y, provider: 'outlook', imap_password: null, oauth_refresh_token: 'x' }), false);
  assert.equal(isYahooOAuthRow({ provider: 'imap', imap_host: 'imap.zoho.eu', imap_password: null, oauth_refresh_token: 'x' }), false);
  assert.equal(mailOAuthProviderForHost('imap.mail.yahoo.com'), 'yahoo');
  assert.equal(mailOAuthProviderForHost('smtp.aol.com'), 'aol');
  assert.equal(mailOAuthProviderForHost('imap.gmx.net'), null);
});

test('the PKCE verifier is stable per state, secret-keyed, and the challenge is S256 of it', () => {
  const v1 = pkceVerifierForState('state-a', 'k1');
  assert.equal(v1, pkceVerifierForState('state-a', 'k1'));
  assert.notEqual(v1, pkceVerifierForState('state-b', 'k1'));
  assert.notEqual(v1, pkceVerifierForState('state-a', 'k2'));
  assert.match(v1, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(pkceChallenge(v1), createHash('sha256').update(v1).digest('base64url'));
});

test('the authorize URL carries PKCE, state, nonce and the requested scope', () => {
  const url = new URL(buildMailOAuthAuthorizeUrl({
    provider: 'yahoo', clientId: 'cid', redirectUri: 'https://mcpemails.com/auth/mail-oauth/callback',
    state: 'st', codeChallenge: 'ch', scope: 'openid email mail-r mail-w', loginHint: 'me@yahoo.com',
  }));
  assert.equal(url.origin + url.pathname, 'https://api.login.yahoo.com/oauth2/request_auth');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('code_challenge'), 'ch');
  assert.equal(url.searchParams.get('nonce'), 'st');
  assert.equal(url.searchParams.get('scope'), 'openid email mail-r mail-w');
  assert.equal(url.searchParams.get('login_hint'), 'me@yahoo.com');
});

test('the code exchange sends Basic auth and the verifier, then reads the address from userinfo', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fake = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.endsWith('/get_token')) {
      return Response.json({ access_token: 'at', refresh_token: 'rt', expires_in: 3600, scope: 'openid email mail-r' });
    }
    return Response.json({ email: 'Me@Yahoo.com', email_verified: true });
  }) as unknown as typeof fetch;
  const out = await exchangeMailOAuthCode({ provider: 'yahoo', code: 'c', redirectUri: 'r', codeVerifier: 'v', fetchImpl: fake, env: ENV });
  assert.deepEqual(out, { email: 'me@yahoo.com', accessToken: 'at', refreshToken: 'rt', expiresIn: 3600, scope: 'openid email mail-r' });
  assert.equal((calls[0].init?.headers as Record<string, string>).Authorization, `Basic ${Buffer.from('cid:secret').toString('base64')}`);
  const body = new URLSearchParams(String(calls[0].init?.body));
  assert.equal(body.get('code_verifier'), 'v');
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(calls[1].url, 'https://api.login.yahoo.com/openid/v1/userinfo');
});

test('no email claim is refused, not saved under a non-address', async () => {
  const fake = (async (url: string) =>
    url.endsWith('/get_token') ? Response.json({ access_token: 'at', refresh_token: 'rt' }) : Response.json({})) as unknown as typeof fetch;
  await assert.rejects(
    exchangeMailOAuthCode({ provider: 'yahoo', code: 'c', redirectUri: 'r', codeVerifier: 'v', fetchImpl: fake, env: ENV }),
    MailOAuthEmailMissingError,
  );
});

test('a refresh refused with invalid_grant is reported as revoked', async () => {
  const fake = (async () => Response.json({ error: 'invalid_grant' }, { status: 400 })) as unknown as typeof fetch;
  await assert.rejects(
    refreshMailOAuthToken({ provider: 'yahoo', refreshToken: 'rt', redirectUri: 'r', fetchImpl: fake, env: ENV }),
    MailOAuthRevokedError,
  );
});

test('freshYahooAccessToken refreshes an expiring token and returns the patch to persist', async () => {
  process.env.ENCRYPTION_KEY ??= 'a'.repeat(64);
  const { encryptToken, decryptToken } = await import('@/lib/crypto');
  const now = Date.parse('2026-12-10T12:00:00Z');
  let body = '';
  const fake = (async (_url: string, init: RequestInit) => {
    body = String(init.body);
    return Response.json({ access_token: 'new-access', expires_in: 3600 });
  }) as unknown as typeof fetch;
  const out = await freshYahooAccessToken({
    imap_host: 'imap.mail.yahoo.com',
    oauth_access_token: encryptToken('old-access'),
    oauth_refresh_token: encryptToken('refresh-1'),
    oauth_token_expires_at: new Date(now + 60_000).toISOString(),
  }, fake, now, ENV);
  assert.equal(out.accessToken, 'new-access');
  assert.match(body, /refresh_token=refresh-1/);
  assert.ok(out.patch);
  assert.equal(decryptToken(out.patch.oauth_access_token), 'new-access');
  assert.equal(out.patch.oauth_token_expires_at, new Date(now + 3_600_000).toISOString());
  assert.equal(out.patch.oauth_refresh_token, undefined);
});
