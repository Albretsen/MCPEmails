import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  READY, advance, finish, gap, grab, move, pose, release, resting, still, thread, type Pull,
} from '../src/attention/pull.ts';

function wait(s: Pull, ms: number) {
  for (let t = 0; t < ms; t += 8) s = advance(s, 8);
  return s;
}
function drag(s: Pull, to: number, from = Math.max(0, s.pull)) {
  s = grab(s);
  for (let i = 1; i <= 12; i++) s = advance(move(s, from + (to - from) * i / 12), 8);
  return s;
}
// The native bounce after letting go. Checks that the page never jumps.
function settle(s: Pull, limit = 9) {
  const from = s.pull;
  for (let i = 1; i <= 60; i++) {
    const before = gap(s);
    s = advance(move(s, i === 60 ? 0 : from * (1 + 13 * i * .008) * Math.exp(-13 * i * .008)), 8);
    assert.ok(Math.abs(gap(s) - before) < limit, 'jumped ' + (gap(s) - before));
  }
  return s;
}
const checking = () => settle(release(drag(still, 90)));

test('letting go early cancels and leaves nothing running', () => {
  let s = drag(still, 40);
  assert.equal(s.armed, false);
  s = settle(release(s));
  assert.equal(s.mode, 'idle');
  assert.equal(gap(s), 0);
  assert.ok(resting(s));
});

test('it arms at the line, holds through a tremble and un-arms on the way back up', () => {
  let s = drag(still, READY);
  assert.equal(s.armed, true);
  s = move(s, READY - 2);
  assert.equal(s.armed, true);
  s = move(s, READY - 4);
  assert.equal(s.armed, false);
  s = move(s, READY - 1);
  assert.equal(s.armed, false);
  assert.equal(release(s).mode, 'idle');
  assert.equal(release(move(s, READY)).mode, 'load');
});

test('a touch taken over by the system never starts a check', () => {
  const s = release(drag(still, 90), true);
  assert.equal(s.mode, 'idle');
  assert.equal(s.held, false);
});

test('a fling into the top neither arms nor shows the plane', () => {
  let s = still;
  for (const pull of [10, 40, 80, 30]) s = advance(move(s, pull), 16);
  assert.equal(s.armed, false);
  assert.equal(pose(s, 393, 59, false).plane, 0);
});

test('the page glides from the finger to the open gap as the native bounce returns', () => {
  const s = checking();
  assert.equal(s.mode, 'load');
  assert.equal(s.pull, 0);
  assert.equal(gap(s), READY);
  assert.equal(s.room, true);
  assert.equal(resting(s), false);
});

test('a grab in the middle of the return follows the finger one to one', () => {
  let s = release(drag(still, 100));
  s = move(move(s, 70), 40);
  const before = gap(s);
  s = grab(s);
  assert.equal(gap(s), before);
  assert.ok(Math.abs(gap(move(s, 60)) - before - 20) < 1e-9);
});

test('an instant answer still reads as a check before the plane leaves', () => {
  let s = finish(release(drag(still, 90)), true);
  s = settle(s);
  assert.equal(s.mode, 'load');
  s = wait(s, 200);
  assert.equal(s.mode, 'done');
  assert.equal(gap(s), READY, 'the page waits for the plane to leave');
  s = wait(s, 1300);
  assert.equal(s.mode, 'idle');
  assert.equal(gap(s), 0);
  assert.equal(s.room, false);
  assert.ok(resting(s));
});

test('a slow check stays open until it is answered, and a finish without one is ignored', () => {
  const s = wait(checking(), 11000);
  assert.equal(s.mode, 'load');
  assert.equal(gap(s), READY);
  assert.equal(finish(still, true), still);
});

test('holding past the finish does not check again until the finger has come back up', () => {
  let s = finish(drag(checking(), 90), true);
  s = wait(s, 2000);
  assert.equal(s.mode, 'idle');
  assert.equal(s.pull, 90);
  assert.equal(s.armed, false);
  assert.equal(pose(s, 393, 59, false).plane, 0);
  assert.equal(release(s).mode, 'idle');
  s = drag(s, 80);
  assert.equal(s.armed, false);
  s = wait(drag(s, 20), 200);
  s = drag(s, 80);
  assert.equal(s.armed, true);
});

test('a failed check fades out and never flies off', () => {
  let s = wait(finish(checking(), false), 160);
  assert.equal(s.mode, 'fail');
  const at = pose(s, 393, 59, false);
  assert.ok(at.x < 200 && at.plane < 1);
  s = wait(s, 1000);
  assert.equal(gap(s), 0);
  assert.ok(resting(s));
});

test('scrolling away during a check moves nothing under the reader when it ends', () => {
  let s = move(checking(), -200);
  assert.equal(gap(s), READY);
  s = wait(finish(s, true), 2000);
  assert.equal(s.shift, READY, 'the closed gap is out of sight');
  assert.ok(resting(s));
  s = move(s, -30);
  assert.equal(s.shift + s.pull, 0);
  s = move(s, 0);
  assert.equal(gap(s), 0);
  assert.equal(s.room, false);
  assert.equal(release(drag(s, 70)).mode, 'load');
});

test('scrolled halfway, only the visible part of the gap closes', () => {
  let s = move(checking(), -24);
  s = wait(finish(s, true), 2000);
  assert.ok(Math.abs(s.shift - 24) < .06);
  assert.ok(resting(s));
});

test('scroll space changes only when no finger or bounce is past the top', () => {
  let s = release(drag(still, 90));
  s = move(s, 30);
  assert.equal(s.room, false);
  s = move(s, 0);
  assert.equal(s.room, true);
});

test('ordinary scrolling writes no state and needs no frames', () => {
  const s = move(still, -10);
  assert.equal(move(s, -500), s);
  assert.ok(resting(s));
});

test('the plane arrives level in the middle, clear of the status bar, and leaves the screen', () => {
  for (const [width, top] of [[320, 20], [393, 59], [440, 62]]) {
    let s = checking();
    const at = pose(s, width, top, false);
    assert.ok(Math.abs(at.x + 18.5 - width / 2) < 5);
    assert.ok(at.y - 29 - 4 > top, 'below the island');
    assert.ok(at.y < top + 12 + READY, 'above the page text');
    s = wait(wait(finish(s, true), 120), 640);
    assert.ok(pose(s, width, top, false).x - 12 > width - 5);
    const path = thread(1234, at.x, at.y, 1, 1);
    assert.doesNotMatch(path, /NaN/);
    assert.ok(path.endsWith(at.x.toFixed(2) + ' ' + at.y.toFixed(2)), 'tied to the fold');
  }
});

test('Reduce Motion keeps the plane still and says what is happening', () => {
  let s = checking();
  const a = pose(s, 393, 59, true);
  const b = pose(wait(s, 700), 393, 59, true);
  assert.deepEqual([a.x, a.y, a.tilt, a.thread], [b.x, b.y, b.tilt, b.thread]);
  assert.equal(b.thread, 0);
  assert.equal(b.words, 1);
  s = wait(finish(s, true), 500);
  assert.equal(pose(s, 393, 59, true).x, a.x);
  assert.equal(pose(s, 393, 59, true).plane, 0);
});

test('unmount stops the frame loop, and older Android builds keep the system spinner', () => {
  const source = readFileSync('src/attention/PullRefresh.tsx', 'utf8');
  assert.match(source, /loop\.value = \{ id: loop\.value\.id \+ 1, on: false \}/);
  assert.match(source, /if \(!mounted\.current\) return;/);
  assert.match(source, /\?\.pullView\b/);
  assert.match(source, /control: refresh && !drawn \? <RefreshControl/);
});
