import { inboxAccess, offerFirstApproval } from '../src/settings/feedState.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { prompts } from '../src/journey/funnel.ts';
import { assistantCheck, assistantStep, inboxSummary, sendingState } from '../src/onboarding/firstApproval.ts';
import type { Mailbox, Policy } from '../src/settings/contract.ts';
import { sampleSettings, type Store } from '../src/settings/presentation.ts';

const store = (policies: Policy[], chatEnabled = true): Store => {
  const data = sampleSettings();
  const mailboxes = policies.map((policy, i): Mailbox => ({ ...data.mailboxes[0], id: String(i), email: 'inbox' + i + '@example.com', policy }));
  return { data: { ...data, chatEnabled, mailboxes }, stale: false, saving: false, save: async () => true };
};

test('the assistant row names the one that works now, not one that was connected before', () => {
  const connected = { initialized: ['claude'], connected: true, connectedClient: 'chatgpt' };
  assert.deepEqual(assistantCheck({ ...connected, initialized: [] }),
    { title: 'ChatGPT', text: 'Connected to MCPEmails', action: 'open', name: 'ChatGPT' });
  assert.deepEqual(assistantCheck({ initialized: [], disconnected: ['claude'] }),
    { title: 'Connect an assistant', text: 'Claude · No longer connected', action: 'connect' });
  assert.equal(assistantCheck({ initialized: [] }).action, 'connect');
  // Before any answer nothing is claimed. The page it opens looks by itself.
  assert.deepEqual(assistantCheck(), { title: 'Assistants', action: 'connect' });
});

test('an answer from before finishes no step of the guide, it only stands in its row', () => {
  const before = { initialized: ['claude'] };
  assert.deepEqual(assistantStep({ shown: before }),
    { row: { title: 'Claude', text: 'Connected to MCPEmails', action: 'open', name: 'Claude' }, connected: false, ask: false });
  assert.deepEqual(assistantStep({ shown: before, status: { initialized: [], disconnected: ['claude'] } }).connected, false);
  const now = assistantStep({ shown: before, status: before });
  assert.deepEqual([now.connected, now.ask], [true, true]);
});

test('an inbox is only said to ask when its rule stops the email', () => {
  const said = (policy: Policy, chatEnabled = true) => {
    const state = store([policy], chatEnabled);
    return sendingState(state, state.data.mailboxes[0]);
  };
  for (const policy of ['dashboard', 'inline'] as const) assert.deepEqual([said(policy).text, said(policy, false).asks], ['Asks you first', true]);
  assert.equal(said('chat').text, 'Asks you in the chat');
  // The workspace paused the question in chat, so the email goes straight out.
  for (const state of [said('off'), said('chat', false)]) assert.deepEqual([state.text, state.asks], ['Sends without asking', false]);
  // The rule that is being saved is the one shown, as on every other page.
  const saving = store(['off']);
  saving.pendingRule = { id: '0', policy: 'dashboard', inFlight: 'dashboard' };
  assert.equal(sendingState(saving, saving.data.mailboxes[0]).text, 'Asks you first');
});

test('each inbox opens the page that changes it, and a disconnected one is never said to ask or send', () => {
  const state = store(['dashboard', 'dashboard']);
  state.data.mailboxes[1].status = 'disconnected';
  const [works, broken] = state.data.mailboxes.map(box => sendingState(state, box));
  assert.deepEqual(works.page, { name: 'Sending rule', mailboxId: '0' });
  assert.deepEqual(broken, { text: 'Disconnected', asks: false, page: { name: 'Mailbox', mailboxId: '1' } });
  assert.equal(inboxSummary(state)?.title, 'inbox0@example.com');
});

test('several inboxes in one row say how many ask first', () => {
  assert.equal(inboxSummary(store([])), undefined);
  assert.deepEqual(inboxSummary(store(['dashboard', 'chat', 'inline'])),
    { title: '3 inboxes', text: 'All ask you first', asks: true, page: { name: 'Approvals' } });
  assert.deepEqual([inboxSummary(store(['dashboard', 'off', 'off']))?.text, inboxSummary(store(['dashboard', 'off']))?.asks], ['Ask you first: 1 of 3', false]);
  assert.equal(inboxSummary(store(['off', 'chat'], false))?.text, 'All send without asking');
});

test('the question suggested after setup never asks for a real send, whatever the inbox’s rule is', () => {
  for (const prompt of Object.values(prompts)) assert.doesNotMatch(prompt.replace('Don’t send it.', ''), /\b(send|forward|delete|move)\b/i);
});

test('inbox management requires the server capability as well as write access', () => {
  assert.equal(inboxAccess({ canWrite: true }), 'unknown');
  assert.equal(inboxAccess({ canWrite: true, canManageInboxes: false }), 'restricted');
  assert.equal(inboxAccess({ canWrite: false, canManageInboxes: true }), 'restricted');
  assert.equal(inboxAccess({ canWrite: true, canManageInboxes: true }), 'allowed');
});

test('the empty feed offers practice only before setup completion with confirmed empty history', () => {
  assert.ok(offerFirstApproval(false, []));
  assert.ok(!offerFirstApproval(true, []));
  assert.ok(!offerFirstApproval(false));
  assert.ok(!offerFirstApproval(false, [{}]));
});
