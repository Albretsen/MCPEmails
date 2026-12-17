import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readAssistant, needsAssistant } from '../src/onboarding/assistantStatus.ts';

const user = { id: 'actor' };
const workspaceId = 'workspace';
const assistant = { client: 'claude_code', connectedAt: '2026-12-14T10:00:00.123Z' };
const probe = (result: unknown, signal = new AbortController().signal) => readAssistant({
  userId: user.id,
  async request<T>(path: string, options?: { method?: string; signal?: AbortSignal }) {
    assert.equal(path, '/assistant');
    assert.deepEqual(options, { method: 'GET', signal });
    return result as T;
  },
}, workspaceId, signal);

test('assistant status distinguishes missing activity from a validated tool call', async () => {
  assert.ok(needsAssistant(await probe({ user, workspaceId })));
  assert.ok(!needsAssistant(undefined));
  assert.ok(!needsAssistant(await probe({ user, workspaceId, assistant })));
  assert.ok(!needsAssistant(await probe({ user, workspaceId, initialized: ['claude', 'chatgpt'] })));
  assert.deepEqual(await probe({ user, workspaceId, assistant }), { initialized: [], assistant });
});

test('reject stale workspace, identity, malformed client/time and late responses', async () => {
  for (const change of [
    { user: { id: 'other' } }, { workspaceId: 'other' }, { assistant: null },
    { initialized: null }, { initialized: 'claude' }, { initialized: ['claude', 'invalid'] },
    { assistant: { ...assistant, client: 'raw name' } }, { assistant: { ...assistant, connectedAt: 'today' } },
  ]) await assert.rejects(probe({ user, workspaceId, assistant, ...change }));
  const controller = new AbortController();
  const result = probe({ user, workspaceId, assistant }, controller.signal);
  controller.abort();
  await assert.rejects(result);
});
