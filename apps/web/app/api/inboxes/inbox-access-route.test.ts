// ---------------------------------------------------------------------------
// PUT /api/inboxes/[id]/access: who can read and who can send from a company
// mailbox (MCPE-3, migration 20261201220000_mailbox_access_read_send).
//
//   - owner and admin only; a member gets 403 on a company mailbox;
//   - a personal mailbox, a missing one and one outside the caller's
//     workspaces are all 404 (no oracle), before any write;
//   - the body is a PATCH: everyone_access (optional) and grants (optional,
//     null removes a person's row); bad shapes are 400 before any read;
//   - set_inbox_access() is called once with the caller as actor, and its
//     P0001 refusals map to 404 / 403 / 400;
//   - one 'inbox_access_changed' audit event when something changed, none
//     when nothing did;
//   - PUT is the only exported method (anything else is 405 from Next.js).
//
// Run: npm run test:inbox-access-route
// (Outside [id]/ because node --test reads its arguments as globs, and `[id]`
// is a character class.)
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

const nodeMock = mock as unknown as {
  module: (specifier: string, options: { namedExports?: Record<string, unknown> }) => void;
};

const WS = '11111111-1111-4111-8111-111111111111';
const INBOX = '22222222-2222-4222-8222-222222222222';
const ME = '00000000-0000-4000-8000-0000000000a1';
const KARI = '00000000-0000-4000-8000-0000000000a2';

interface World {
  role: string | null;
  inbox: Record<string, unknown> | null;
  rpcs: Array<{ name: string; args: Record<string, unknown> }>;
  rpcAnswer: { data: unknown; error: { message: string } | null };
  saved: { everyone_access: string | null; grants: Array<{ user_id: string; access: string }> };
  events: Array<Record<string, unknown>>;
  reads: string[];
}
let world: World;

function reset(overrides: Partial<World> = {}): void {
  world = {
    role: 'admin',
    inbox: { id: INBOX, workspace_id: WS, visibility: 'company', email_address: 'support@example.test' },
    rpcs: [],
    rpcAnswer: {
      data: { inbox_id: INBOX, email_address: 'support@example.test', everyone: null, changes: [{ user_id: KARI, from: null, to: 'read' }], self: false },
      error: null,
    },
    saved: { everyone_access: 'send', grants: [{ user_id: KARI, access: 'read' }] },
    events: [],
    reads: [],
    ...overrides,
  };
}
reset();

function client(kind: 'user' | 'service') {
  return {
    auth: { getUser: async () => ({ data: { user: { id: ME } }, error: null }) },
    rpc: async (name: string, args: Record<string, unknown>) => {
      assert.equal(kind, 'service', 'set_inbox_access is service-role only');
      world.rpcs.push({ name, args });
      return world.rpcAnswer;
    },
    from(table: string) {
      world.reads.push(`${kind}:${table}`);
      const b: Record<string, unknown> = {};
      const terminal = async () => {
        if (table === 'workspace_members') return { data: world.role ? { role: world.role } : null, error: null };
        if (table === 'inboxes' && kind === 'service') {
          // First read: the mailbox; after the RPC: the saved everyone level.
          return world.rpcs.length ? { data: { everyone_access: world.saved.everyone_access }, error: null } : { data: world.inbox, error: null };
        }
        return { data: null, error: null };
      };
      Object.assign(b, {
        select: () => b,
        eq: () => b,
        is: () => b,
        single: terminal,
        maybeSingle: terminal,
        then: (ok: (v: unknown) => unknown) =>
          Promise.resolve(table === 'inbox_access' ? { data: world.saved.grants, error: null } : { data: null, error: null }).then(ok),
      });
      return b;
    },
  };
}

const realNextServer = await import('next/server');
nodeMock.module('next/server', {
  namedExports: { NextRequest: realNextServer.NextRequest, NextResponse: realNextServer.NextResponse, after: () => {} },
});
nodeMock.module('@/lib/supabase/server', { namedExports: { createClient: async () => client('user') } });
nodeMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => client('service') } });
nodeMock.module('@/lib/workspace/audit-events', {
  namedExports: {
    recordWorkspaceAuditEvent: async (_db: unknown, event: Record<string, unknown>) => {
      world.events.push(event);
      return true;
    },
  },
});

const route = await import('./[id]/access/route.ts');

const put = (body: unknown, opts: { id?: string; headers?: Record<string, string> } = {}) =>
  route.PUT(
    new realNextServer.NextRequest(new URL(`/api/inboxes/${opts.id ?? INBOX}/access`, 'https://mcpemails.com'), {
      method: 'PUT',
      headers: { 'content-type': 'application/json', origin: 'https://mcpemails.com', ...(opts.headers ?? {}) },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: opts.id ?? INBOX }) },
  );

test('PUT is the only exported method (GET, POST, PATCH, DELETE are 405 from Next.js)', () => {
  const methods = Object.keys(route).filter((k) => /^[A-Z]+$/.test(k)).sort();
  assert.deepEqual(methods, ['PUT']);
  for (const m of ['GET', 'POST', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']) assert.equal((route as Record<string, unknown>)[m], undefined, m);
});

test('an admin sets "Kari can read but cannot send": one RPC call, one audit event, the saved state back', async () => {
  reset();
  const res = await put({ grants: [{ user_id: KARI, access: 'read' }] });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { everyone_access: 'send', grants: [{ user_id: KARI, access: 'read' }] });
  assert.deepEqual(world.rpcs, [{
    name: 'set_inbox_access',
    args: { p_inbox_id: INBOX, p_actor: ME, p_set_everyone: false, p_everyone: null, p_grants: [{ user_id: KARI, access: 'read' }] },
  }]);
  assert.deepEqual(world.events, [{
    workspaceId: WS,
    actorUserId: ME,
    kind: 'inbox_access_changed',
    target: INBOX,
    details: { inbox: 'support@example.test', changes: [{ user_id: KARI, from: null, to: 'read' }], self: false },
  }]);
});

test('the everyone level and an admin adding themselves are both in the audit event', async () => {
  reset({
    role: 'owner',
    rpcAnswer: {
      data: { inbox_id: INBOX, email_address: 'support@example.test', everyone: { from: 'send', to: null }, changes: [{ user_id: ME, from: null, to: 'send' }], self: true },
      error: null,
    },
  });
  const res = await put({ everyone_access: null, grants: [{ user_id: ME, access: 'send' }] });
  assert.equal(res.status, 200);
  assert.equal(world.rpcs[0].args.p_set_everyone, true);
  assert.equal(world.rpcs[0].args.p_everyone, null);
  assert.deepEqual(world.events[0].details, {
    inbox: 'support@example.test',
    everyone: { from: 'send', to: null },
    changes: [{ user_id: ME, from: null, to: 'send' }],
    self: true,
  });
});

test('nothing changed: no audit event', async () => {
  reset({ rpcAnswer: { data: { inbox_id: INBOX, email_address: 'x', everyone: null, changes: [], self: false }, error: null } });
  assert.equal((await put({ everyone_access: 'send' })).status, 200);
  assert.equal(world.events.length, 0);
});

test('a member is refused on a company mailbox; a personal, missing or foreign mailbox is 404', async () => {
  reset({ role: 'member' });
  const member = await put({ everyone_access: 'read' });
  assert.equal(member.status, 403);
  assert.equal((await member.json()).error_code, 'not_admin');

  for (const role of ['owner', 'admin']) {
    reset({ role, inbox: { id: INBOX, workspace_id: WS, visibility: 'private', email_address: 'me@example.test' } });
    assert.equal((await put({ everyone_access: 'read' })).status, 404, `personal, ${role}`);
  }
  reset({ inbox: null });
  assert.equal((await put({ everyone_access: 'read' })).status, 404, 'missing');
  reset({ role: null });
  assert.equal((await put({ everyone_access: 'read' })).status, 404, 'not a member of its workspace');
  reset();
  assert.equal((await put({ everyone_access: 'read' }, { id: 'not-a-uuid' })).status, 404, 'not an id');
  assert.equal(world.rpcs.length, 0);
});

test('cross-site, non-JSON and bad bodies are refused before any read', async () => {
  reset();
  assert.equal((await put({ everyone_access: 'read' }, { headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await put({ everyone_access: 'read' }, { headers: { 'content-type': 'text/plain' } })).status, 403);
  for (const body of [
    'not json',
    [],
    {},
    { everyone_access: 'everyone' },
    { grants: 'all' },
    { grants: [{ user_id: KARI, access: 'admin' }] },
    { grants: [{ user_id: 'kari', access: 'read' }] },
    { grants: [{ user_id: KARI, access: 'read' }, { user_id: KARI, access: 'send' }] },
  ]) {
    assert.equal((await put(body)).status, 400, JSON.stringify(body));
  }
  assert.deepEqual(world.reads, []);
  assert.equal(world.rpcs.length, 0);
});

test('set_inbox_access refusals map to one-line answers and write no audit event', async () => {
  for (const [code, status] of [['not_found', 404], ['not_admin', 403], ['not_member', 400], ['bad_access', 400]] as const) {
    reset({ rpcAnswer: { data: null, error: { message: code } } });
    const res = await put({ grants: [{ user_id: KARI, access: 'send' }] });
    assert.equal(res.status, status, code);
    assert.equal((await res.json()).error_code, code);
    assert.equal(world.events.length, 0);
  }
  reset({ rpcAnswer: { data: null, error: { message: 'connection reset' } } });
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal((await put({ grants: [{ user_id: KARI, access: 'send' }] })).status, 500);
  } finally {
    console.error = original;
  }
});
