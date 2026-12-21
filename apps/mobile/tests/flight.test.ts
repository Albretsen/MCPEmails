import assert from 'node:assert/strict';
import test from 'node:test';
import { wakePath } from '../src/ui/wake.ts';

test('wake follows the fold and keeps its tangent throughout the combined wave cycle', () => {
  for (let t = 0; t <= 19200; t += 16) {
    const dx = Math.sin(t / 1300) * 33;
    const dy = Math.cos(t / 840) * 33;
    const points = wakePath(t, dx, dy).replace(/[MC]/g, '').split(' ').map(Number);
    assert.equal(points.length, 20);
    assert.ok(points.every(Number.isFinite));
    assert.deepEqual(points.slice(-4), [223 + dx, 422 + dy, 250 + dx, 411 + dy]);
  }
});

test('the tail changes shape independently of the plane and freezes with its clock', () => {
  const still = wakePath(0, 0, 0);
  assert.notEqual(wakePath(1200, 0, 0), still);
  assert.equal(wakePath(0, 0, 0), still);
});
