import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeMetrics, type Cohort } from './home-growth.ts';

const since = '2026-12-01T10:00:00Z';
const air: Cohort = {
  arm: 'air',
  visitors: 100,
  signups: 6,
  activated: 3,
  recent: 2,
  subscriptions: { sub: since },
};
const control: Cohort = { ...air, arm: 'control', visitors: 900, subscriptions: {} };
const sub = {
  subscriptionId: 'sub',
  startedAt: '2026-12-02T10:00:00Z',
  status: 'active',
  isInternal: false,
  isComped: false,
  monthlyUsdMinor: 1900,
};

test('MRR per thousand uses all measured visits and weights unequal arms by traffic', () => {
  assert.equal(homeMetrics([air], [sub]).perThousand, 190);
  assert.deepEqual(homeMetrics([air, control], [sub]), {
    visitors: 1000,
    signups: 12,
    activated: 6,
    perThousand: 19,
  });
  assert.equal(homeMetrics([air, { ...control, subscriptions: air.subscriptions }], [sub]).perThousand, 19);
});
test('distinguish missing data from zero and exclude non-paying or pre-existing accounts', () => {
  for (const missing of [null, [], [{ ...sub, monthlyUsdMinor: null }]])
    assert.equal(homeMetrics([air], missing).perThousand, null);
  assert.equal(homeMetrics([], []).perThousand, null);
  for (const change of [
    { status: 'canceled' },
    { isComped: true },
    { paused: true },
    { isInternal: true },
    { startedAt: '2026-11-24' },
  ])
    assert.equal(homeMetrics([air], [{ ...sub, ...change }]).perThousand, 0);
});
