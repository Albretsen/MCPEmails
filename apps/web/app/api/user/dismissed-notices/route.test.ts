// ---------------------------------------------------------------------------
// POST /api/user/dismissed-notices
//
// Pins: JSON only; signed in only; only known notice keys; the keys land in
// the caller's own user_metadata (merged, no duplicates), which is what the
// dashboard reads on the server so the dismissal holds on any device.
//
// Run: npm run test:dismissed-notices-route
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

let user: { id: string; user_metadata: Record<string, unknown> } | null = null;
let updates: Array<Record<string, unknown>> = [];
let failWrite = false;

const userClient = {
  auth: {
    getUser: async () => ({ data: { user } }),
    updateUser: async ({ data }: { data: Record<string, unknown> }) => {
      updates.push(data);
      if (failWrite) return { error: { message: 'down' } };
      if (user) user.user_metadata = { ...user.user_metadata, ...data };
      return { error: null };
    },
  },
};

nodeMock.module('@/lib/supabase/server', { namedExports: { createClient: async () => userClient } });
nodeMock.module('next/server', {
  namedExports: { NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) } },
});

const { POST } = await import('./route.ts');

function reset() {
  user = { id: 'u1', user_metadata: { full_name: 'Kari', welcome_checklist: { ws: { dismissed: true } } } };
  updates = [];
  failWrite = false;
}

function post(body: unknown, contentType = 'application/json') {
  return POST(new Request('https://x.test/api/user/dismissed-notices', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body: JSON.stringify(body),
  }) as never);
}

test('saves the keys in the caller\'s own metadata, next to what is already there', async () => {
  reset();
  const res = await post({ keys: ['oa:abc123', 'elsewhere:i1'] });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).dismissed, ['oa:abc123', 'elsewhere:i1']);
  assert.deepEqual(updates, [{ dismissed_notices: ['oa:abc123', 'elsewhere:i1'] }], 'writes only its own key');
  assert.equal(user?.user_metadata.full_name, 'Kari');
  assert.deepEqual(user?.user_metadata.welcome_checklist, { ws: { dismissed: true } });

  const again = await post({ keys: ['oa:abc123', 'oa:login'] });
  assert.deepEqual((await again.json()).dismissed, ['elsewhere:i1', 'oa:abc123', 'oa:login']);
});

test('refuses unknown keys, empty lists and non-JSON bodies', async () => {
  reset();
  assert.equal((await post({ keys: ['welcome:ws'] })).status, 400);
  assert.equal((await post({ keys: ['oa:login', 'nope'] })).status, 400);
  assert.equal((await post({ keys: [] })).status, 400);
  assert.equal((await post({ key: 'oa:login' })).status, 400);
  assert.equal((await post({ keys: Array.from({ length: 21 }, (_, i) => `elsewhere:i${i}`) })).status, 400);
  assert.equal((await post({ keys: ['oa:login'] }, 'text/plain')).status, 415);
  assert.equal(updates.length, 0, 'nothing written');
});

test('signed out: 401, nothing written', async () => {
  reset();
  user = null;
  assert.equal((await post({ keys: ['oa:login'] })).status, 401);
  assert.equal(updates.length, 0);
});

test('a failed write says so', async () => {
  reset();
  failWrite = true;
  assert.equal((await post({ keys: ['oa:login'] })).status, 500);
});
