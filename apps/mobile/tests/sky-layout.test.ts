import assert from 'node:assert/strict';
import test from 'node:test';
import { aboveKeyboard, SKY_PAGE, skyLayout } from '../src/ui/skyLayout.ts';

const signIn = [.25, .29] as const;
const upright = { width: 402, height: 874, left: 0, right: 0 };

test('upright the page starts below the glider, as high as the phone allows', () => {
  assert.deepEqual(skyLayout(upright, signIn), { beside: false, art: 874 * .29 });
  assert.deepEqual(skyLayout({ ...upright, width: 375, height: 667 }, signIn), { beside: false, art: 667 * .25 });
  // An iPad, however it is held.
  for (const [width, height] of [[1024, 1366], [1366, 1024], [1024, 768]]) {
    const { beside, art } = skyLayout({ width, height, left: 0, right: 0 }, [.31, .36]);
    assert.ok(!beside && art >= 160 && art <= 400);
  }
});

test('on its side the page stands beside the glider and never over it', () => {
  for (const window of [
    { width: 874, height: 402, left: 62, right: 62 }, { width: 667, height: 375, left: 0, right: 0 },
    // Android with three buttons at the end, or with a hole for the camera at the start.
    { width: 915, height: 412, left: 0, right: 48 }, { width: 800, height: 360, left: 33, right: 0 }, { width: 640, height: 360, left: 0, right: 0 },
  ]) {
    const { beside, art } = skyLayout(window, signIn);
    assert.deepEqual({ beside, art }, { beside: true, art: window.height });
    // CloudSky.tsx draws a picture of 1774 by 887, with the nose of the glider at 450.
    const nose = 450 * Math.max(art / 887, window.width / 1774);
    const start = window.width - Math.max(24, window.right) - (SKY_PAGE - 48);
    assert.ok(nose < start, `${nose} ${start}`);
  }
});

test('a low and narrow window has a low sky with all of the glider in it', () => {
  const window = { width: 412, height: 400, left: 0, right: 0 };
  const { beside, art } = skyLayout(window, signIn);
  assert.ok(!beside);
  const scale = Math.max(art / 887, window.width / 1774);
  const top = (art - 887 * scale) / 2;
  assert.ok(top + 296 * scale >= 0 && top + 424 * scale <= art);
});

// Two fields of 76 and a button of 52, with 20 between them. On its side a phone's keyboard leaves some 150 points.
const first = { top: 20, bottom: 98 };
const second = { top: 118, bottom: 196 };
const end = 268;

test('the whole form goes above the keyboard where it fits', () => {
  for (const field of [first, second]) assert.equal(aboveKeyboard({ end, field, room: 400 }), 0);
  // Upright it starts further down.
  const start = 245;
  const moved = ({ top, bottom }: typeof first) => ({ top: top + start, bottom: bottom + start });
  const y = aboveKeyboard({ end: end + start, field: moved(first), room: 422 });
  assert.equal(y, end + start + 16 - 422);
  assert.equal(aboveKeyboard({ end: end + start, field: moved(second), room: 422 }), y);
  assert.ok(y < first.top + start);
});

test('where it does not fit, what is typed in stays in sight with its label', () => {
  for (const room of [110, 150, 193, 240]) for (const field of [first, second]) {
    const y = aboveKeyboard({ end, field, room });
    assert.ok(field.top - y >= 0 && field.bottom - y <= room, `${room} ${field.top} ${y}`);
  }
  // With the largest text a field and its label are taller than the room. Then the field counts.
  assert.equal(aboveKeyboard({ end: 700, field: { top: 20, bottom: 200 }, room: 149 }), 59);
});

test('the last field has the button below it as far as there is room', () => {
  assert.equal(aboveKeyboard({ end, field: second, room: 193 }), end + 16 - 193);
  assert.equal(aboveKeyboard({ end, field: second, room: 150 }), second.top - 8);
});
