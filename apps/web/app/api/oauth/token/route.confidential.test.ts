// ---------------------------------------------------------------------------
// POST /api/oauth/token for CONFIDENTIAL clients (client_id + client_secret).
//
// Slack, the M365 Agent Store and Copilot Studio are registered on
// /admin/oauth-clients with a secret. These tests pin: client_secret_basic and
// client_secret_post both work; a wrong, missing or revoked secret is a 401
// invalid_client that consumes nothing; PKCE is optional only for a
// confidential client; refresh rotation needs the secret too. Public clients
// are covered in route.test.ts and must not change.
//
// Run: node --test --experimental-strip-types --experimental-test-module-mocks \
//        --import ./scripts/register-ts-alias.mjs app/api/oauth/token/route.confidential.test.ts
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock, beforeEach } from 'node:test';

import { FakeSupabase } from '@/lib/billing/fake-supabase';
import { computeS256Challenge, sha256hex } from '@/lib/oauth/crypto';
import { hashClientSecret } from '@/lib/oauth/client-secret';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

let db: FakeSupabase;

nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => db } });
nodeMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => false } });
nodeMock.module('@/lib/analytics/product-funnel', { namedExports: { recordProductFunnelEvent: async () => undefined } });
nodeMock.module('@/lib/api-keys/unique-name', {
  namedExports: {
    getActiveApiKeyNames: async () => [],
    disambiguateApiKeyName: (_names: string[], name: string) => name,
  },
});
nodeMock.module('next/server', { namedExports: { NextRequest: Request } });

const { POST } = (await import('./route.ts')) as unknown as { POST: (req: Request) => Promise<Response> };

const CONF = 'mcpc_testconfidential';
const PUB = 'dyn_testpublic';
const SECRET = 'mcps_the-right-secret-value';
const OLD_SECRET = 'mcps_an-old-revoked-secret';
const WS = 'ws-team';
const USER = 'user-1';
const REDIRECT = 'https://client.example.test/callback';
const VERIFIER = 'a-verifier-that-is-long-enough-for-pkce-0123456789abcdef';
const CODE = 'plain-auth-code';
const FUTURE = new Date(Date.now() + 10 * 60_000).toISOString();

type Row = Record<string, unknown>;

beforeEach(() => {
  db = new FakeSupabase();
  db.seed('oauth_clients', [
    { client_id: CONF, deactivated_at: null, client_type: 'confidential' },
    { client_id: PUB, deactivated_at: null, client_type: 'public' },
  ]);
  db.seed('oauth_client_secrets', [
    { client_id: CONF, secret_hash: hashClientSecret(SECRET), secret_prefix: 'mcps_the-ri', revoked_at: null },
    { client_id: CONF, secret_hash: hashClientSecret(OLD_SECRET), secret_prefix: 'mcps_an-old', revoked_at: FUTURE },
  ]);
  db.seed('workspaces', [{ id: WS, deleted_at: null }]);
  db.seed('workspace_members', [{ workspace_id: WS, user_id: USER, role: 'owner' }]);
});

function seedCode(clientId: string, { pkce }: { pkce: boolean }): void {
  db.seed('oauth_auth_codes', [{
    code_hash: sha256hex(CODE), client_id: clientId, workspace_id: WS, user_id: USER,
    client_name: 'Test Client', redirect_uri: REDIRECT,
    code_challenge: pkce ? computeS256Challenge(VERIFIER) : null,
    code_challenge_method: pkce ? 'S256' : null,
    scopes: ['read:email', 'send:email'], inbox_ids: null, resource: null, expires_at: FUTURE,
  }]);
}

const basic = (id: string, secret: string) => `Basic ${Buffer.from(`${id}:${secret}`).toString('base64')}`;

function post(body: Record<string, string>, authorization?: string): Request {
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded' };
  if (authorization) headers.authorization = authorization;
  return new Request('https://mcpemails.test/api/oauth/token', {
    method: 'POST', headers, body: new URLSearchParams(body).toString(),
  });
}

const codeBody = (extra: Record<string, string> = {}) => ({
  grant_type: 'authorization_code', code: CODE, redirect_uri: REDIRECT, ...extra,
});

const liveKeys = () => db.table('api_keys').filter((r: Row) => r.deleted_at == null);
const liveChains = () => db.table('oauth_refresh_tokens').filter((r: Row) => r.revoked_at == null);

async function errorOf(res: Response): Promise<string> {
  return ((await res.json()) as { error: string }).error;
}

// ── authorization_code ─────────────────────────────────────────────────────

test('client_secret_basic: code without PKCE is redeemed', async () => {
  seedCode(CONF, { pkce: false });
  const res = await POST(post(codeBody(), basic(CONF, SECRET)));
  assert.equal(res.status, 200);
  const body = await res.json() as { access_token: string; refresh_token: string; scope: string };
  assert.match(body.access_token, /^mcpe_/);
  assert.match(body.refresh_token, /^mcpr_/);
  assert.equal(body.scope, 'read:email send:email');
  assert.equal(liveKeys().length, 1);
  assert.equal(liveChains().length, 1);
  assert.equal(liveChains()[0].client_id, CONF);
  assert.equal(db.table('oauth_auth_codes').length, 0);
});

test('client_secret_post: code without PKCE is redeemed', async () => {
  seedCode(CONF, { pkce: false });
  const res = await POST(post(codeBody({ client_id: CONF, client_secret: SECRET })));
  assert.equal(res.status, 200);
  assert.equal(liveKeys().length, 1);
});

test('confidential client with PKCE: verifier is still checked', async () => {
  seedCode(CONF, { pkce: true });
  const missing = await POST(post(codeBody(), basic(CONF, SECRET)));
  assert.equal(missing.status, 400);
  assert.equal(await errorOf(missing), 'invalid_request');
  const wrong = await POST(post(codeBody({ code_verifier: 'not-the-verifier-not-the-verifier-not-the-verifier' }), basic(CONF, SECRET)));
  assert.equal(await errorOf(wrong), 'invalid_grant');
  const ok = await POST(post(codeBody({ code_verifier: VERIFIER }), basic(CONF, SECRET)));
  assert.equal(ok.status, 200);
});

test('wrong secret (Basic): 401 invalid_client with a Basic challenge, code not consumed', async () => {
  seedCode(CONF, { pkce: false });
  const res = await POST(post(codeBody(), basic(CONF, 'mcps_wrong')));
  assert.equal(res.status, 401);
  assert.equal(await errorOf(res), 'invalid_client');
  assert.match(res.headers.get('www-authenticate') ?? '', /^Basic /);
  assert.equal(db.table('oauth_auth_codes').length, 1);
  assert.equal(db.table('api_keys').length, 0);
});

test('wrong secret (POST): 401 invalid_client', async () => {
  seedCode(CONF, { pkce: false });
  const res = await POST(post(codeBody({ client_id: CONF, client_secret: 'mcps_wrong' })));
  assert.equal(res.status, 401);
  assert.equal(await errorOf(res), 'invalid_client');
  assert.equal(db.table('api_keys').length, 0);
});

test('a revoked secret no longer authenticates', async () => {
  seedCode(CONF, { pkce: false });
  const res = await POST(post(codeBody(), basic(CONF, OLD_SECRET)));
  assert.equal(res.status, 401);
});

test('no secret at all: 401 invalid_client', async () => {
  seedCode(CONF, { pkce: true });
  const res = await POST(post(codeBody({ client_id: CONF, code_verifier: VERIFIER })));
  assert.equal(res.status, 401);
  assert.equal(await errorOf(res), 'invalid_client');
  assert.equal(db.table('oauth_auth_codes').length, 1);
});

test('two auth methods at once: 400 invalid_request', async () => {
  seedCode(CONF, { pkce: false });
  const res = await POST(post(codeBody({ client_secret: SECRET }), basic(CONF, SECRET)));
  assert.equal(res.status, 400);
  assert.equal(await errorOf(res), 'invalid_request');
});

test('another client\'s secret cannot authenticate as this client', async () => {
  seedCode(CONF, { pkce: false });
  db.seed('oauth_clients', [{ client_id: 'mcpc_other', deactivated_at: null, client_type: 'confidential' }]);
  db.seed('oauth_client_secrets', [{ client_id: 'mcpc_other', secret_hash: hashClientSecret('mcps_other'), secret_prefix: 'x', revoked_at: null }]);
  const res = await POST(post(codeBody(), basic(CONF, 'mcps_other')));
  assert.equal(res.status, 401);
});

// ── public clients are unchanged ────────────────────────────────────────────

test('public client: a missing PKCE verifier is still refused', async () => {
  seedCode(PUB, { pkce: true });
  const res = await POST(post(codeBody({ client_id: PUB })));
  assert.equal(res.status, 400);
  assert.equal(await errorOf(res), 'invalid_request');
  assert.equal(db.table('oauth_auth_codes').length, 1);
});

test('public client: a secret does not let it skip PKCE', async () => {
  seedCode(PUB, { pkce: true });
  const res = await POST(post(codeBody({ client_id: PUB, client_secret: 'anything' })));
  assert.equal(res.status, 400);
  assert.equal(await errorOf(res), 'invalid_request');
});

test('public client: a challenge-less code is refused even with a verifier', async () => {
  seedCode(PUB, { pkce: false });
  const res = await POST(post(codeBody({ client_id: PUB, code_verifier: VERIFIER })));
  assert.equal(res.status, 400);
  assert.equal(await errorOf(res), 'invalid_grant');
  assert.equal(db.table('api_keys').length, 0);
});

test('public client: Basic header secret is ignored, PKCE flow works (Gemini Enterprise)', async () => {
  seedCode(PUB, { pkce: true });
  const res = await POST(post(codeBody({ code_verifier: VERIFIER }), basic(PUB, 'ignored')));
  assert.equal(res.status, 200);
});

// ── refresh rotation ────────────────────────────────────────────────────────

test('refresh: rotates with the secret, old refresh token dies, secret is required', async () => {
  seedCode(CONF, { pkce: false });
  const first = await (await POST(post(codeBody(), basic(CONF, SECRET)))).json() as { refresh_token: string; access_token: string };

  // No secret: refused, chain untouched.
  const noAuth = await POST(post({ grant_type: 'refresh_token', client_id: CONF, refresh_token: first.refresh_token }));
  assert.equal(noAuth.status, 401);
  assert.equal(liveChains().length, 1);

  // Wrong secret: refused, chain untouched.
  const wrong = await POST(post({ grant_type: 'refresh_token', refresh_token: first.refresh_token }, basic(CONF, 'mcps_wrong')));
  assert.equal(wrong.status, 401);
  assert.equal(liveChains().length, 1);

  // client_secret_post rotates.
  const rotated = await POST(post({ grant_type: 'refresh_token', client_id: CONF, client_secret: SECRET, refresh_token: first.refresh_token }));
  assert.equal(rotated.status, 200);
  const second = await rotated.json() as { refresh_token: string; access_token: string };
  assert.notEqual(second.refresh_token, first.refresh_token);
  assert.notEqual(second.access_token, first.access_token);
  assert.equal(liveChains().length, 1, 'old refresh token revoked');
  assert.equal(liveChains()[0].refresh_hash, sha256hex(second.refresh_token));
  assert.equal(db.table('api_keys').length, 1, 'access token rotated in place');

  // The old refresh token cannot be replayed.
  const replay = await POST(post({ grant_type: 'refresh_token', refresh_token: first.refresh_token }, basic(CONF, SECRET)));
  assert.equal(replay.status, 400);
  assert.equal(await errorOf(replay), 'invalid_grant');

  // Basic rotates again.
  const again = await POST(post({ grant_type: 'refresh_token', refresh_token: second.refresh_token }, basic(CONF, SECRET)));
  assert.equal(again.status, 200);
});

test('deactivated confidential client: refused even with the right secret', async () => {
  seedCode(CONF, { pkce: false });
  db.table('oauth_clients')[0].deactivated_at = FUTURE;
  const res = await POST(post(codeBody(), basic(CONF, SECRET)));
  assert.equal(res.status, 400);
  assert.equal(await errorOf(res), 'invalid_client');
});
