import { test } from 'node:test';
import assert from 'node:assert/strict';
import { airStatus, airDifference, homeMetrics, type Cohort } from './home-growth.ts';

const since = '2026-12-01T10:00:00Z';
const air: Cohort = {
  arm: 'air',
  visitors: 100,
  signups: 6,
  activated: 3,
  recent: 2,
  subscriptions: { sub: since },
};
const control: Cohort = {
  ...air,
  arm: 'control',
  visitors: 900,
  subscriptions: {},
};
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
    paid: 1,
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

test('Air status distinguishes launch gates, paused traffic and empty running cohorts', () => {
  const running = {
    journey: true,
    status: 'running' as const,
    started_at: since,
    latest: since,
    fixed_split: true,
    rows: [],
  };
  assert.equal(airStatus(running, true), 'Running');
  assert.match(airStatus(running, false), /release off/);
  assert.match(airStatus({ ...running, fixed_split: false }, true), /Blocked/);
  assert.match(airStatus({ ...running, latest: null }, true), /awaiting exposure/);
  assert.equal(airStatus({ ...running, status: 'draft' }, true), 'Paused');
  assert.equal(airStatus({ ...running, status: 'draft', started_at: null }, false), 'Draft');
  assert.equal(airStatus({ ...running, status: 'concluded' }, false), 'Concluded');
});

test('billing distinguishes missing Stripe matches, free and paying subscribers', () => {
  assert.equal(homeMetrics([air], []).paid, null);
  assert.equal(homeMetrics([air], [{ ...sub, monthlyUsdMinor: 0 }]).paid, 0);
  assert.equal(homeMetrics([air], [{ ...sub, paused: true }]).paid, 0);
  assert.equal(homeMetrics([air], [sub]).paid, 1);
});

test('release comparisons distinguish a noisy gap from a clear difference and zero baselines', () => {
  const gap = airDifference(19, 85, 13, 86)!;
  assert.equal(gap.diff.toFixed(3), '-0.072');
  assert.equal(gap.lift?.toFixed(2), '-0.32');
  assert.ok(gap.low < 0 && gap.high > 0);
  assert.ok(airDifference(400, 1000, 200, 1000)!.high < 0);
  assert.equal(airDifference(0, 10, 1, 10)!.lift, null);
  assert.equal(airDifference(0, 0, 0, 10), null);
});
