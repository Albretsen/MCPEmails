import assert from 'node:assert/strict';
import test from 'node:test';
import { decisionProtection } from '../src/approval/decisionProtection.ts';
import { lastAttention } from '../src/auth/attentionCache.ts';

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

test('cached counts are bound to user, time, expiry and a strict field allowlist', () => {
  const preview = { user: 'u', approvals: 1, problems: 2, captured: 1, until: 1200 };
  assert.deepEqual(lastAttention({ ...preview, body: 'private' }, 'u', 3), preview);
  assert.equal(lastAttention(preview, 'other', 3), undefined);
  assert.equal(lastAttention(preview, 'u', 1200), undefined);
  assert.equal(lastAttention(preview, 'u', 0), undefined);
  for (const patch of [{ approvals: -1 }, { problems: 1.5 }, { until: 9999999 }, { captured: NaN }]) {
    assert.equal(lastAttention({ ...preview, ...patch }, 'u', 3), undefined);
  }
});
