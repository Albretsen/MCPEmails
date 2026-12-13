// ---------------------------------------------------------------------------
// POST /api/approvals/[id]/decide with `link_token` (MCPE-12): the email and
// Slack links. The token narrows who may decide; it never replaces the session.
//
// Run with: npm run test:approval-requests
// Supabase, CSRF and the decision itself are stubbed; the link checks are real.
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

/* eslint-disable @typescript-eslint/no-explicit-any */

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

type Row = Record<string, any>;
let tables: Record<string, Row[]> = {};
let signedIn: { id: string } | null = { id: 'u-owner' };

function query(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let patch: Row | null = null;
  let embedsInbox = false;
  const rows = () => (tables[table] ?? []).filter((r) => filters.every((keep) => keep(r)));
  const builder: any = {
    select: (list = '*') => {
      embedsInbox = String(list).includes('inboxes(');
      return builder;
    },
    update: (p: Row) => ((patch = p), builder),
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), builder),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), builder),
    maybeSingle: async () => {
      const row = rows()[0] ?? null;
      if (row && embedsInbox) return { data: { ...row, inboxes: (tables.inboxes ?? []).find((i) => i.id === row.inbox_id) ?? null }, error: null };
      return { data: row, error: null };
    },
    then: (resolve: (v: any) => unknown) => {
      if (patch) for (const r of rows()) Object.assign(r, patch);
      return Promise.resolve({ data: rows(), error: null }).then(resolve);
    },
  };
  return builder;
}
// inbox_visible_to (20261201220000): a company mailbox shared with everyone
// reads for every member; a personal one for its owner only.
const db = {
  from: query,
  rpc: async (name: string, args: Record<string, unknown>) => {
    if (name !== 'inbox_visible_to') return { data: null, error: { message: `unexpected rpc ${name}` } };
    const inbox = (tables.inboxes ?? []).find((i) => i.id === args.p_inbox_id);
    const ok = !!inbox && (inbox.visibility === 'private' ? inbox.owner_user_id === args.p_user_id : inbox.everyone_access !== null);
    return { data: ok, error: null };
  },
};

nodeMock.module('@/lib/supabase/server', {
  namedExports: { createClient: async () => ({ auth: { getUser: async () => ({ data: { user: signedIn } }) } }) },
});
nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => db } });
nodeMock.module('@/lib/oauth/csrf', { namedExports: { validateCsrfToken: async () => true } });
nodeMock.module('@/lib/http/same-origin', { namedExports: { isSameOrigin: () => true, isJsonRequest: () => true } });
const decisions: Array<{ userId: string; decision: string; via: string }> = [];
nodeMock.module('@/lib/approvals/decide', {
  namedExports: {
    canDecide: (role: string | null | undefined) => role === 'owner' || role === 'admin',
    parseRenderedRevision: (v: unknown) => (Number.isInteger(v) && (v as number) > 0 ? v : null),
    decideApproval: async (args: { userId: string; decision: string; via: string }) => {
      decisions.push({ userId: args.userId, decision: args.decision, via: args.via });
      return { ok: true, decision: args.decision };
    },
  },
});

const { hashLinkToken, newLinkToken } = await import('../../../../../src/lib/approvals/request-links.ts');
const route = (await import('./route.ts')) as any;

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

function seed(link: Row) {
  decisions.length = 0;
  tables = {
    send_approvals: [
      { id: ID, workspace_id: 'ws-1', inbox_id: 'inbox-1', hold_reason: null, status: 'pending' },
      { id: OTHER, workspace_id: 'ws-1', inbox_id: 'inbox-1', hold_reason: null, status: 'pending' },
    ],
    workspace_members: [
      { workspace_id: 'ws-1', user_id: 'u-owner', role: 'owner' },
      { workspace_id: 'ws-1', user_id: 'u-admin', role: 'admin' },
      { workspace_id: 'ws-1', user_id: 'u-member', role: 'member' },
    ],
    inboxes: [{ id: 'inbox-1', owner_user_id: 'u-member', visibility: 'company' }],
    approval_links: [link],
  };
}

function linkRow(token: string, over: Row = {}): Row {
  return {
    id: 'l-1',
    approval_id: ID,
    workspace_id: 'ws-1',
    user_id: 'u-owner',
    channel: 'email',
    token_hash: hashLinkToken(token),
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    used_at: null,
    ...over,
  };
}

const post = (body: Row, id = ID) =>
  route.POST(
    new Request(`https://mcpemails.test/api/approvals/${id}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ csrf_token: 'c', revision: 1, ...body }),
    }),
    { params: Promise.resolve({ id }) },
  );

test('an email link decides as `email` and is then used up', async () => {
  const { token } = newLinkToken();
  seed(linkRow(token));
  const res = await post({ decision: 'approve', link_token: token });
  assert.equal(res.status, 200);
  assert.deepEqual(decisions, [{ userId: 'u-owner', decision: 'approve', via: 'email' }]);
  assert.ok(tables.approval_links[0].used_at, 'the link is used up');

  const again = await post({ decision: 'reject', link_token: token });
  assert.equal(again.status, 409);
  assert.equal((await again.json()).code, 'link_used');
  assert.equal(decisions.length, 1, 'a used link decides nothing');
});

test('an email link refuses someone signed in as another person, the same 404 as an unknown link', async () => {
  const { token } = newLinkToken();
  seed(linkRow(token));
  signedIn = { id: 'u-admin' };
  try {
    const res = await post({ decision: 'approve', link_token: token });
    assert.equal(res.status, 404);
    const unknown = await post({ decision: 'approve', link_token: newLinkToken().token });
    assert.equal(unknown.status, 404);
    assert.equal(decisions.length, 0);
  } finally {
    signedIn = { id: 'u-owner' };
  }
});

test('no session: the link alone decides nothing', async () => {
  const { token } = newLinkToken();
  seed(linkRow(token));
  signedIn = null;
  try {
    const res = await post({ decision: 'reject', link_token: token });
    assert.equal(res.status, 401);
    assert.equal(decisions.length, 0);
  } finally {
    signedIn = { id: 'u-owner' };
  }
});

test('a link only works for its own send', async () => {
  const { token } = newLinkToken();
  seed(linkRow(token));
  const res = await post({ decision: 'approve', link_token: token }, OTHER);
  assert.equal(res.status, 404);
  assert.equal(decisions.length, 0);
});

test('an expired link is refused', async () => {
  const { token } = newLinkToken();
  seed(linkRow(token, { expires_at: new Date(Date.now() - 1000).toISOString() }));
  const res = await post({ decision: 'approve', link_token: token });
  assert.equal(res.status, 409);
  assert.equal(decisions.length, 0);
});

test('a Slack link: any owner or admin decides as `slack`; a member still cannot', async () => {
  const { token } = newLinkToken();
  seed(linkRow(token, { user_id: null, channel: 'slack' }));
  signedIn = { id: 'u-member' };
  try {
    const member = await post({ decision: 'approve', link_token: token });
    assert.equal(member.status, 403, 'the role rule still applies');
    signedIn = { id: 'u-admin' };
    const admin = await post({ decision: 'reject', link_token: token });
    assert.equal(admin.status, 200);
    assert.deepEqual(decisions, [{ userId: 'u-admin', decision: 'reject', via: 'slack' }]);
  } finally {
    signedIn = { id: 'u-owner' };
  }
});

test('without a link token the review page decides as before', async () => {
  seed(linkRow(newLinkToken().token));
  const res = await post({ decision: 'approve' });
  assert.equal(res.status, 200);
  assert.deepEqual(decisions, [{ userId: 'u-owner', decision: 'approve', via: 'review_page' }]);
});
