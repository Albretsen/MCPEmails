import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

process.env.ENCRYPTION_KEY ??= 'a'.repeat(64);

const {
  FASTMAIL_SCOPES,
  classifyFastmailAuthError,
  exchangeFastmailCode,
  fastmailAuthorizeUrl,
  fastmailOAuthConfigured,
  fastmailPkceChallenge,
  fastmailPkceVerifier,
  fetchFastmailAddress,
  isFastmailOAuthRow,
  refreshFastmailUnderLease,
  FastmailAuthError,
} = await import('./fastmail-oauth.ts');

test('configured only with a client id', () => {
  assert.equal(fastmailOAuthConfigured({}), false);
  assert.equal(fastmailOAuthConfigured({ FASTMAIL_CLIENT_ID: '  ' }), false);
  assert.equal(fastmailOAuthConfigured({ FASTMAIL_CLIENT_ID: 'cb5641ac' }), true);
});

test('PKCE verifier: stable per state, 43 unreserved chars, key-bound', () => {
  const v = fastmailPkceVerifier('state-1', 'k1');
  assert.equal(v, fastmailPkceVerifier('state-1', 'k1'));
  assert.notEqual(v, fastmailPkceVerifier('state-2', 'k1'));
  assert.notEqual(v, fastmailPkceVerifier('state-1', 'k2'));
  assert.match(v, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(fastmailPkceChallenge(v), createHash('sha256').update(v).digest('base64url'));
  assert.throws(() => fastmailPkceVerifier('s', ''));
});

test('authorize URL carries every required parameter', () => {
  const url = new URL(fastmailAuthorizeUrl({ clientId: 'cb5641ac', redirectUri: 'https://x.test/auth/fastmail/callback', state: 'st', verifier: 'v'.repeat(43) }));
  assert.equal(url.origin + url.pathname, 'https://api.fastmail.com/oauth/authorize');
  assert.equal(url.searchParams.get('client_id'), 'cb5641ac');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('code_challenge'), fastmailPkceChallenge('v'.repeat(43)));
  assert.equal(url.searchParams.get('state'), 'st');
  assert.equal(url.searchParams.get('scope'), FASTMAIL_SCOPES.join(' '));
  // Fastmail registered exactly this one scope on our client (2026-12-11).
  assert.deepEqual([...FASTMAIL_SCOPES], ['urn:ietf:params:oauth:scope:mail']);
  assert.equal(url.searchParams.get('scope'), 'urn:ietf:params:oauth:scope:mail');
});

test('callback errors', () => {
  assert.equal(classifyFastmailAuthError(null), null);
  assert.equal(classifyFastmailAuthError('access_denied'), 'fastmail_cancelled');
  assert.equal(classifyFastmailAuthError('invalid_scope'), 'oauth_error');
});

test('code exchange sends PKCE and requires a refresh token', async () => {
  let sent = '';
  const ok = (async (_u: string, init: RequestInit) => {
    sent = String(init.body);
    return new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_in: 1800, scope: 's' }), { status: 200 });
  }) as unknown as typeof fetch;
  const t = await exchangeFastmailCode({ clientId: 'c', code: 'k', redirectUri: 'https://x', verifier: 'v' }, ok);
  assert.deepEqual(t, { accessToken: 'a', refreshToken: 'r', expiresIn: 1800, scope: 's' });
  const p = new URLSearchParams(sent);
  assert.equal(p.get('grant_type'), 'authorization_code');
  assert.equal(p.get('code_verifier'), 'v');
  assert.equal(p.get('client_secret'), null);
  const noRefresh = (async () => new Response(JSON.stringify({ access_token: 'a' }), { status: 200 })) as unknown as typeof fetch;
  await assert.rejects(exchangeFastmailCode({ clientId: 'c', code: 'k', redirectUri: 'x', verifier: 'v' }, noRefresh));
});

test('address comes from the JMAP session username', async () => {
  const f = (async () => new Response(JSON.stringify({ username: 'Me@Fastmail.com' }), { status: 200 })) as unknown as typeof fetch;
  assert.equal(await fetchFastmailAddress('t', f), 'me@fastmail.com');
  const bad = (async () => new Response(JSON.stringify({ username: 'nope' }), { status: 200 })) as unknown as typeof fetch;
  assert.equal(await fetchFastmailAddress('t', bad), null);
});

test('row detection matches the MCP server twin', () => {
  const row = { provider: 'imap', imap_host: 'imap.fastmail.com', imap_password: null, oauth_refresh_token: 'x' };
  assert.equal(isFastmailOAuthRow(row), true);
  assert.equal(isFastmailOAuthRow({ ...row, imap_password: 'pw' }), false);
  assert.equal(isFastmailOAuthRow({ ...row, imap_host: 'imap.zoho.eu' }), false);
});

test('lease refresh: two concurrent callers, one Fastmail call, both get the new token', async () => {
  let clock = 1_000_000;
  const db = { oauth_access_token: 'access-0', oauth_refresh_token: 'refresh-0', oauth_token_expires_at: new Date(clock).toISOString(), lock: null as string | null };
  let calls = 0;
  let current = 'refresh-0';
  let revoked = false;
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    calls++;
    await new Promise((r) => setTimeout(r, 5));
    const rt = new URLSearchParams(String(init.body)).get('refresh_token');
    if (revoked || rt !== current) {
      revoked = true;
      return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
    }
    current = `refresh-${calls}`;
    return new Response(JSON.stringify({ access_token: `access-${calls}`, refresh_token: current, expires_in: 3600 }), { status: 200 });
  }) as unknown as typeof fetch;
  const store = {
    reload: async () => ({ oauth_access_token: db.oauth_access_token, oauth_refresh_token: db.oauth_refresh_token, oauth_token_expires_at: db.oauth_token_expires_at }),
    claim: async (expected: string, until: string, now: string) => {
      if (db.oauth_refresh_token !== expected || (db.lock && db.lock >= now)) return false;
      db.lock = until;
      return true;
    },
    commit: async (expected: string, patch: { oauth_access_token: string; oauth_refresh_token: string; oauth_token_expires_at: string }) => {
      if (db.oauth_refresh_token !== expected) return false;
      Object.assign(db, patch);
      db.lock = null;
      return true;
    },
    release: async () => { db.lock = null; },
  };
  const deps = {
    clientId: 'cb5641ac', store, fetchImpl,
    decrypt: (c: string) => c, encrypt: (p: string) => p,
    now: () => clock,
    sleep: async (ms: number) => { clock += ms; await new Promise((r) => setTimeout(r, 1)); },
  };
  const [a, b] = await Promise.all([refreshFastmailUnderLease(deps), refreshFastmailUnderLease(deps)]);
  assert.equal(calls, 1);
  assert.equal(revoked, false);
  assert.equal(a, 'access-1');
  assert.equal(b, 'access-1');
  assert.equal(db.oauth_refresh_token, 'refresh-1');
  // A revoked grant is permanent.
  revoked = true;
  db.oauth_token_expires_at = new Date(clock).toISOString();
  await assert.rejects(refreshFastmailUnderLease(deps), (e: unknown) => e instanceof FastmailAuthError && e.permanent === true);
  assert.equal(db.lock, null);
});
