// POST /api/onboarding/yahoo-notify: signed out is 401, an unknown provider is
// 400, a request is saved once for the session's user and nobody else, and a
// failed save is a 500 so the screen never claims an email is coming.
// Run: npm run test:yahoo-notify-route
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

let user: { id: string } | null = null;
let failure: { message: string } | null = null;
let writes: Array<{ table: string; row: unknown; options: unknown }> = [];

nodeMock.module('@/lib/supabase/server', {
  namedExports: { createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) },
});
nodeMock.module('@/lib/supabase/service', {
  namedExports: {
    createServiceRoleClient: () => ({
      from: (table: string) => ({
        upsert: async (row: unknown, options: unknown) => {
          writes.push({ table, row, options });
          return { error: failure };
        },
      }),
    }),
  },
});
nodeMock.module('next/server', {
  namedExports: { NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) } },
});

const { POST } = await import('./route.ts');

const post = (body: unknown) => {
  writes = [];
  return POST(new Request('http://localhost/api/onboarding/yahoo-notify', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }));
};

test('signed out: 401, nothing written', async () => {
  user = null;
  assert.equal((await post({ provider: 'yahoo' })).status, 401);
  assert.equal(writes.length, 0);
});

test('unknown provider or bad body: 400, nothing written', async () => {
  user = { id: 'u1' };
  for (const body of ['nope', {}, { provider: 'gmail' }, { provider: ['yahoo'] }]) {
    assert.equal((await post(body)).status, 400, JSON.stringify(body));
    assert.equal(writes.length, 0);
  }
});

test('saves one row for the session user, ignoring anything else in the body', async () => {
  user = { id: 'u1' };
  assert.equal((await post({ provider: 'aol', user_id: 'u2', email: 'x@aol.com' })).status, 200);
  assert.deepEqual(writes, [{
    table: 'yahoo_signin_waitlist',
    row: { user_id: 'u1', provider: 'aol' },
    options: { onConflict: 'user_id', ignoreDuplicates: true },
  }]);
});

test('a failed save is a 500', async (t) => {
  t.mock.method(console, 'error', () => {});
  user = { id: 'u1' };
  failure = { message: 'down' };
  assert.equal((await post({ provider: 'yahoo' })).status, 500);
  failure = null;
});
