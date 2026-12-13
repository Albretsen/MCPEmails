// ---------------------------------------------------------------------------
// /api/admin/oauth-clients: operators create confidential OAuth clients.
// Pins: only an admin gets through; the secret is returned once and only its
// hash is stored; redirect URIs must be https; rotation kills the old secret.
//
// Run: node --test --experimental-strip-types --experimental-test-module-mocks \
//        --import ./scripts/register-ts-alias.mjs app/api/admin/oauth-clients/route.test.ts
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock, beforeEach } from 'node:test';

import { FakeSupabase } from '@/lib/billing/fake-supabase';
import { hashClientSecret } from '@/lib/oauth/client-secret';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

let db: FakeSupabase;
let isAdmin = true;

nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => db } });
nodeMock.module('@/lib/admin/require-admin', {
  namedExports: {
    requireAdmin: async () => {
      if (!isAdmin) throw new Error('NEXT_HTTP_ERROR_FALLBACK;404');
      return { id: 'admin-1', email: 'ops@example.test' };
    },
  },
});
nodeMock.module('next/server', {
  namedExports: {
    NextRequest: Request,
    NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
  },
});

const route = (await import('./route.ts')) as unknown as {
  POST: (req: Request) => Promise<Response>;
  PATCH: (req: Request) => Promise<Response>;
};

const req = (method: string, body: unknown) => new Request('https://mcpemails.test/api/admin/oauth-clients', {
  method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

beforeEach(() => {
  db = new FakeSupabase();
  isAdmin = true;
});

const SLACK = 'https://oauth2.slack.com/external/auth/callback';

test('create: returns the secret once, stores only its hash', async () => {
  const res = await route.POST(req('POST', { client_name: 'Slack', client_byline: 'by Slack', redirect_uris: [SLACK] }));
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json() as { client_id: string; client_secret: string; scopes_allowed: string[] };
  assert.match(body.client_id, /^mcpc_/);
  assert.match(body.client_secret, /^mcps_/);
  assert.ok(body.scopes_allowed.includes('read:email'));

  const [client] = db.table('oauth_clients');
  assert.equal(client.client_type, 'confidential');
  assert.deepEqual(client.redirect_uris, [SLACK]);
  const [secret] = db.table('oauth_client_secrets');
  assert.equal(secret.secret_hash, hashClientSecret(body.client_secret));
  assert.ok(!JSON.stringify(db.table('oauth_client_secrets')).includes(body.client_secret));
  assert.ok(!JSON.stringify(db.table('oauth_clients')).includes(body.client_secret));
});

test('create: http redirect, missing name or unknown scope is refused', async () => {
  assert.equal((await route.POST(req('POST', { client_name: 'X', redirect_uris: ['http://a.example/cb'] }))).status, 400);
  assert.equal((await route.POST(req('POST', { redirect_uris: [SLACK] }))).status, 400);
  assert.equal((await route.POST(req('POST', { client_name: 'X', redirect_uris: [SLACK], scopes: ['root'] }))).status, 400);
  assert.equal(db.table('oauth_clients').length, 0);
});

test('non-admin: refused before anything is written', async () => {
  isAdmin = false;
  await assert.rejects(route.POST(req('POST', { client_name: 'Slack', redirect_uris: [SLACK] })));
  assert.equal(db.table('oauth_clients').length, 0);
});

test('rotate: new secret works, old one is revoked', async () => {
  const created = await (await route.POST(req('POST', { client_name: 'Slack', redirect_uris: [SLACK] }))).json() as { client_id: string; client_secret: string };
  const res = await route.PATCH(req('PATCH', { client_id: created.client_id, action: 'rotate_secret' }));
  assert.equal(res.status, 200);
  const { client_secret } = await res.json() as { client_secret: string };
  assert.notEqual(client_secret, created.client_secret);
  const live = db.table('oauth_client_secrets').filter((r) => r.revoked_at == null);
  assert.equal(live.length, 1);
  assert.equal(live[0].secret_hash, hashClientSecret(client_secret));
});

test('set_redirect_uris: adds a Copilot Studio callback, refuses http', async () => {
  const created = await (await route.POST(req('POST', { client_name: 'Copilot Studio', redirect_uris: [SLACK] }))).json() as { client_id: string };
  const next = `${SLACK} https://global.consent.azure-apim.net/redirect/abc`;
  const ok = await route.PATCH(req('PATCH', { client_id: created.client_id, action: 'set_redirect_uris', redirect_uris: next }));
  assert.equal(ok.status, 200);
  assert.deepEqual(db.table('oauth_clients')[0].redirect_uris, [SLACK, 'https://global.consent.azure-apim.net/redirect/abc']);
  const bad = await route.PATCH(req('PATCH', { client_id: created.client_id, action: 'set_redirect_uris', redirect_uris: 'http://x.example/cb' }));
  assert.equal(bad.status, 400);
});

test('PATCH on a public client is a 404', async () => {
  db.seed('oauth_clients', [{ client_id: 'dyn_x', client_type: 'public', deactivated_at: null }]);
  const res = await route.PATCH(req('PATCH', { client_id: 'dyn_x', action: 'rotate_secret' }));
  assert.equal(res.status, 404);
});
