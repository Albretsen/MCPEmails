import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { leave, openingPose, skyLeft } from '../src/ui/openingPose.ts';

const sizes = [[320, 568], [402, 874], [744, 1133], [874, 402]] as const;

test('the plane waits in the middle of the screen and stays there', () => {
  for (const [width, height] of sizes) for (let ms = 700; ms < 20000; ms += 90) {
    const { x, y, thread } = openingPose(ms, 0, width, height, false);
    assert.ok(Math.abs(x + 34 - width / 2) <= 6.1 && Math.abs(y - height * .49) <= 8.1);
    assert.equal(thread, 1);
  }
});

test('it leaves from where it is, and is off the screen before the sky is gone', () => {
  for (const [width, height] of sizes) for (const ms of [0, 200, 900, 5000]) {
    let last = openingPose(ms, 0, width, height, false);
    for (let out = 16; out <= 520; out += 16) {
      const next = openingPose(ms + out, out, width, height, false);
      assert.ok(Math.abs(next.x - last.x) < width * .12, 'no jump');
      last = next;
    }
    assert.ok(openingPose(ms + 520, 520, width, height, false).x > width + 12);
  }
  assert.equal(skyLeft(0), 1);
  assert.equal(skyLeft(leave.end), 0);
  assert.ok(leave.touch < leave.end && leave.end <= 600, 'opening the app must not feel slower');
});

test('nothing moves with Reduce Motion', () => {
  assert.deepEqual(openingPose(0, 0, 402, 874, true), openingPose(9000, 300, 402, 874, true));
});

test('the app has one opening screen, without a progress bar', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /if \(!entry\) return <Opening shown \/>/);
  assert.match(app, /<Opening shown=\{covered && !\(home && auth\.resumed\)\} fly=\{home\}/);
  assert.doesNotMatch(app, /<Launch/);
});

test('the sign-in flight, slow opening and resume share the Flight header', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const opening = readFileSync(new URL('../src/ui/Opening.tsx', import.meta.url), 'utf8');
  const tabs = readFileSync(new URL('../src/attention/SkyScrollView.tsx', import.meta.url), 'utf8');
  assert.match(tabs, /<FlightHeader \/>/);
  assert.match(opening, /FlightHeader as OpeningBackdrop/);
  assert.match(opening, /leaving \? <SkyBackdrop \/> : <OpeningBackdrop \/>/);
  assert.match(opening, /!showSky && <OpeningBackdrop \/>/);
  assert.match(app, /<OpeningBackdrop \/>\s*\{provider \?[\s\S]*?<PaperFlight [\s\S]*?: <CloudSky /);
  assert.match(app, /home && auth\.resumed && <View[^>]+>\s*<OpeningBackdrop \/>/);
});

test('the first frame already knows about Reduce Motion, and the sign-in page is faded to', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  assert.match(app, /const atStart = useMotionAtStart\(\);\n  const \[reducedMotion, setReducedMotion\] = useState\(atStart\)/);
  assert.ok(leave.fades > 0 && leave.fades <= leave.end);
});
