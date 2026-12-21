import assert from 'node:assert/strict';
import test from 'node:test';
import { assistants, inboxStatus, initialSetup, reduceSetup, liveInboxStatus, setupRoutes, setupPages } from '../src/onboarding/model.ts';
import { desktopInstructions, instructions, testPrompt } from '../src/onboarding/instructions.ts';
import { stagingServer } from '../src/onboarding/services.ts';

test('back and resume retain a selected guide without making it the assistant picker', () => {
  for (const signedIn of [true, false]) {
    const start = initialSetup(signedIn);
    const picker = reduceSetup(start, { type: 'skip' });
    const deferred = reduceSetup(picker, { type: 'skip' });
    assert.deepEqual(setupPages(deferred), [start, picker, deferred]);
    assert.equal(deferred.assistant, null);
    for (const assistant of assistants) {
      const guide = reduceSetup(picker, { type: 'assistant', assistant });
      const end = reduceSetup(guide, { type: 'next' });
      assert.deepEqual(setupPages(guide), [start, picker, guide]);
      assert.deepEqual(setupPages(end), [start, picker, guide, end]);
      assert.equal(end.step, 'approvals');
    }
  }
});

test('only explicit positive inbox evidence is connected', () => {
  for (const state of ['error', 'unknown', 'loading'] as const) assert.equal(inboxStatus(state), state);
  assert.equal(inboxStatus({ mailboxConnected: false }), 'missing');
  assert.equal(inboxStatus({ mailboxConnected: true }), 'connected');
});

test('desktop instructions use staging and contain a check the user can run', () => {
  for (const assistant of assistants) {
    const message = desktopInstructions(assistant);
    assert(message.includes(stagingServer));
    assert(message.includes(assistant === 'API / curl' ? 'inbox_list' : testPrompt));
    assert.doesNotMatch(message, /https:\/\/mcpemails\.com|access_token|Bearer |[?&]token=/i);
  }
  assert(desktopInstructions('ChatGPT').includes('https://chatgpt.com/plugins'));
  for (const name of ['Claude Code', 'Gemini CLI'] as const) {
    assert.match(desktopInstructions(name), /project folder/);
    assert.match(desktopInstructions(name), /in that folder/);
    assert.match(instructions[name].command!, /--transport http mcpemails/);
  }
  assert.deepEqual(JSON.parse(instructions.Cursor.command!), { mcpServers: { mcpemails: { url: stagingServer } } });
  assert(desktopInstructions('Codex').includes('codex mcp login mcpemails'));
});

test('dashboard only confirms inboxes from a fresh active mailbox', () => {
  const connected = [{ status: 'expired' }, { status: 'active' }];
  assert.equal(liveInboxStatus(connected, false, false), 'connected');
  assert.equal(liveInboxStatus(connected, true, false), 'error');
  assert.equal(liveInboxStatus(connected, false, true), 'loading');
  assert.equal(liveInboxStatus([], false, false), 'missing');
  assert.equal(liveInboxStatus([{ status: 'pending' }], false, false), 'missing');
});

test('resuming live setup drops saved native vendor guides and never launches on mount', () => {
  const end = { signedIn: true, step: 'approvals', assistant: 'Claude' } as const;
  assert.deepEqual(setupRoutes(end), [
    { name: 'Setup', params: initialSetup(true) },
    { name: 'Setup', params: { signedIn: true, step: 'assistant', assistant: null } },
    { name: 'Setup', params: { ...end, assistant: null } },
  ]);
});
