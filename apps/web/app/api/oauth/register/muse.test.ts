// Exercise the real OAuth handlers together. The cloud callback and a representative
// Muse Code 1.4.28 loopback use public-client registration, PKCE and one read-only inbox.
// No network access, browser login or live Muse account is required.
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import type { NextRequest } from 'next/server';
import { FakeSupabase } from '@/lib/billing/fake-supabase';
import { computeS256Challenge } from '@/lib/oauth/crypto';
import { hashApiKey } from '@/lib/api-keys/generate';
import { GET as protectedResource } from '../../../.well-known/oauth-protected-resource/route.ts';
import { GET as authorizationServer } from '../../../.well-known/oauth-authorization-server/route.ts';

let db: FakeSupabase;
const user = { id: 'user-1' };
const workspace = 'ws-1';
const nodeMock = mock as unknown as {
  module: (name: string, options: { namedExports?: Record<string, unknown>; defaultExport?: unknown }) => void;
};
const dns = { resolve4: async () => ['203.0.113.10'], resolve6: async () => [] };
nodeMock.module('node:dns/promises', { namedExports: dns, defaultExport: dns });
nodeMock.module('next/server', { namedExports: { NextRequest: Request, NextResponse: Response } });
nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => db } });
nodeMock.module('@/lib/supabase/server', { namedExports: { createClient: async () => ({
  auth: { getUser: async () => ({ data: { user }, error: null }) },
  from: (table: string) => db.from(table),
}) } });
nodeMock.module('@/lib/workspace/active', { namedExports: { resolveActiveWorkspaceId: async () => workspace } });
nodeMock.module('@/lib/oauth/csrf', { namedExports: { validateCsrfToken: async () => true } });
nodeMock.module('@/lib/oauth/state', { namedExports: { consumeStateNonce: async () => true } });
nodeMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => false } });
nodeMock.module('@/lib/analytics/product-funnel', { namedExports: { recordProductFunnelEvent: async () => undefined } });

nodeMock.module('@/lib/api-keys/unique-name', { namedExports: {
  getActiveApiKeyNames: async () => [],
  disambiguateApiKeyName: (_names: string[], name: string) => name,
} });

const { POST: register } = await import('./route.ts');
const { POST: authorize } = await import('../authorize/route.ts');
const { POST: token } = await import('../token/route.ts');

function post(url: string, body: Record<string, unknown> | URLSearchParams) {
  return new Request(url, {
    method: 'POST',
    headers: body instanceof URLSearchParams ? {} : { 'Content-Type': 'application/json' },
    body: body instanceof URLSearchParams ? body : JSON.stringify(body),
  }) as NextRequest;
}

for (const [client_name, redirect_uri] of [
  ['Muse', 'https://muse.ai/api/hatch/oauth/callback'],
  ['Muse Code', 'http://127.0.0.1:51234/oauth/callback/abcdefghijklmnopqrstuv'],
]) {
  test(client_name + ' can register, authorize, exchange and refresh without widening access', async () => {
    db = new FakeSupabase();
    db.seed('workspaces', [{ id: workspace }]);
    db.seed('workspace_members', [{ workspace_id: workspace, user_id: user.id, role: 'owner' }]);
    db.seed('inboxes', ['selected', 'other'].map(id => ({ id, workspace_id: workspace, status: 'active', deleted_at: null })));

    const { resource, authorization_servers } = await (await protectedResource()).json();
    const metadata = await (await authorizationServer()).json();
    assert.deepEqual(authorization_servers, [metadata.issuer]);
    assert.equal(resource, metadata.issuer + '/api/mcp');
    assert.ok(metadata.code_challenge_methods_supported.includes('S256'));
    const registration = await register(post(metadata.registration_endpoint, {
      client_name, redirect_uris: [redirect_uri], token_endpoint_auth_method: 'none', scope: 'read:email',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
    }));
    assert.equal(registration.status, 201);
    const { client_id, token_endpoint_auth_method } = await registration.json();
    assert.equal(token_endpoint_auth_method, 'none');

    const code_verifier = 'muse-test-verifier-0123456789abcdefghijklmnopqrstuvwxyz';
    const state = 'test+state/=';
    const consent = await authorize(post(metadata.issuer + '/api/oauth/authorize', {
      client_id, redirect_uri, state, resource, csrf_token: 'test',
      code_challenge: computeS256Challenge(code_verifier), challenge_method: 'S256',
      scopes: ['read:email'], inbox_ids: ['selected'], all_inboxes: false,
    }));
    assert.equal(consent.status, 200);
    const callback = new URL((await consent.json()).redirect_to);
    assert.equal(callback.origin + callback.pathname, redirect_uri);
    assert.equal(callback.searchParams.get('state'), state);
    const code = callback.searchParams.get('code');
    assert.ok(code);
    // The database normally supplies this column's default.
    db.table('oauth_auth_codes')[0].expires_at = new Date(Date.now() + 60_000).toISOString();

    const exchange = (params: Record<string, string>) => token(post(metadata.token_endpoint,
      new URLSearchParams({ client_id, resource, ...params })));
    const grant = { grant_type: 'authorization_code', code, code_verifier, redirect_uri };
    assert.equal((await exchange({ ...grant, redirect_uri: redirect_uri + '/other' })).status, 400);
    assert.equal(db.table('api_keys').length, 0);
    const issued = await exchange(grant);
    assert.equal(issued.status, 200);
    const initial = await issued.json();
    assert.equal(initial.scope, 'read:email');
    assert.deepEqual(db.table('api_keys')[0].inbox_ids, ['selected']);
    const rotated = await exchange({ grant_type: 'refresh_token', refresh_token: initial.refresh_token });
    assert.equal(rotated.status, 200);
    const refreshed = await rotated.json();
    assert.equal(refreshed.scope, 'read:email');
    assert.notEqual(refreshed.refresh_token, initial.refresh_token);
    assert.equal(db.table('api_keys').length, 1);
    const [key] = db.table('api_keys');
    assert.equal(key.key_hash, hashApiKey(refreshed.access_token));
    assert.deepEqual(key.scopes, ['read:email']);
    assert.deepEqual(key.inbox_ids, ['selected']);
  });
}
