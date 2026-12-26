// ---------------------------------------------------------------------------
// GET /auth/outlook: how long a person has to finish at Microsoft. A work
// account can mean finding an admin, a phone for the code or a password reset,
// and the state row and the way back to setup have to last just as long: when
// one ran out first, people landed on the dashboard with an error.
//
// Run: npm run test:microsoft-sign-in
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { beforeEach, mock } from 'node:test';
import { NextResponse } from 'next/server.js';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

process.env.NEXT_PUBLIC_APP_URL = 'https://mcpemails.test';
process.env.OUTLOOK_CLIENT_ID = 'client';

let stored: Array<Record<string, unknown>> = [];

nodeMock.module('next/server', { namedExports: { NextResponse, NextRequest: Request } });
nodeMock.module('@/lib/supabase/server', {
  namedExports: {
    createClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
      from: () => ({ insert: async (row: Record<string, unknown>) => { stored.push(row); return { error: null }; } }),
    }),
  },
});
nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => ({}) } });
nodeMock.module('@/lib/workspace/active', { namedExports: { resolveActiveWorkspaceId: async () => 'ws-1' } });
nodeMock.module('@/lib/analytics/product-funnel', { namedExports: { recordProductFunnelEvent: async () => {} } });
nodeMock.module('@/lib/stripe/mailbox-consent', { namedExports: { mailboxConsent: async () => ({}) } });
nodeMock.module('@/lib/mobile/deployment', { namedExports: { managedMobileReady: () => true, mobileScheme: () => 'mcpemails' } });

const { GET } = await import('./route.ts');
const HOUR = 60 * 60;

async function start(query: string) {
  const before = Date.now();
  const res = await GET(new Request(`https://mcpemails.test/auth/outlook${query}`));
  assert.match(res.headers.get('location') ?? '', /^https:\/\/login\.microsoftonline\.com\//);
  const state = new URL(res.headers.get('location')!).searchParams.get('state');
  assert.equal(stored.length, 1);
  assert.equal(stored[0].state, state);
  const lasts = (Date.parse(String(stored[0].expires_at)) - before) / 1000;
  const cookies = res.headers.getSetCookie().map((line) => ({
    name: line.slice(0, line.indexOf('=')), maxAge: Number(/max-age=(\d+)/i.exec(line)?.[1]),
  }));
  return { lasts, cookies };
}

beforeEach(() => { stored = []; });

test('the sign-in lasts an hour, wherever it was started', async () => {
  const { lasts, cookies } = await start('');
  assert.ok(lasts >= HOUR && lasts < HOUR + 60, String(lasts));
  assert.deepEqual(cookies, []);
});

test('the way back to setup lasts as long as the sign-in', async () => {
  const { lasts, cookies } = await start('?from=onboarding&return_to=' + encodeURIComponent('/authorize?client_id=x'));
  assert.ok(lasts >= HOUR);
  assert.deepEqual(cookies, [{ name: 'mcpe_onb_return', maxAge: HOUR }]);
});

test('the phone app and the directory page keep their way back as long', async () => {
  assert.deepEqual((await start('?from=mobile')).cookies, [{ name: '__Host-mcpe-outlook', maxAge: HOUR }]);
  stored = [];
  const { cookies } = await start('?return_to=/authorize/directory');
  assert.equal(cookies.length, 1);
  assert.match(cookies[0].name, /^directory-mailbox-/);
  assert.equal(cookies[0].maxAge, HOUR);
});
