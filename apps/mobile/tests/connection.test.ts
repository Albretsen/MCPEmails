import assert from 'node:assert/strict';
import test from 'node:test';
import { connectionOf, mailboxHealth, onHold } from '../src/settings/connection.ts';
import { attentionSubject } from '../src/settings/feedState.ts';

const connection = { state: 'reconnect_required', canReconnect: true, held: 1, scheduled: 2, automations: 1, stopped: 2 };

test('a broken mailbox lists only what is on hold', () => {
  assert.deepEqual(onHold(connectionOf({ connection })), [
    { title: '1 request' }, { title: '2 scheduled emails' }, { title: '1 automation' },
    { title: '2 automations switched themselves off', detail: 'Turn them on again in Automations after you reconnect.' },
  ]);
  assert.deepEqual(onHold(connectionOf({ connection: { state: 'reconnect_required', canReconnect: true, held: 0 } })), []);
  assert.deepEqual(onHold(undefined), []);
});

test('missing or malformed details are left out, never guessed', () => {
  for (const value of [undefined, null, 'x', [], { ...connection, state: 'timeout' }, { ...connection, canReconnect: 'yes' }])
    assert.equal(connectionOf({ connection: value }), undefined);
  assert.deepEqual(connectionOf({ connection: { ...connection, held: -1, scheduled: '2', automations: 1.5, stopped: null } }),
    { state: 'reconnect_required', canReconnect: true, held: 0, scheduled: 0, automations: 0, stopped: 0 });
});

test('settings and Attention use the same words for the same state', () => {
  assert.equal(mailboxHealth({ status: 'active' }), 'Connected');
  assert.equal(mailboxHealth({ status: 'pending' }), 'Not finished');
  assert.equal(mailboxHealth({ status: 'error' }), 'Connection issue');
  assert.equal(mailboxHealth({ status: 'error', connection }), 'Reconnect needed');
  assert.equal(mailboxHealth({ status: 'error', connection: { ...connection, state: 'unavailable' } }), 'Inbox unavailable');
  assert.equal(attentionSubject({ kind: 'disconnected', subject: 'Mailbox unavailable' }), 'Inbox unavailable');
  assert.equal(attentionSubject({ kind: 'disconnected', subject: 'anything' }), 'Inbox disconnected');
  // The server's words for a request it can't show. The same words as a real subject are left alone.
  assert.equal(attentionSubject({ kind: 'approval', subject: 'Send awaiting approval' }), 'Request');
  assert.equal(attentionSubject({ kind: 'approval', subject: 'Send awaiting approval', draft: {} }), 'Send awaiting approval');
});
