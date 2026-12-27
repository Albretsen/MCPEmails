import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test, { beforeEach, mock } from 'node:test';
import { FakeSupabase } from '@/lib/billing/fake-supabase';

const moduleMock = mock as unknown as {
  module(specifier: string, options: { namedExports: Record<string, unknown> }): void;
};
const actor = { userId: 'owner', workspaceId: 'workspace' };
const id = '11111111-1111-4111-8111-111111111111';
const inboxId = '22222222-2222-4222-8222-222222222222';
const token = 'a2a_' + 'c'.repeat(64);
const send = { kind: 'send', text: 'Sample job body', messageId: 'id1' } as const;
let db: FakeSupabase;
let enabled: boolean;
let changed: boolean;
let limited: boolean;
let authorized: boolean;
let interrupted: boolean;
let writes: number;
let deferred: (() => Promise<void>)[];

moduleMock.module('next/server', { namedExports: { after: (run: () => Promise<void>) => deferred.push(run) } });
moduleMock.module('./gate.ts', { namedExports: { a2aEnabled: () => enabled } });
moduleMock.module('@/lib/rate-limit', { namedExports: { checkRateLimit: () => limited } });
moduleMock.module('@/lib/supabase/service', { namedExports: { createServiceRoleClient: () => db } });
moduleMock.module('@/lib/supabase/server', { namedExports: {
  createClient: async () => Object.assign(db, { auth: { getUser: () => ({ data: { user: { id: actor.userId } } }) } }),
} });
moduleMock.module('@/lib/workspace/active', { namedExports: { resolveActiveWorkspaceId: () => actor.workspaceId } });
moduleMock.module('./mail.ts', { namedExports: {
  listInboxes: () => authorized ? [{ id: inboxId, email: 'box@example.invalid' }] : [],
  listMessages: () => [],
  readSource: () => ({ id: 'source', sourceHash: changed ? 'changed' : 'a'.repeat(64) }),
  saveReply: async () => { writes++; if (interrupted) throw Error('provider details'); },
} });

const { runAgentOperation: run, cancelGrant, listJobs } = await import('./service.ts');
const { POST } = await import('../../../app/api/a2a/handoffs/route.ts');
const table = 'a2a_reply_handoffs';
const row = () => db.table(table)[0];
beforeEach(() => {
  enabled = authorized = true;
  changed = interrupted = limited = false;
  deferred = [];
  writes = 0;
  db = new FakeSupabase();
  db.seed('workspaces', [{ id: actor.workspaceId, owner_id: actor.userId }]);
  db.seed(table, [{
    id, workspace_id: actor.workspaceId, user_id: actor.userId, inbox_id: inboxId,
    token_hash: createHash('sha256').update(token).digest('hex'), state: 'ready',
    expires_at: new Date(Date.now() + 100000).toISOString(),
    source_hash: 'a'.repeat(64), source_id: 'source', agent: 'demo', reference: null,
  }]);
});

test('a race makes at most one write, a new transport ID replays the receipt, a changed answer is refused', async () => {
  await Promise.all([run(token, send), run(token, send)]);
  assert.equal(writes, 1);
  const result = await run(token, { ...send, messageId: 'id2' });
  assert.deepEqual(result, { ok: true, task: { id, state: 'completed', updatedAt: row().updated_at } });
  assert.deepEqual(await run(token, { ...send, text: 'revised' }), { ok: false, error: 'conflict' });
  assert.equal(await cancelGrant(actor, id), null);
  assert.equal(writes, 1);
  assert.ok(!JSON.stringify(row()).includes(send.text));
  assert.ok(!JSON.stringify(row()).includes(token));
});

test('tenant and actor scoping, revocation, unknown task and expiry', async () => {
  assert.deepEqual(await listJobs({ ...actor, userId: 'other' }, [inboxId]), []);
  assert.equal(await cancelGrant({ ...actor, workspaceId: 'other' }, id), null);
  assert.deepEqual(await run(token, { kind: 'get', id: 'other' }), { ok: false, error: 'not_found' });
  assert.deepEqual(await run(token, { ...send, taskId: 'other' }), { ok: false, error: 'not_found' });
  assert.deepEqual(await run(token, { ...send, contextId: 'another' }), { ok: false, error: 'not_found' });
  assert.equal((await cancelGrant(actor, id))?.state, 'canceled');
  assert.equal((await run(token, send)).ok, false);
  Object.assign(row(), { state: 'ready', expires_at: new Date(0).toISOString() });
  assert.equal((await run(token, send)).ok, false);
  assert.equal((await listJobs(actor, [inboxId]))[0].state, 'expired');
  assert.equal(writes, 0);
});

test('agent cannot submit when disabled, rate limited or access was removed', async () => {
  enabled = false;
  assert.equal((await run(token, send)).ok, false);
  enabled = true;
  limited = true;
  assert.deepEqual(await run(token, send), { ok: false, error: 'rate_limited' });
  limited = false;
  authorized = false;
  assert.equal((await run(token, send)).ok, false);
  assert.equal(writes, 0);
});

test('deferred execution checks the source again and rejects stale mail', async () => {
  const first = await run(token, { ...send, returnImmediately: true });
  assert.equal(first.ok && first.task.state, 'working');
  assert.equal(writes, 0);
  changed = true;
  await deferred[0]();
  assert.equal(row().state, 'failed');
  assert.equal(writes, 0);
});

test('an interrupted provider write is never retried automatically', async () => {
  interrupted = true;
  await run(token, send);
  interrupted = false;
  const retry = await run(token, send);
  assert.equal(retry.ok && retry.task.state, 'uncertain');
  assert.equal(writes, 1);
});

test('dashboard requires staging and same origin, rejects changed recipients and malformed input', async () => {
  function post(payload: object, origin = 'https://staging.mcpemails.com') {
    return POST(new Request('https://staging.mcpemails.com/api/a2a/handoffs', {
      method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(payload),
    }));
  }
  enabled = false;
  assert.equal((await post({ action: 'list' })).status, 404);
  enabled = true;
  assert.equal((await post({ action: 'list' }, 'https://other.invalid')).status, 403);
  assert.equal((await post({ action: 'list' })).status, 200);
  assert.equal((await post({ action: 'create', inboxId })).status, 400);
  changed = true;
  assert.equal((await post({ action: 'create', inboxId, messageId: 'source', sourceHash: 'a'.repeat(64), agent: 'Test' })).status, 409);
  assert.equal(db.table(table).length, 1);
  assert.equal(writes, 0);
});
