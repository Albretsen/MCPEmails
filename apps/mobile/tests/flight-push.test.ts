import assert from 'node:assert/strict';
import test from 'node:test';
import { flightPush, takeoff } from '../src/ui/flightPush.ts';

test('the provider flight starts at rest and leaves before the inbox is revealed', () => {
  for (const width of [320, 402, 874]) {
    assert.equal(Math.abs(takeoff(0, width).y), 0);
    assert.equal(takeoff(0, width).x, 0);
    assert.ok(takeoff(16, width).x < 1);
    for (let t = 0; t < 840; t += 16) {
      assert.ok(takeoff(t, width).x < takeoff(t + 16, width).x);
    }
    assert.equal(takeoff(910, width).x, width);
  }
});

test('paper moves away from the tap independent of device width', () => {
  assert.deepEqual(flightPush(100, 25, 100, 50), { x: -29, y: 0 });
  assert.deepEqual(flightPush(0, 50, 200, 100), { x: 29, y: 0 });
  assert.equal(flightPush(50, 50, 100, 50).y, -19);
  assert.equal(flightPush(50, 0, 100, 50).y, 19);
  assert.ok(flightPush(50, 25, 100, 50).y < 0);
  assert.equal(flightPush(130, 25, 100, 50).x, -29);
});
