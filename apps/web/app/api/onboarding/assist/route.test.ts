// ---------------------------------------------------------------------------
// POST /api/onboarding/assist: "Email me this link" and "Email me the steps".
// Every signed-in person can press them (they answered 403 to customers until
// 2026-12), the email goes to that person's own address and nowhere else, and
// the morning brief stays internal.
//
// Run: npm run test:onboarding-routes
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { beforeEach, mock } from 'node:test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

let user: { id: string; email?: string } | null;
let internal: boolean;
let limited: boolean;
let sent: Array<{ to: string; subject: string; text: string }>;
let funnel: Array<Record<string, unknown>>;
let optIns: number;

nodeMock.module('@/lib/supabase/server', {
  namedExports: { createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }) },
});
nodeMock.module('@/lib/supabase/service', {
  namedExports: { createServiceRoleClient: () => ({ from: () => ({ upsert: async () => { optIns += 1; return { error: null }; } }) }) },
});
nodeMock.module('@/lib/workspace/active', { namedExports: { resolveActiveWorkspaceId: async () => 'ws-1' } });
nodeMock.module('@/lib/analytics/product-funnel', {
  namedExports: { recordProductFunnelEvent: async (_db: unknown, event: Record<string, unknown>) => { funnel.push(event); } },
});
nodeMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: async () => limited } });
nodeMock.module('@/lib/onboarding/variant', { namedExports: { isInternalViewer: async () => internal } });
nodeMock.module('@/lib/email/resend', {
  namedExports: {
    createResend: () => ({ emails: { send: async (message: { to: string; subject: string; text: string }) => { sent.push(message); return { error: null }; } } }),
  },
});
nodeMock.module('@/lib/email/lifecycle', {
  namedExports: { appUrl: () => 'https://mcpemails.test', lifecycleFrom: () => 'from@mcpemails.test', lifecycleReplyTo: () => 'support@mcpemails.test' },
});
nodeMock.module('next/server', {
  namedExports: { NextRequest: Request, NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) } },
});

process.env.RESEND_API_KEY = 'test';
const { POST } = (await import('./route.ts')) as unknown as { POST: (req: Request) => Promise<Response> };
const post = (body: unknown) => POST(new Request('https://mcpemails.test/api/onboarding/assist', { method: 'POST', body: JSON.stringify(body) }));

beforeEach(() => {
  user = { id: 'u1', email: 'customer@example.org' };
  internal = false;
  limited = false;
  sent = [];
  funnel = [];
  optIns = 0;
});

test('a customer gets the setup link at their own address, whatever the request names', async () => {
  const res = await post({ action: 'email_link', kind: 'add_to_ai', client: 'chatgpt', locale: 'en', email: 'else@example.net', to: 'else@example.net' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, email: 'customer@example.org' });
  assert.deepEqual(sent.map((m) => m.to), ['customer@example.org']);
  assert.ok(sent[0].text.includes('https://mcpemails.test/onboarding?step=add_to_ai&client=chatgpt'), sent[0].text);
  assert.deepEqual(funnel.map((e) => [e.stage, e.category]), [['onboarding_link_emailed', 'link_add_to_ai']]);
});

test('a customer gets the help steps too', async () => {
  assert.equal((await post({ action: 'email_link', kind: 'help_steps', client: 'claude', locale: 'nb' })).status, 200);
  assert.deepEqual(sent.map((m) => m.to), ['customer@example.org']);
});

test('signed out, over the limit, or an unknown email: nothing is sent', async () => {
  assert.equal((await post({ action: 'email_link', kind: 'newsletter' })).status, 400);
  limited = true;
  assert.equal((await post({ action: 'email_link', kind: 'add_to_ai' })).status, 429);
  user = { id: 'u1' };
  assert.equal((await post({ action: 'email_link', kind: 'add_to_ai' })).status, 403);
  user = null;
  assert.equal((await post({ action: 'email_link', kind: 'add_to_ai' })).status, 401);
  assert.equal(sent.length, 0);
});

test('the morning brief is still for internal accounts only', async () => {
  assert.equal((await post({ action: 'morning_brief', client: 'claude' })).status, 403);
  assert.equal(optIns, 0);
  internal = true;
  assert.equal((await post({ action: 'morning_brief', client: 'claude' })).status, 200);
  assert.equal(optIns, 1);
});
