import assert from 'node:assert/strict';
import test from 'node:test';
import { asksFirst, mustVerify } from '../src/approval/decisionProtection.ts';

test('the preference and a notification each ask who decides, and nothing takes that away', () => {
  assert.equal(mustVerify({ verifyDecisions: false, fromNotification: false }), false);
  assert.equal(mustVerify({ verifyDecisions: true, fromNotification: false }), true);
  assert.equal(mustVerify({ verifyDecisions: false, fromNotification: true }), true);
  assert.equal(mustVerify({ verifyDecisions: true, fromNotification: true }), true);
});

test('Approve asks first where Undo can’t help, and Reject never does', () => {
  for (const unseen of [false, true]) for (const always of [false, true]) {
    assert.equal(asksFirst('approved', { unseen, always }), unseen || always);
    assert.equal(asksFirst('rejected', { unseen, always }), false);
  }
});
