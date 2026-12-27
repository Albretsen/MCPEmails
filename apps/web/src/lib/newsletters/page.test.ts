// ---------------------------------------------------------------------------
// POST /api/newsletters/<id>/approve, reject, cancel, test: who may, and what is
// handed to the shared code. Run with: npm run test:newsletter-page
// Session, CSRF, membership and the newsletter core are stubbed.
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { NextRequest } from 'next/server.js';

/* eslint-disable @typescript-eslint/no-explicit-any */

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

const ID = '11111111-1111-4111-8111-111111111111';
const REQUEST = '22222222-2222-4222-8222-222222222222';
const REMOVAL = '33333333-3333-4333-8333-333333333333';
const OTHER = '44444444-4444-4444-8444-444444444444';

let signedIn: { id: string } | null = { id: 'u-owner' };
let role: string | null = 'owner';
let planAllows: boolean | null = true;
let calls: Array<{ name: string; args: any[] }> = [];
let breaks = false;

const requests = [
  { id: REQUEST, workspace_id: 'ws-1', kind: 'send', newsletter_id: ID, status: 'waiting' },
  { id: REMOVAL, workspace_id: 'ws-1', kind: 'unsubscribe', newsletter_id: null },
];
const db = {
  from: () => {
    const filters: Array<[string, unknown]> = [];
    const builder: any = {
      select: () => builder,
      eq: (c: string, v: unknown) => (filters.push([c, v]), builder),
      maybeSingle: async () => ({ data: requests.find((r: any) => filters.every(([c, v]) => r[c] === v)) ?? null }),
    };
    return builder;
  },
};

nodeMock.module('@/lib/supabase/server', {
  namedExports: { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: signedIn } }) } }) },
});
nodeMock.module('@/lib/oauth/csrf', {
  namedExports: { validateCsrfToken: async (token: string) => token === 'good', issueCsrfToken: async () => 'next' },
});
nodeMock.module('@/lib/newsletters/context', {
  namedExports: {
    // Null is what a non-member gets: the context is built for the row's own workspace.
    newsletterContextFor: async (_table: string, id: string) =>
      signedIn && role && id !== OTHER
        ? {
            deps: { db }, policy: {}, person: { workspaceId: 'ws-1', userId: 'u', role }, user: { id: 'u', email: 'me@bakery.example' },
            canManage: role === 'owner' || role === 'admin', planAllows,
          }
        : null,
  },
});
const called = (name: string, answer: unknown = { ok: true }) => async (...args: any[]) => {
  calls.push({ name, args });
  if (breaks) throw new Error('boom');
  return answer;
};
nodeMock.module(new URL('../../../../../supabase/functions/mcp-server/newsletters/core.ts', import.meta.url).href, {
  namedExports: {
    approveNewsletter: called('approve'), approveRemoval: called('approveRemoval', { ok: true, removed: 1, notFound: 0 }),
    rejectRequest: called('reject'), cancelNewsletter: called('cancel'), testNewsletter: called('test'),
    openRequest: async (...args: any[]) => { calls.push({ name: 'open', args }); return null; }, readNewsletter: async () => ({ ok: false, code: 'not_found' }),
  },
});

const routes = {
  approve: await import('../../../app/api/newsletters/[id]/approve/route.ts'),
  reject: await import('../../../app/api/newsletters/[id]/reject/route.ts'),
  cancel: await import('../../../app/api/newsletters/[id]/cancel/route.ts'),
  test: await import('../../../app/api/newsletters/[id]/test/route.ts'),
};

const SHOWN = { hash: 'h', people: 12, sendAt: '2027-01-08T09:00:00+01:00', listConfirmed: true };

function reset() {
  signedIn = { id: 'u-owner' };
  role = 'owner';
  planAllows = true;
  calls = [];
  breaks = false;
}

async function post(action: keyof typeof routes, id: string, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const request = new NextRequest(`https://mcpemails.com/api/newsletters/${id}/${action}`, {
    method: 'POST',
    headers: { origin: 'https://mcpemails.com', 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ csrf_token: 'good', ...body }),
  });
  const response = await routes[action].POST(request, { params: Promise.resolve({ id }) });
  return { status: response.status, body: await response.json() };
}

const BODIES = { approve: { request_id: REQUEST, ...SHOWN }, reject: { request_id: REQUEST, note: 'no' }, cancel: {}, test: {} };

const statusRoute = await import('../../../app/api/newsletters/[id]/status/route.ts');

async function requestStatus(id = REQUEST) {
  const request = new NextRequest(`https://mcpemails.com/api/newsletters/${id}/status`);
  return statusRoute.GET(request, { params: Promise.resolve({ id }) });
}

test('status reads only this request and never calls the platform, even after cancellation', async () => {
  reset();
  role = 'viewer';
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']) {
    assert.equal((statusRoute as any)[method], undefined);
  }
  for (const status of ['waiting', 'scheduling', 'cancelled', 'rejected', 'withdrawn', 'expired', 'scheduled']) {
    requests[0].status = status;
    const response = await requestStatus();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { closed: !['waiting', 'scheduling'].includes(status) }, status);
  }
  requests[0].status = 'waiting';
  assert.equal(calls.length, 0);
});

test('status never discloses a request outside the workspace or without a session', async () => {
  reset();
  for (const id of ['malformed', OTHER, ID, REMOVAL]) assert.equal((await requestStatus(id)).status, 404);
  role = null;
  assert.equal((await requestStatus()).status, 404);
  reset();
  signedIn = null;
  assert.equal((await requestStatus()).status, 404);
  assert.equal(calls.length, 0);
});

test('only POST exists, so every other method is a 405', () => {
  for (const route of Object.values(routes)) {
    for (const method of ['GET', 'PUT', 'PATCH', 'DELETE', 'HEAD']) assert.equal((route as any)[method], undefined);
  }
});

test('cross origin, a form post, no session and a bad CSRF token change nothing', async () => {
  for (const action of Object.keys(routes) as Array<keyof typeof routes>) {
    reset();
    assert.equal((await post(action, ID, BODIES[action], { origin: 'https://evil.example' })).status, 403);
    assert.equal((await post(action, ID, BODIES[action], { 'content-type': 'text/plain' })).status, 403);
    assert.equal((await post(action, ID, { ...BODIES[action], csrf_token: 'bad' })).body.code, 'csrf');
    signedIn = null;
    assert.equal((await post(action, ID, BODIES[action])).status, 401);
    assert.equal(calls.length, 0, action);
  }
});

test('a member or viewer is refused; another workspace is the same 404 as a wrong id', async () => {
  for (const action of Object.keys(routes) as Array<keyof typeof routes>) {
    for (const who of ['member', 'viewer']) {
      reset();
      role = who;
      const answer = await post(action, ID, BODIES[action]);
      assert.deepEqual([answer.status, answer.body.code], [403, 'not_allowed'], `${action} ${who}`);
    }
    reset();
    role = null;
    const stranger = await post(action, ID, BODIES[action]);
    reset();
    const wrong = await post(action, OTHER, action === 'cancel' || action === 'test' ? {} : { ...BODIES[action], request_id: OTHER });
    assert.deepEqual(stranger, wrong);
    assert.equal(stranger.status, 404);
    assert.equal(calls.length, 0, action);
  }
});

test('a request posted to another newsletter is a 404', async () => {
  reset();
  assert.equal((await post('approve', OTHER.replace('4', '5'), BODIES.approve)).status, 404);
  assert.equal(calls.length, 0);
});

test('approve hands over what was shown, by request or by newsletter id, with a new token', async () => {
  reset();
  const answer = await post('approve', ID, BODIES.approve);
  assert.equal(answer.body.csrf_token, 'next');
  assert.deepEqual(calls[0].args.slice(3), [{ requestId: REQUEST }, SHOWN]);
  calls = [];
  await post('approve', ID, SHOWN);
  assert.deepEqual(calls[0].args.slice(3), [{ newsletterId: ID }, SHOWN]);
});

test('a malformed approve is refused before the core', async () => {
  reset();
  assert.equal((await post('approve', ID, { ...BODIES.approve, listConfirmed: 'yes' })).status, 400);
  assert.equal(calls.length, 0);
});

test('a removal goes to approveRemoval and can be rejected, not cancelled or tested', async () => {
  reset();
  const answer = await post('approve', REMOVAL, { request_id: REMOVAL });
  assert.equal(calls[0].name, 'approveRemoval');
  assert.equal(answer.body.removed, 1);
  assert.equal((await post('reject', REMOVAL, { request_id: REMOVAL, note: '' })).status, 200);
  assert.equal((await post('cancel', REMOVAL, { request_id: REMOVAL })).status, 404);
});

test('a test only goes to the signed-in address; a small plan cannot approve or test but can reject and cancel', async () => {
  reset();
  await post('test', ID, { email: 'someone@evil.example' });
  assert.equal(calls[0].args[5], 'me@bakery.example');
  reset();
  planAllows = false;
  assert.equal((await post('approve', ID, BODIES.approve)).body.code, 'plan_required');
  assert.equal((await post('test', ID, {})).body.code, 'plan_required');
  assert.equal((await post('reject', ID, BODIES.reject)).status, 200);
  assert.equal((await post('cancel', ID, {})).status, 200);
  assert.equal((await post('approve', REMOVAL, { request_id: REMOVAL })).status, 200, 'people may always leave a list');
});

test('a note over 500 characters is refused', async () => {
  reset();
  assert.equal((await post('reject', ID, { request_id: REQUEST, note: 'x'.repeat(501) })).body.code, 'too_long');
  assert.equal(calls.length, 0);
});

test('when the core throws during an approve, the answer is that nobody knows', async () => {
  reset();
  breaks = true;
  assert.equal((await post('approve', ID, BODIES.approve)).body.code, 'unknown_outcome');
});

test('a signed-in person opens a request with no access list', async () => {
  reset();
  const { loadRequest } = await import('./page.ts');
  await loadRequest({ deps: {}, policy: {}, person: { workspaceId: 'ws-1' } } as any, REQUEST);
  assert.deepEqual(calls[0].args.slice(2), ['ws-1', null, REQUEST]);
});
