// ---------------------------------------------------------------------------
// /api/approvals/settings: the active workspace's approval window and
// fan-out limit (MCPE-17).
//
//   GET  any member reads both, plus canEdit
//   PUT  owner/admin, same origin, JSON: windowHours one of 24/72/168/336,
//        fanoutRecipientLimit 5..500; every change is a workspace_audit_events row
//
// Run: npm run test:approvals
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { NextRequest } from 'next/server';

/* eslint-disable @typescript-eslint/no-explicit-any */

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

let signedIn = true;
let role: string | null = 'owner';
let stored: unknown = 24;
let storedLimit: unknown = null;
let writes: Array<Record<string, unknown>> = [];
let audits: Array<Record<string, unknown>> = [];

nodeMock.module('@/lib/supabase/server', {
  namedExports: {
    createClient: async () => ({ auth: { getUser: async () => ({ data: { user: signedIn ? { id: 'user-1' } : null } }) } }),
  },
});
nodeMock.module('@/lib/workspace/active', { namedExports: { resolveActiveWorkspaceId: async () => 'ws-1' } });
nodeMock.module('@/lib/workspace/roles', {
  namedExports: {
    fetchWorkspaceRole: async () => role,
    canManageWorkspace: (r: string | null) => r === 'owner' || r === 'admin',
  },
});
nodeMock.module('@/lib/workspace/audit-events', {
  namedExports: { recordWorkspaceAuditEvent: async (_db: unknown, input: Record<string, unknown>) => (audits.push(input), true) },
});
nodeMock.module('@/lib/supabase/service', {
  namedExports: {
    createServiceRoleClient: () => ({
      from(table: string) {
        assert.equal(table, 'workspaces');
        let patch: Record<string, unknown> | null = null;
        const b: any = {};
        const chain = () => b;
        Object.assign(b, {
          select: chain,
          eq: chain,
          is: chain,
          update: (p: Record<string, unknown>) => { patch = p; return b; },
          maybeSingle: async () => {
            if (patch) {
              writes.push(patch);
              if ('approval_window_hours' in patch) stored = patch.approval_window_hours;
              if ('fanout_recipient_limit' in patch) storedLimit = patch.fanout_recipient_limit;
            }
            return { data: { approval_window_hours: stored, fanout_recipient_limit: storedLimit }, error: null };
          },
        });
        return b;
      },
    }),
  },
});

const route = (await import('./route.ts')) as any;

function put(body: unknown, headers: Record<string, string> = {}) {
  return route.PUT(new NextRequest('https://mcpemails.com/api/approvals/settings', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', origin: 'https://mcpemails.com', host: 'mcpemails.com', ...headers },
    body: JSON.stringify(body),
  }));
}

function reset() {
  signedIn = true; role = 'owner'; stored = 24; storedLimit = null; writes = []; audits = [];
}

test('GET: a member reads the window and may not edit it', async () => {
  reset(); role = 'member'; stored = 168;
  const body = await (await route.GET()).json();
  assert.deepEqual(body, { windowHours: 168, fanoutRecipientLimit: 25, canEdit: false });
});

test('GET: an unknown stored value reads as the 24h default', async () => {
  reset(); stored = null;
  assert.equal((await (await route.GET()).json()).windowHours, 24);
});

test('GET: no session is 401', async () => {
  reset(); signedIn = false;
  assert.equal((await route.GET()).status, 401);
});

test('PUT: an owner sets 7 days, and the change is audited', async () => {
  reset();
  const res = await put({ windowHours: 168 });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { windowHours: 168, fanoutRecipientLimit: 25 });
  assert.deepEqual(writes, [{ approval_window_hours: 168 }]);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].kind, 'approval_window_changed');
  assert.deepEqual(audits[0].details, { from_hours: 24, to_hours: 168 });
});

test('PUT: saving the same value writes no audit row', async () => {
  reset(); stored = 72;
  assert.equal((await put({ windowHours: 72 })).status, 200);
  assert.equal(audits.length, 0);
});

test('PUT: a member is refused and nothing is written', async () => {
  reset(); role = 'member';
  const res = await put({ windowHours: 336 });
  assert.equal(res.status, 403);
  assert.equal(writes.length, 0);
});

test('PUT: a value outside the four windows is 400', async () => {
  for (const windowHours of [0, 48, 1000, '168', null]) {
    reset();
    const res = await put({ windowHours });
    assert.equal(res.status, 400, String(windowHours));
    assert.equal(writes.length, 0);
  }
});

test('PUT: a cross-origin request is refused', async () => {
  reset();
  const res = await put({ windowHours: 168 }, { origin: 'https://evil.example' });
  assert.equal(res.status, 403);
  assert.equal(writes.length, 0);
});

// ── Fan-out limit (MCPE-17) ─────────────────────────────────────────────────

test('GET: a limit support set by hand is shown as stored', async () => {
  reset(); storedLimit = 1000;
  assert.equal((await (await route.GET()).json()).fanoutRecipientLimit, 1000);
});

test('PUT: an admin raises the limit to 100; only that column is written, and it is audited', async () => {
  reset(); role = 'admin';
  const res = await put({ fanoutRecipientLimit: 100 });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { windowHours: 24, fanoutRecipientLimit: 100 });
  assert.deepEqual(writes, [{ fanout_recipient_limit: 100 }]);
  assert.equal(audits.length, 1);
  assert.equal(audits[0].kind, 'fanout_limit_changed');
  assert.deepEqual(audits[0].details, { from: 25, to: 100 });
});

test('PUT: choosing the default stores NULL so the server default applies', async () => {
  reset(); storedLimit = 100;
  const res = await put({ fanoutRecipientLimit: 25 });
  assert.equal(res.status, 200);
  assert.deepEqual(writes, [{ fanout_recipient_limit: null }]);
  assert.deepEqual(audits[0].details, { from: 100, to: 25 });
});

test('PUT: saving the same limit writes no audit row', async () => {
  reset(); storedLimit = 100;
  assert.equal((await put({ fanoutRecipientLimit: 100 })).status, 200);
  assert.equal(audits.length, 0);
});

test('PUT: a limit outside 5..500 or not a whole number is 400', async () => {
  for (const fanoutRecipientLimit of [0, 4, 501, 10000, 50.5, '100', null]) {
    reset();
    const res = await put({ fanoutRecipientLimit });
    assert.equal(res.status, 400, String(fanoutRecipientLimit));
    assert.equal((await res.json()).error_code, 'invalid_fanout_limit');
    assert.equal(writes.length, 0);
  }
});

test('PUT: a member cannot change the limit', async () => {
  reset(); role = 'member';
  assert.equal((await put({ fanoutRecipientLimit: 100 })).status, 403);
  assert.equal(writes.length, 0);
});

test('PUT: an empty body is 400', async () => {
  reset();
  const res = await put({});
  assert.equal(res.status, 400);
  assert.equal(writes.length, 0);
});
