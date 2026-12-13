import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextCrashCount, reloadDelayMs } from './crash-reload.ts';

test('reload waits 30 s, then doubles, capped at 10 min', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 50].map(reloadDelayMs), [30_000, 60_000, 120_000, 240_000, 480_000, 600_000, 600_000]);
  assert.equal(reloadDelayMs(0), 30_000);
});

test('crash count grows within 30 min and resets after', () => {
  assert.equal(nextCrashCount(null, 1_000), 1);
  assert.equal(nextCrashCount({ count: 3, at: 0 }, 29 * 60_000), 4);
  assert.equal(nextCrashCount({ count: 3, at: 0 }, 31 * 60_000), 1);
  assert.equal(nextCrashCount({ count: Number.NaN, at: 0 }, 1), 1);
});
