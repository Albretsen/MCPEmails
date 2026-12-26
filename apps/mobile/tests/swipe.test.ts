/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BUTTON, follow, icon, letGo, line, past } from '../src/ui/swipe.ts';

const width = 353; // a row on an iPhone

test('a row follows the finger, and one swipe stays on its own side', () => {
  assert.equal(follow(40, 1, width), 40);
  assert.equal(follow(-40, -1, width), -40);
  // Pushed back past its place: a swipe that closes Reject never runs on into Approve.
  assert.equal(follow(-40, 1, width), 0);
  assert.equal(follow(40, -1, width), 0);
  assert.equal(follow(900, 1, width), width);
  assert.equal(follow(-900, -1, width), -width);
});

test('letting go does it only past the line, which is well beyond the button', () => {
  for (const wide of [280, width, 398, 700]) for (const button of [BUTTON, 130]) {
    const at = line(wide, button);
    assert.ok(at > button + 40 || at > wide * .8, `${wide} ${button}`);
    assert.ok(at < wide && at <= Math.max(240, button + 56));
    assert.equal(past(at - 1, false, wide, button), false);
    assert.equal(past(at, false, wide, button), true);
    assert.equal(past(-at, false, wide, button), true);
  }
  // Nothing is known about the row yet.
  assert.equal(past(500, false, 0, BUTTON), false);
});

test('a finger that trembles at the line does not tick again and again', () => {
  const at = line(width, BUTTON);
  let armed = false;
  let ticks = 0;
  for (const x of [at - 20, at + 1, at - 3, at + 2, at - 8, at + 4]) {
    const now = past(x, armed, width, BUTTON);
    if (now !== armed) ticks++;
    armed = now;
  }
  assert.equal(ticks, 1);
  assert.equal(past(at - 13, armed, width, BUTTON), false);
});

test('letting go does it, leaves the button standing or closes', () => {
  for (const side of [1, -1] as const) {
    const at = line(width, BUTTON) + 5;
    assert.equal(letGo(side * at, 0, side, true, BUTTON), 'act');
    assert.equal(letGo(side * at, side * 1500, side, true, BUTTON), 'act');
    // On the way back when the finger is lifted: a change of mind.
    assert.equal(letGo(side * at, side * -900, side, true, BUTTON), 'close');
    assert.equal(letGo(side * 60, 0, side, false, BUTTON), 'open');
    assert.equal(letGo(side * 30, 0, side, false, BUTTON), 'close');
    // A flick opens. However fast it is, it never decides anything.
    assert.equal(letGo(side * 30, side * 4000, side, false, BUTTON), 'open');
    assert.equal(letGo(side * 80, side * -900, side, false, BUTTON), 'close');
  }
});

test('the icon grows into its button, waits there, and goes along once letting go does it', () => {
  assert.equal(icon(0, 0, BUTTON).opacity, 0);
  assert.ok(icon(30, 0, BUTTON).size < icon(60, 0, BUTTON).size);
  const full = icon(BUTTON, 0, BUTTON);
  assert.deepEqual([full.size, full.opacity, full.at], [1, 1, BUTTON / 2]);
  assert.equal(icon(200, 0, BUTTON).at, BUTTON / 2);
  assert.equal(icon(200, 1, BUTTON).at, 200 - BUTTON / 2);
  // A button that stands open is where the icon was: pressing it doesn't make it jump.
  assert.equal(icon(BUTTON, 1, BUTTON).at, BUTTON / 2);
});

test('a gesture is in the root from the start, so a swipe never opens the row as well', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  // Inside the root of the gestures, and not behind anything that can be hidden or comes later.
  assert.match(app, /<GestureHandlerRootView style=\{\{ flex: 1 \}\}><SafeAreaProvider>\s*<StatusBar style="auto" \/>\s*<SwipeRoot \/>/);
});
