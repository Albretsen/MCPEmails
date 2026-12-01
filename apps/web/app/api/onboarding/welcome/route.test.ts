// ---------------------------------------------------------------------------
// GET and POST /api/onboarding/welcome
//
// Pins: only a recent, non-owner member of the active workspace is eligible;
// every query is scoped to that workspace AND this person; the AI step counts
// only this person's keys and calls (never a colleague's, never an automation
// run, never a call from before they joined); actions are saved per workspace
// in user_metadata and dismissal turns the next GET off.
//
// Run: npm run test:welcome-route
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

type Row = Record<string, unknown>;
let user: { id: string; user_metadata: Record<string, unknown> } | null = null;
let activeWorkspace: string | null = null;
let tables: Record<string, Row[]> = {};
let queriedWorkspaceIds: unknown[] = [];

function query(table: string) {
  const filters: Array<(r: Row) => boolean> = [];
  let order: { col: string; asc: boolean } | null = null;
  let limit = Infinity;
  let head = false;
  const b: Record<string, unknown> = {};
  const rows = () => {
    let out = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
    if (order) {
      const { col, asc } = order;
      out = [...out].sort((x, y) => (String(x[col]) < String(y[col]) ? -1 : 1) * (asc ? 1 : -1));
    }
    return out.slice(0, limit);
  };
  b.select = (_cols: string, opts?: { head?: boolean }) => { head = Boolean(opts?.head); return b; };
  b.eq = (c: string, v: unknown) => {
    if (c === 'workspace_id' || (table === 'workspaces' && c === 'id')) queriedWorkspaceIds.push(v);
    filters.push((r) => r[c] === v);
    return b;
  };
  b.is = (c: string, v: unknown) => { filters.push((r) => (r[c] ?? null) === v); return b; };
  b.gte = (c: string, v: string) => { filters.push((r) => String(r[c]) >= v); return b; };
  b.not = (c: string, op: string, v: string) => {
    assert.equal(op, 'like');
    const prefix = v.replace(/%$/, '');
    filters.push((r) => !String(r[c] ?? '').startsWith(prefix));
    return b;
  };
  b.order = (col: string, o: { ascending: boolean }) => { order = { col, asc: o.ascending }; return b; };
  b.limit = (n: number) => { limit = n; return b; };
  b.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null });
  b.then = (resolve: (v: unknown) => unknown) => {
    const r = rows();
    return resolve(head ? { count: r.length, data: null, error: null } : { data: r, error: null });
  };
  return b;
}

const userClient = {
  auth: {
    getUser: async () => ({ data: { user } }),
    updateUser: async ({ data }: { data: Record<string, unknown> }) => {
      if (user) user.user_metadata = { ...user.user_metadata, ...data };
      return { error: null };
    },
  },
};

nodeMock.module('@/lib/supabase/server', { namedExports: { createClient: async () => userClient } });
nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => ({ from: query }) } });
nodeMock.module('@/lib/workspace/active', { namedExports: { resolveActiveWorkspaceId: async () => activeWorkspace } });
nodeMock.module('next/server', {
  namedExports: { NextResponse: { json: (body: unknown, init?: ResponseInit) => Response.json(body, init) } },
});

const { GET, POST } = await import('./route.ts');

const ago = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

function reset() {
  user = { id: 'newbie', user_metadata: {} };
  activeWorkspace = 'ws-team';
  queriedWorkspaceIds = [];
  tables = {
    workspaces: [
      { id: 'ws-team', owner_id: 'boss', display_name: 'Acme', deleted_at: null },
      { id: 'ws-own', owner_id: 'newbie', display_name: 'Mine', deleted_at: null },
    ],
    workspace_members: [
      { workspace_id: 'ws-team', user_id: 'boss', role: 'owner', joined_at: ago(200) },
      { workspace_id: 'ws-team', user_id: 'newbie', role: 'member', joined_at: ago(1) },
      { workspace_id: 'ws-own', user_id: 'newbie', role: 'owner', joined_at: ago(1) },
    ],
    api_keys: [
      { workspace_id: 'ws-team', created_by: 'boss', deleted_at: null },
      { workspace_id: 'ws-own', created_by: 'newbie', deleted_at: null },
    ],
    activity_log: [
      { workspace_id: 'ws-team', user_id: 'boss', tool_name: 'email_read', created_at: ago(0.5) },
      { workspace_id: 'ws-own', user_id: 'newbie', tool_name: 'email_read', created_at: ago(0.5) },
      { workspace_id: 'ws-team', user_id: 'newbie', tool_name: 'triage_move', created_at: ago(0.5) },
      { workspace_id: 'ws-team', user_id: 'newbie', tool_name: 'email_read', created_at: ago(30) },
    ],
  };
}

function post(body: unknown, contentType = 'application/json') {
  return POST(new Request('https://x.test/api/onboarding/welcome', {
    method: 'POST',
    headers: { 'content-type': contentType },
    body: JSON.stringify(body),
  }) as never);
}

test('GET: a new member gets the checklist facts, nothing from colleagues, automations or other workspaces', async () => {
  reset();
  const res = await GET();
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, {
    eligible: true,
    workspaceId: 'ws-team',
    workspaceName: 'Acme',
    role: 'member',
    flags: {},
    aiConnected: false,
    firstCallAt: null,
  });
  assert.equal(queriedWorkspaceIds.every((id) => id === 'ws-team'), true, 'never queries another workspace');
});

test('GET: their own key turns on aiConnected; their own call sets firstCallAt', async () => {
  reset();
  tables.api_keys.push({ workspace_id: 'ws-team', created_by: 'newbie', deleted_at: null });
  let body = await (await GET()).json();
  assert.equal(body.aiConnected, true);
  assert.equal(body.firstCallAt, null);

  const at = ago(0.1);
  tables.activity_log.push({ workspace_id: 'ws-team', user_id: 'newbie', tool_name: 'inbox_list', created_at: at });
  body = await (await GET()).json();
  assert.equal(body.firstCallAt, at);
});

test('GET: a revoked key does not count, but a call made with it does', async () => {
  reset();
  tables.api_keys.push({ workspace_id: 'ws-team', created_by: 'newbie', deleted_at: ago(0) });
  assert.equal((await (await GET()).json()).aiConnected, false);
  tables.activity_log.push({ workspace_id: 'ws-team', user_id: 'newbie', tool_name: 'inbox_list', created_at: ago(0.2) });
  assert.equal((await (await GET()).json()).aiConnected, true);
});

test('GET: the owner, an old member and a dismissed card are not eligible', async () => {
  reset();
  activeWorkspace = 'ws-own';
  assert.deepEqual(await (await GET()).json(), { eligible: false });

  reset();
  tables.workspace_members[1].joined_at = ago(45);
  assert.deepEqual(await (await GET()).json(), { eligible: false });

  reset();
  user!.user_metadata = { welcome_checklist: { 'ws-team': { dismissed: true } } };
  assert.deepEqual(await (await GET()).json(), { eligible: false });
});

test('GET: no membership or a deleted workspace is not eligible', async () => {
  reset();
  tables.workspace_members = tables.workspace_members.filter((m) => !(m.workspace_id === 'ws-team' && m.user_id === 'newbie'));
  assert.deepEqual(await (await GET()).json(), { eligible: false });
  reset();
  tables.workspaces[0].deleted_at = ago(0);
  assert.deepEqual(await (await GET()).json(), { eligible: false });
  reset();
  activeWorkspace = null;
  assert.deepEqual(await (await GET()).json(), { eligible: false });
});

test('GET and POST: signed out is 401', async () => {
  reset();
  user = null;
  assert.equal((await GET()).status, 401);
  assert.equal((await post({ action: 'dismiss' })).status, 401);
});

test('POST: actions are saved for this workspace only, other metadata untouched', async () => {
  reset();
  user!.user_metadata = { full_name: 'Ada', welcome_checklist: { 'ws-older': { accessSeen: true } } };
  let res = await post({ action: 'access_seen' });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).flags, { accessSeen: true });
  res = await post({ action: 'skip_mailbox' });
  assert.deepEqual((await res.json()).flags, { accessSeen: true, mailboxSkipped: true });
  assert.deepEqual(user!.user_metadata.welcome_checklist, {
    'ws-older': { accessSeen: true },
    'ws-team': { accessSeen: true, mailboxSkipped: true },
  });
  assert.equal(user!.user_metadata.full_name, 'Ada');
  assert.deepEqual((await (await GET()).json()).flags, { accessSeen: true, mailboxSkipped: true });
});

test('POST: dismiss turns the next GET off', async () => {
  reset();
  assert.equal((await post({ action: 'dismiss' })).status, 200);
  assert.deepEqual(await (await GET()).json(), { eligible: false });
});

test('POST: unknown action is 400, a non-JSON body is 415, no workspace is 404', async () => {
  reset();
  assert.equal((await post({ action: 'make_me_owner' })).status, 400);
  assert.equal((await post({})).status, 400);
  assert.equal((await post({ action: 'dismiss' }, 'text/plain')).status, 415);
  activeWorkspace = null;
  assert.equal((await post({ action: 'dismiss' })).status, 404);
  assert.deepEqual(user!.user_metadata, {}, 'nothing saved on any refusal');
});
