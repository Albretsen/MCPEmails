import assert from 'node:assert/strict';
import test from 'node:test';
import { mustVerify } from '../src/approval/decisionProtection.ts';

test('the preference and a notification each ask who decides, and nothing takes that away', () => {
  assert.equal(mustVerify({ verifyDecisions: false, fromNotification: false }), false);
  assert.equal(mustVerify({ verifyDecisions: true, fromNotification: false }), true);
  assert.equal(mustVerify({ verifyDecisions: false, fromNotification: true }), true);
  assert.equal(mustVerify({ verifyDecisions: true, fromNotification: true }), true);
});
