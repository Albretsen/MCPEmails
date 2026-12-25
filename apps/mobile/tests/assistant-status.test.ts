import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsAssistant, readAssistantSnapshot } from '../src/onboarding/assistantStatus.ts';

const user = { id: 'actor' };
const workspaceId = 'workspace';
const assistant = { client: 'claude_code', connectedAt: '2026-12-14T10:00:00.123Z' };
const probe = (result: unknown, signal = new AbortController().signal) => readAssistantSnapshot({
  userId: user.id,
  async request<T>(path: string, options?: { method?: string; signal?: AbortSignal }) {
    assert.equal(path, '/assistant');
    assert.deepEqual(options, { method: 'GET', signal });
    return result as T;
  },
}, signal).then(({ status }) => status);

test('assistant status distinguishes missing activity from a validated tool call', async () => {
  assert.ok(needsAssistant(await probe({ user, workspaceId })));
  assert.ok(!needsAssistant(undefined));
  assert.ok(!needsAssistant(await probe({ user, workspaceId, assistant })));
  assert.ok(!needsAssistant(await probe({ user, workspaceId, initialized: ['claude', 'chatgpt'] })));
  assert.deepEqual(await probe({ user, workspaceId, assistant }), { initialized: [], assistant });
});

test('reject a missing workspace, another identity, malformed client/time and late responses', async () => {
  for (const change of [
    { user: { id: 'other' } }, { workspaceId: '' }, { assistant: null },
    { initialized: null }, { initialized: 'claude' }, { initialized: ['claude', 'invalid'] },
    { assistant: { ...assistant, client: 'raw name' } }, { assistant: { ...assistant, connectedAt: 'today' } },
  ]) await assert.rejects(probe({ user, workspaceId, assistant, ...change }));
  const controller = new AbortController();
  const result = probe({ user, workspaceId, assistant }, controller.signal);
  controller.abort();
  await assert.rejects(result);
});

test('only accepts scoped, validated connection receipts after reset', async () => {
  const connection = { ...assistant, id: 'a'.repeat(43), attempt: 'x'.repeat(43) };
  const result = { user, workspaceId, connection, milestone: { completed: true, resetAt: null } };
  assert.equal((await probe(result)).connected, true);
  for (const change of [
    { id: 'x'.repeat(42) }, { attempt: 'x'.repeat(44) }, { attempt: null }, { client: 'unknown' },
    { connectedAt: '2026-02-31T00:00:00.000Z' },
  ]) await assert.rejects(probe({ ...result, connection: { ...connection, ...change } }));
  for (const milestone of [
    undefined, { completed: false, resetAt: null }, { completed: true, resetAt: 'today' },
    { completed: true, resetAt: '2026-12-17T10:00:00.000Z' },
  ]) await assert.rejects(probe({ ...result, milestone }));
});

test('status labels use active evidence and never infer a vendor from a separate key or bare milestone', async () => {
  const { connectedAssistant, connectionLabel } = await import('../src/onboarding/assistantStatus.ts');
  assert.equal(connectedAssistant(undefined), undefined);
  const milestone = { completed: true, resetAt: null };
  assert.equal(connectedAssistant(await probe({ user, workspaceId, milestone })), undefined);
  assert.equal(connectedAssistant(await probe({ user, workspaceId, initialized: ['claude'] })), 'Claude');
  assert.equal(connectedAssistant(await probe({ user, workspaceId, assistant })), 'Claude Code');
  const status = await probe({ user, workspaceId, milestone, initialized: ['chatgpt'],
    connection: { ...assistant, id: 'a'.repeat(43), client: 'claude' } });
  assert.equal(connectedAssistant(status), 'Claude');
  assert.equal(connectionLabel(connectedAssistant(status)!), 'Claude connected');
  assert.equal(connectedAssistant({ ...status, connectedClient: 'other' }), 'Other');
  assert.equal(connectionLabel('Other'), 'Assistant connected');
});

test('per-client history rejects malformed, stale, duplicate or ambiguous receipts', async () => {
  const row = { client: 'chatgpt', authorizedAt: assistant.connectedAt, inboxCount: 1 };
  const result = { user, workspaceId, milestone: { completed: true, resetAt:'2026-01-01T00:00:00.000Z' } };
  const profile = { ...row, verifiedAt:'2026-12-16T10:00:00.123Z' };
  assert.deepEqual((await probe({ ...result, profiles:[profile] })).profiles,[profile]);
  for (const profiles of [[row,row],[{ ...row, client:'other' }],[{ ...row, inboxCount:-1 }],
    [{ ...row, verifiedAt:'2026-12-12T10:00:00.123Z' }],[{...row,authorizedAt:'2025-12-12T10:00:00.123Z'}]]) {
    await assert.rejects(probe({ ...result, profiles }));
  }
});

test('a disconnected assistant is optional, named and never counts as connected', async () => {
  const status = await probe({ user, workspaceId, disconnected: ['claude', 'chatgpt'] });
  assert.deepEqual(status.disconnected, ['claude', 'chatgpt']);
  assert.ok(needsAssistant(status));
  for (const disconnected of [null, {}, [null], ['other'], ['raw name']])
    await assert.rejects(probe({ user, workspaceId, disconnected }));
});
