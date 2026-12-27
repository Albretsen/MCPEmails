// ---------------------------------------------------------------------------
// POST /api/billing/pass-offer: what reaches evaluatePassOffer. The rules are
// tested in src/lib/billing/pass-offer.test.ts; this pins the plumbing, above
// all that a visitor's country and time zone arrive, since they decide whether
// mainland China is offered Alipay and WeChat Pay.
//
// Run: node --test --experimental-strip-types --experimental-test-module-mocks \
//        --import ./scripts/register-ts-alias.mjs app/api/billing/pass-offer/route.test.ts
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { beforeEach, mock } from 'node:test';

/** `mock.module` post-dates the pinned @types/node, same cast as checkout-core.test.ts. */
const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

let user: { id: string } | null = null;
let asked: Array<Record<string, unknown>> = [];
const ANSWER = { show: true, arm: 'china', endsAt: '2027-03-26T12:00:00.000Z', wallets: 'cny' };

beforeEach(() => {
  user = { id: 'user-1' };
  asked = [];
});

const { SERVER_PASS_SURFACES, isPassOfferSurface } = await import('@/lib/billing/pass-offer');
nodeMock.module('@/lib/billing/pass-offer', {
  namedExports: {
    SERVER_PASS_SURFACES,
    isPassOfferSurface,
    evaluatePassOffer: async (input: Record<string, unknown>) => {
      asked.push(input);
      return ANSWER;
    },
  },
});
nodeMock.module('@/lib/supabase/server', {
  namedExports: { createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) },
});
// Plain Node cannot resolve `next/server` outside the Next toolchain.
nodeMock.module('next/server', {
  namedExports: {
    NextRequest: Request,
    NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) },
  },
});

const { POST } = (await import('./route.ts')) as unknown as { POST: (req: Request) => Promise<Response> };

async function ask(body: unknown, headers: Record<string, string> = {}) {
  const response = await POST(
    new Request('https://mcpemails.test/api/billing/pass-offer', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }),
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store, max-age=0');
  return response.json();
}

test('the country Vercel saw and the zone the browser sent reach the rules', async () => {
  const answer = await ask(
    { surface: 'inbox_cap', workspaceId: 'ws-1', timeZone: 'Asia/Shanghai' },
    { 'x-vercel-ip-country': 'CN' },
  );
  assert.deepEqual(answer, ANSWER);
  assert.deepEqual(asked, [
    { userId: 'user-1', workspaceId: 'ws-1', surface: 'inbox_cap', country: 'CN', timeZone: 'Asia/Shanghai' },
  ]);
});

test('a request that says neither is evaluated as one from nowhere in particular', async () => {
  await ask({ surface: 'cap_banner', workspaceId: 'ws-1' });
  assert.equal(asked.length, 1);
  assert.equal(asked[0].country ?? null, null);
  assert.equal(asked[0].timeZone, undefined);
});

test('signed out, an email surface or an unknown one: hidden, and nothing is evaluated', async () => {
  const hidden = { show: false, arm: null, endsAt: null };
  for (const surface of ['paywall_email_3', 'free_reset_email', 'china_wallets', 'pricing', null]) {
    assert.deepEqual(await ask({ surface, workspaceId: 'ws-1' }), hidden, String(surface));
  }
  assert.deepEqual(await ask({ surface: 'inbox_cap' }), hidden);
  user = null;
  assert.deepEqual(await ask({ surface: 'inbox_cap', workspaceId: 'ws-1' }), hidden);
  assert.equal(asked.length, 0);
});
