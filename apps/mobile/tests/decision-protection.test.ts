import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionProtection } from '../src/approval/decisionProtection.ts';

test('only ordinary unlocked reviews skip confirmation, with optional device verification', () => {
  const live = { fromNotification: false, verifyDecisions: false, edited: false, noDelivery: false };
  assert.deepEqual(decisionProtection(live, false), { verify: false, confirm: false });
  for (const verifyDecisions of [false, true]) {
    const base = { ...live, verifyDecisions };
    assert.deepEqual(decisionProtection(base, false), { verify: verifyDecisions, confirm: false });
    assert.deepEqual(decisionProtection({ ...base, fromNotification: true }, false), { verify: true, confirm: true });
    assert.deepEqual(decisionProtection({ ...base, edited: true }, false), { verify: verifyDecisions, confirm: true });
    assert.deepEqual(decisionProtection(base, true), { verify: verifyDecisions, confirm: true });
  }
});
