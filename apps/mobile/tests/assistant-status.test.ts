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

test('an assistant is described by its own access, with a day and never a time or a time zone', async () => {
  const { assistantState, knownAssistants } = await import('../src/onboarding/assistantStatus.ts');
  const now = new Date(2026, 11, 26, 9, 30);
  const at = (day: number, hour = 8) => new Date(2026, 11, day, hour).toISOString();
  const claude = (rest: object) => ({ initialized: [], profiles: [{ client: 'claude', inboxCount: null, ...rest }] });
  const text = (status: Parameters<typeof assistantState>[1], name: 'Claude' | 'ChatGPT' | 'Other' = 'Claude') => assistantState(name, status, now)?.text;
  assert.equal(text(claude({ authorizedAt: at(9) })), 'Connected · Not used yet');
  assert.equal(text(claude({ authorizedAt: at(9), verifiedAt: at(26) })), 'Connected · Used today');
  assert.equal(text(claude({ verifiedAt: at(25, 23) })), 'Connected · Used yesterday');
  assert.equal(text(claude({ verifiedAt: at(22) })), 'Connected · Last used Tuesday');
  assert.equal(text(claude({ verifiedAt: at(12) })), 'Connected · Last used December 12');
  // This phone’s clock is behind.
  assert.equal(text(claude({ verifiedAt: at(27) })), 'Connected · Used today');
  // A new sign-in after months of use: the use counts, whichever sign-in it came through.
  assert.equal(text({ ...claude({ authorizedAt: at(26) }), assistant: { client: 'claude', connectedAt: at(25) } }), 'Connected · Used yesterday');
  // Another assistant’s access or use says nothing about this one.
  assert.equal(text(claude({ verifiedAt: at(26) }), 'ChatGPT'), undefined);
  assert.equal(text({ initialized: ['chatgpt'], assistant: { client: 'cursor', connectedAt: at(26) } }), undefined);
  // It made contact, but nobody can say whether it was used.
  assert.deepEqual(assistantState('ChatGPT', { initialized: ['chatgpt'] }, now),
    { connected: true, used: false, scope: undefined, text: 'Connected to MCPEmails' });
  assert.equal(text({ initialized: ['other'] }, 'Other'), 'Connected to MCPEmails');
  assert.deepEqual(assistantState('Claude', { initialized: [], disconnected: ['claude'] }, now), { connected: false, text: 'No longer connected' });
  assert.equal(assistantState('Claude', undefined, now), undefined);
  assert.deepEqual(knownAssistants({ initialized: ['cursor'], disconnected: ['claude'] }, now).map(({ name }) => name), ['Cursor', 'Claude']);
  assert.deepEqual(knownAssistants({ initialized: [] }, now), []);
});

test('the page of an assistant says how many inboxes it can use, but only for a sign-in that is known', async () => {
  const { assistantState } = await import('../src/onboarding/assistantStatus.ts');
  const scope = (inboxCount: number | null) =>
    assistantState('Claude', { initialized: [], profiles: [{ client: 'claude', authorizedAt: assistant.connectedAt, inboxCount }] })?.scope;
  assert.deepEqual([scope(null), scope(1), scope(3)], ['Can use all inboxes', 'Can use 1 inbox', 'Can use 3 inboxes']);
  assert.equal(assistantState('Claude', { initialized: ['claude'] })?.scope, undefined);
});

test('connecting an assistant is only unfinished when an answer says so', async () => {
  const { unfinished } = await import('../src/onboarding/assistantStatus.ts');
  assert.equal(unfinished('Claude'), undefined);
  assert.equal(unfinished('Claude', { initialized: ['claude'] }), undefined);
  assert.equal(unfinished('Claude', { initialized: ['chatgpt'] }), 'Claude');
  assert.equal(unfinished('Claude', { initialized: [], disconnected: ['claude'] }), 'Claude');
  // It has no name to go on with.
  assert.equal(unfinished('Other', { initialized: [] }), undefined);
  assert.equal(unfinished(undefined, { initialized: [] }), undefined);
});

test('each assistant has one thing to do next, until it has been used', async () => {
  const { nextStep } = await import('../src/onboarding/assistantStatus.ts');
  const { assistants } = await import('../src/onboarding/model.ts');
  const connected = { connected: true, text: '' };
  assert.deepEqual(assistants.filter(name => nextStep(name) === 'connect'), ['Claude', 'ChatGPT', 'Muse']);
  assert.deepEqual(assistants.filter(name => nextStep(name) === 'link'), ['Cursor', 'VS Code']);
  for (const name of assistants) {
    assert.ok(nextStep(name));
    assert.equal(nextStep(name, { connected: false, text: 'No longer connected' }), nextStep(name));
    // An API key has no chat to ask in.
    assert.equal(nextStep(name, connected), name === 'API / curl' ? undefined : 'try');
    assert.equal(nextStep(name, { ...connected, used: true }), undefined);
  }
});
