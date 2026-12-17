import assert from 'node:assert/strict';
import test from 'node:test';
import { arrival, fadeOut, skyPointerEvents } from '../src/ui/arrivalTiming.ts';

test('flight clears before reveal and the chime lands on a fully visible check', () => {
  assert.equal(fadeOut(0, arrival.reveal, arrival.end), 1);
  assert.equal(fadeOut(arrival.settle, 950, arrival.clearCheck), 1);
  assert.ok(arrival.clearCheck < arrival.reveal);
  assert.ok(arrival.clearTrail < arrival.reveal);
  assert.ok(arrival.end <= 1270);
  let previous = 1;
  for (let ms = 0; ms <= 1560; ms++) {
    const opacity = fadeOut(ms, arrival.reveal, arrival.end);
    assert.ok(opacity <= previous && opacity >= 0);
    if (opacity < 1) {
      assert.equal(fadeOut(ms, 950, arrival.clearCheck), 0);
      assert.equal(fadeOut(ms, 525, arrival.clearTrail), 0);
    }
    previous = opacity;
  }
  assert.equal(previous, 0);
});

test('touches dismiss the opaque sky only and pass through from the first reveal frame', () => {
  for (const time of [0, arrival.settle, arrival.clearCheck, arrival.reveal - 1]) {
    assert.equal(skyPointerEvents(time), 'box-only');
  }
  for (const time of [arrival.reveal, arrival.end - 1, arrival.end]) {
    assert.equal(skyPointerEvents(time), 'none');
  }
});
