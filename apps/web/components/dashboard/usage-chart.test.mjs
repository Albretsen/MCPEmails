import test from 'node:test';
import assert from 'node:assert/strict';
import { usageScale, usageRanges, dayAtFraction } from './usage-chart.mjs';

test('integer, evenly spaced call counts cover the peak and include zero', () => {
  for (const peak of [0, 1, 2, 3, 4, 7, 10, 11, 12, 15, 20, 23, 99, 244, 12345, 999999]) {
    const ticks = usageScale(peak);
    assert.ok(ticks[0] >= peak && ticks[0] > 0);
    assert.equal(ticks.at(-1), 0);
    assert.ok(ticks.length <= 5);
    ticks.slice(1).forEach((n, i) => {
      assert.ok(Number.isInteger(n));
      assert.equal(ticks[i] - n, ticks.at(-2));
    });
  }
});

test('every UTC day has an equal hit region, including both edges', () => {
  for (const n of [1, 7, 14, 30, 90, 730]) {
    assert.equal(dayAtFraction(-0.2, n), 0);
    assert.equal(dayAtFraction(1, n), n - 1);
    for (let i = 0; i < n; i++) assert.equal(dayAtFraction((i + 0.5) / n, n), i);
  }
});

test('available periods respect trimmed history and avoid duplicate choices', () => {
  assert.deepEqual(usageRanges(7), [7]);
  assert.deepEqual(usageRanges(14), [7, 14]);
  assert.deepEqual(usageRanges(30), [7, 30]);
  assert.deepEqual(usageRanges(89), [7, 30, 89]);
  assert.deepEqual(usageRanges(730), [7, 30, 90, 730]);
});
