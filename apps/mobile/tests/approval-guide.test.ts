import { inboxAccess, offerFirstApproval } from '../src/settings/feedState.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { alertDetail, assistantCheck, ruleHint } from '../src/onboarding/firstApproval.ts';

test('first approval checks workspace connection separately from past assistant activity', () => {
  const connected = { initialized: ['claude'], connected: true, connectedClient: 'chatgpt' };
  assert.deepEqual(assistantCheck(connected), { title: 'ChatGPT connected', action: 'share' });
  assert.equal(assistantCheck(connected, true).action, 'retry');
  assert.equal(assistantCheck({ initialized: ['claude'] }).title, 'Assistant activity detected');
  assert.equal(assistantCheck({ initialized: [] }).action, 'connect');
  assert.equal(assistantCheck().action, undefined);
});

test('the guide never recommends a real send with an automatic or chat-only rule', () => {
  for (const policy of ['off', 'chat'] as const) {
    const box = { policy, canEdit: true };
    assert.match(ruleHint(box, true, true), /Choose “Review before sending”/);
    assert.match(ruleHint(box, true, false), /Choose “Dashboard approval”/);
    assert.match(ruleHint(box, false, false), /Ask a mailbox manager/);
    assert.match(ruleHint({ ...box, canEdit: false }, true, true), /Ask a mailbox manager/);
  }
  for (const policy of ['dashboard', 'inline'] as const) {
    assert.match(ruleHint({ policy, canEdit: true }, true, false), /Open Attention/);
    assert.match(ruleHint({ policy, canEdit: false }, true, false), /authorized reviewer/);
  }
});

test('only a registered device shows registration and no state claims a delivered alert', () => {
  for (const [state, detail] of Object.entries(alertDetail)) {
    assert.equal(detail.includes('Registered'), state === 'on');
    assert.doesNotMatch(detail, /delivered/i);
  }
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
