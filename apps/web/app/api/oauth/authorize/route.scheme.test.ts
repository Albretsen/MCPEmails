// ---------------------------------------------------------------------------
// POST /api/oauth/authorize: the consent POST never mints a code for, or
// returns a redirect_to built from, a script-running redirect_uri, even for a
// client row registered before /api/oauth/register refused those schemes.
//
// Stubbed: the user-scoped and service-role Supabase clients (an in-memory
// oauth_clients, recorded inserts), CSRF, the state nonce and the active
// workspace. Scope, inbox and redirect validation and the redirect_to build run
// for real.
//
// Run: npm run test:oauth-authorize-post (from apps/web). Split from route.test.ts at merge (role-cap tests live there).
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

type Row = Record<string, unknown>;
const clients: Row[] = [];
const inserts: Record<string, Row[]> = {};

function userClient() {
  return {
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from(table: string) {
      const filters: Array<(r: Row) => boolean> = [];
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), b);
      b.is = (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), b);
      b.in = () => b;
      b.limit = async () => ({ data: table === 'inboxes' ? [{ id: 'active' }] : [], error: null });
      b.not = () => b;
      // The consent POST also reads the caller's role (role cap, u08). This suite
      // is about redirect schemes, so the caller is a plain owner of w1.
      const members: Row[] = [{ workspace_id: 'w1', user_id: 'u1', role: 'owner' }];
      const rows = () => (table === 'oauth_clients' ? clients : table === 'workspace_members' ? members : []).filter((r) => filters.every((f) => f(r)));
      b.single = async () => {
        const r = rows()[0];
        return r ? { data: r, error: null } : { data: null, error: { code: 'PGRST116' } };
      };
      b.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
      return b;
    },
  };
}

function serviceClient() {
  return {
    from(table: string) {
      const record = (row: Row) => {
        (inserts[table] ??= []).push(row);
        return Promise.resolve({ data: null, error: null });
      };
      return { insert: record, upsert: record };
    },
  };
}

nodeMock.module('@/lib/supabase/server', { namedExports: { createClient: async () => userClient() } });
nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: serviceClient } });
nodeMock.module('@/lib/oauth/csrf', { namedExports: { validateCsrfToken: async () => true } });
nodeMock.module('@/lib/oauth/state', { namedExports: { consumeStateNonce: async () => true } });
nodeMock.module('@/lib/workspace/active', { namedExports: { resolveActiveWorkspaceId: async () => 'w1' } });

const cimd = await import('@/lib/oauth/cimd');
nodeMock.module('@/lib/oauth/cimd', { namedExports: {
  ...cimd,
  resolveCimdClient: async () => ({ ok: false, code: 'fetch_failed', message: 'Unable to verify metadata' }),
} });

const { POST } = await import('./route.ts');

function consent(over: Row = {}) {
  return POST(
    new Request('https://mcpemails.test/api/oauth/authorize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        csrf_token: 'csrf',
        client_id: 'dyn_legacy',
        redirect_uri: 'cursor://anysphere.cursor-mcp/oauth/callback',
        state: 'st',
        code_challenge: 'cc',
        challenge_method: 'S256',
        scopes: ['read:email'],
        all_inboxes: true,
        inbox_ids: null,
        ...over,
      }),
    }) as never,
  );
}

const LEGACY_EVIL = "javascript:fetch('/api/api-keys',{method:'POST'})//";

test.beforeEach(() => {
  for (const k of Object.keys(inserts)) delete inserts[k];
  clients.length = 0;
  clients.push({
    client_id: 'dyn_legacy',
    client_name: 'Cursor',
    redirect_uris: ['cursor://anysphere.cursor-mcp/oauth/callback', LEGACY_EVIL, 'data:text/html,<script>1</script>', 'https://claude.ai/api/mcp/auth_callback'],
    scopes_allowed: ['read:email', 'search:email'],
    deactivated_at: null,
  });
});

for (const uri of [LEGACY_EVIL, 'data:text/html,<script>1</script>']) {
  test(`a registered ${uri.split(':')[0]}: redirect is refused before any code is minted`, async () => {
    const res = await consent({ redirect_uri: uri });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.redirect_to, undefined);
    assert.equal(inserts.oauth_auth_codes, undefined, 'no authorization code written');
    assert.equal(inserts.oauth_consents, undefined, 'no consent recorded');
  });
}

test('LEGIT: a native-app redirect gets its code', async () => {
  const res = await consent();
  assert.equal(res.status, 200);
  const { redirect_to } = await res.json();
  const url = new URL(redirect_to);
  assert.equal(url.protocol, 'cursor:');
  assert.match(url.searchParams.get('code') ?? '', /^[0-9a-f]{64}$/);
  assert.equal(url.searchParams.get('state'), 'st');
  assert.equal(inserts.oauth_auth_codes.length, 1);
});

test('LEGIT: an https redirect gets its code', async () => {
  const res = await consent({ redirect_uri: 'https://claude.ai/api/mcp/auth_callback' });
  assert.equal(res.status, 200);
  const { redirect_to } = await res.json();
  assert.ok(redirect_to.startsWith('https://claude.ai/api/mcp/auth_callback?code='));
});

test('an unregistered redirect is still refused', async () => {
  const res = await consent({ redirect_uri: 'https://attacker.example/cb' });
  assert.equal(res.status, 400);
  assert.equal(inserts.oauth_auth_codes, undefined);
});

test('LEGIT: a state that holds a URL is echoed and the code still issued (native and https)', async () => {
  for (const redirect_uri of ['cursor://anysphere.cursor-mcp/oauth/callback', 'https://claude.ai/api/mcp/auth_callback']) {
    const res = await consent({ redirect_uri, state: 'https://example.com/return?x=1' });
    assert.equal(res.status, 200, redirect_uri);
    const { redirect_to } = await res.json();
    assert.equal(new URL(redirect_to).searchParams.get('state'), 'https://example.com/return?x=1');
  }
});

test('a Claude outage is retryable without minting a code or granting access', async () => {
  for (const host of ['claude.ai', 'other.example']) {
    const res = await consent({
      client_id: 'https://' + host + '/oauth/mcp-oauth-client-metadata',
      redirect_uri: 'https://' + host + '/api/mcp/auth_callback',
    });
    const body = await res.json();
    assert.equal(res.status, host === 'claude.ai' ? 503 : 400);
    assert.equal(body.code, host === 'claude.ai' ? 'claude_unavailable' : undefined);
    assert.equal(body.redirect_to, undefined);
    assert.equal(inserts.oauth_auth_codes, undefined);
    assert.equal(inserts.oauth_consents, undefined);
  }
});

test('a desktop app gets its code on the port it asks for now, not the one it registered (RFC 8252 7.3)', async () => {
  clients.push({
    client_id: 'dyn_desktop',
    client_name: 'Desktop app',
    redirect_uris: ['http://127.0.0.1:51225/callback'],
    scopes_allowed: ['read:email'],
    deactivated_at: null,
  });
  const res = await consent({ client_id: 'dyn_desktop', redirect_uri: 'http://127.0.0.1:64404/callback' });
  assert.equal(res.status, 200);
  const url = new URL((await res.json()).redirect_to);
  assert.equal(url.host, '127.0.0.1:64404');
  // The token endpoint compares with what is stored here, so it must be the
  // address the app used, not the one it registered.
  assert.equal(inserts.oauth_auth_codes[0].redirect_uri, 'http://127.0.0.1:64404/callback');

  for (const redirect_uri of ['http://127.0.0.1:64404/other', 'http://localhost:64404/callback', 'http://192.168.1.4:51225/callback']) {
    const refused = await consent({ client_id: 'dyn_desktop', redirect_uri });
    assert.equal(refused.status, 400, redirect_uri);
  }
  assert.equal(inserts.oauth_auth_codes.length, 1, 'one code in all');
});
