// ---------------------------------------------------------------------------
// RFC 9207 `iss` on the success redirect from POST /api/oauth/authorize.
//
// The metadata says `authorization_response_iss_parameter_supported: true`, so
// a client REJECTS an authorization response without `iss`, or with one that
// is not the metadata `issuer` string for string. The other redirects back to
// a client (Deny, Cancel) are built in the browser and covered by
// components/auth/authorize-iss-ui.test.mjs.
//
// Run: npm run test:oauth-iss
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test, { mock, beforeEach } from 'node:test';

import { FakeSupabase } from '@/lib/billing/fake-supabase';
import { authorizationServerMetadata, openIdConfiguration } from '@/lib/oauth/metadata';
import { authorizationResponseUrl } from '@/lib/oauth/authorization-response';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

const USER = { id: 'user-1', email: 'person@example.test' };
const WS = 'ws-team';
const CLIENT = 'dyn_testclient';
const REDIRECTS = [
  'https://client.example.test/callback',
  'https://client.example.test/callback?tenant=a&iss=https%3A%2F%2Fevil.example',
  'http://127.0.0.1:53682/callback',
  'cursor://anysphere.cursor-mcp/oauth/callback',
];

let db: FakeSupabase;

beforeEach(() => {
  db = new FakeSupabase();
  db.seed('inboxes', [{ id: 'active', workspace_id: WS, status: 'active', deleted_at: null }]);
  db.seed('oauth_clients', [{
    client_id: CLIENT, client_name: 'Test Client', redirect_uris: REDIRECTS, scopes_allowed: ['read:email'], deactivated_at: null,
  }]);
  db.seed('workspace_members', [{ workspace_id: WS, user_id: USER.id, role: 'owner' }]);
});

nodeMock.module('@/lib/supabase/server', {
  namedExports: {
    createClient: async () => ({
      auth: { getUser: async () => ({ data: { user: USER }, error: null }) },
      from: (t: string) => db.from(t),
    }),
  },
});
nodeMock.module('@/lib/supabase/service', {
  namedExports: {
    createServiceRoleClient: () => ({
      from: (t: string) => ({ ...db.from(t), upsert: async () => ({ data: null, error: null }) }),
    }),
  },
});
nodeMock.module('@/lib/oauth/csrf', { namedExports: { validateCsrfToken: async () => true } });
nodeMock.module('@/lib/oauth/state', { namedExports: { consumeStateNonce: async () => true } });
nodeMock.module('@/lib/workspace/active', { namedExports: { resolveActiveWorkspaceId: async () => WS } });
nodeMock.module('next/server', {
  namedExports: {
    NextRequest: Request,
    NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
  },
});

const { POST } = (await import('./route.ts')) as unknown as { POST: (req: Request) => Promise<Response> };

function consent(extra: Record<string, unknown> = {}): Request {
  return new Request('https://mcpemails.test/api/oauth/authorize', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      csrf_token: 'csrf', client_id: CLIENT, redirect_uri: REDIRECTS[0], state: 's',
      code_challenge: 'challenge', challenge_method: 'S256', scopes: ['read:email'], all_inboxes: true, ...extra,
    }),
  });
}

async function withAppUrl<T>(value: string | undefined, run: () => Promise<T>): Promise<T> {
  const previous = process.env.NEXT_PUBLIC_APP_URL;
  if (value === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
  else process.env.NEXT_PUBLIC_APP_URL = value;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = previous;
  }
}

test('both discovery documents advertise the iss parameter', () => {
  assert.equal(authorizationServerMetadata().authorization_response_iss_parameter_supported, true);
  assert.equal(openIdConfiguration().authorization_response_iss_parameter_supported, true);
});

test('the success redirect carries iss equal to the metadata issuer, on every redirect shape', async () => {
  for (const appUrl of [undefined, 'https://staging.example.test']) {
    await withAppUrl(appUrl, async () => {
      const { issuer } = authorizationServerMetadata();
      for (const redirect of REDIRECTS) {
        for (const state of ['s', undefined]) {
          const res = await POST(consent({ redirect_uri: redirect, state }));
          assert.equal(res.status, 200, redirect);
          const to = new URL(((await res.json()) as { redirect_to: string }).redirect_to);
          // Exactly one, ours: a registered `iss` in the redirect_uri is replaced.
          assert.deepEqual(to.searchParams.getAll('iss'), [issuer], redirect);
          assert.ok(to.searchParams.get('code'), redirect);
          assert.equal(to.searchParams.get('state'), state ?? null, redirect);
        }
      }
    });
  }
});

test('a refused consent answers JSON and hands out no redirect at all', async () => {
  for (const extra of [{ redirect_uri: 'https://evil.example/cb' }, { scopes: [] }, { challenge_method: 'plain' }]) {
    const res = await POST(consent(extra));
    assert.ok(res.status >= 400);
    assert.equal(((await res.json()) as { redirect_to?: string }).redirect_to, undefined);
  }
});

test('the builder keeps the issuer string as is and skips empty parameters', () => {
  const url = new URL(authorizationResponseUrl('https://c.example.test/cb', 'https://mcpemails.com', { error: 'access_denied', state: '' }));
  assert.equal(url.searchParams.get('iss'), 'https://mcpemails.com');
  assert.equal(url.searchParams.has('state'), false);
});

// Census: the only code that sends a browser to a client's redirect_uri is the
// consent route and the consent component, both through the builder. The page
// renders its request errors inline and never redirects to the client.
test('no other path back to a client skips the builder', () => {
  const read = (file: string) => readFileSync(new URL(`../../../../${file}`, import.meta.url), 'utf8');
  const component = read('components/auth/AuthorizeApp.jsx');
  assert.doesNotMatch(component, /new URL\(redirectUri\)|window\.location\.(href\s*=|assign|replace)/);
  assert.equal(component.match(/leaveForClient\(/g)?.length, 2);

  const page = read('app/authorize/page.js');
  assert.match(page, /issuer=\{issuerBase\(\)\}/);
  for (const [, target] of page.matchAll(/\bredirect\(([^\n]*)\)/g)) assert.match(target, /^`\/signup\?/);

  // A new route under api/oauth has to be looked at before it joins this list.
  const routes = readdirSync(new URL('..', import.meta.url)).sort();
  assert.deepEqual(routes, ['authorize', 'register', 'revoke', 'token', 'userinfo']);
});
