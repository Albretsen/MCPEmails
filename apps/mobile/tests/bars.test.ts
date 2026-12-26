import assert from 'node:assert/strict';
import test from 'node:test';
import { languages, translate } from '../src/i18n/index.ts';
import {
  barOf, CARD, cardLayout, cardScale, collapsedAt, COLUMN, docks, edge, FADE, fade, firstLine, goneAt, horizon, isLow, margin, PAGE, settledAt, sized, skyAt, smallTitle,
} from '../src/ui/bars.ts';
import { textWidth } from '../src/ui/scale.ts';

const phone = { ios: true, glass: true, width: 402, height: 874 };
const bar = barOf(phone);
// Workspace 21, 4 apart, a title of 43: where the large title ends on an iPhone at the normal text size.
const title = firstLine(bar, 21) + 21 + 4 + 43;
const end = collapsedAt(title, bar);

test('the bar of a tab is as high as the system’s on the pages that open from it', () => {
  assert.deepEqual(bar, { row: 44, height: 54 });
  assert.deepEqual(barOf({ ...phone, glass: false }), { row: 44, height: 44 });
  assert.deepEqual(barOf({ ios: false, glass: false, width: 412, height: 915 }), { row: 56, height: 56 });
  // On its side: 48 on an Android phone, 64 on a tablet however it is held.
  assert.deepEqual(barOf({ ios: false, glass: false, width: 915, height: 412 }), { row: 48, height: 48 });
  assert.deepEqual(barOf({ ios: false, glass: false, width: 1280, height: 800 }), { row: 64, height: 64 });
  assert.deepEqual(barOf({ ...phone, width: 874, height: 402 }), { row: 44, height: 44 });
});

test('a phone on its side has no large title, a tablet or a small phone has', () => {
  for (const height of [320, 375, 402, 440]) assert.ok(isLow(height));
  for (const height of [568, 667, 768, 874]) assert.ok(!isLow(height));
});

test('content clears the notch, is centered when there is room and is never wider than what is easy to read', () => {
  const none = { left: 0, right: 0 };
  assert.equal(margin(402, none), 20);
  assert.equal(margin(700, { left: 62, right: 0 }), 62);
  for (const width of [320, 402, 712, 874, 1024, 1366]) {
    const side = margin(width, none);
    assert.ok(side >= 20 && width - 2 * side <= COLUMN, String(width));
  }
  // An iPhone on its side: more than the 476 points a settings page used to have.
  const side = margin(874, { left: 62, right: 62 });
  assert.equal(874 - 2 * side, COLUMN);
  // A request keeps clear of the notch with its whole page, and then has a margin of 20. It ends up in line with the others.
  assert.equal(62 + (874 - 124 - Math.min(874 - 124, PAGE)) / 2 + 20, side);
});

test('the buttons of a request stay at the bottom, also on its side, but never at the cost of its text', () => {
  const upright = { height: 874, fontScale: 1 };
  const low = { height: 402, fontScale: 1 };
  assert.ok(docks(upright) && docks({ ...upright, typing: true }));
  // A row of buttons takes 79 points there and the bar 44, which leaves the text more than two thirds.
  assert.ok(docks(low));
  assert.ok(barOf({ ...phone, width: 874, height: 402 }).height + 6 + 52 + 21 < 402 / 3);
  // The keyboard takes another 209.
  assert.ok(!docks({ ...low, typing: true }));
  // With large text the buttons alone are as high as a third of the page.
  for (const height of [402, 667, 874, 1366]) for (const fontScale of [1.6, 2, 3.1]) assert.ok(!docks({ height, fontScale }));
  // Half of a small Android screen.
  assert.ok(!docks({ height: 300, fontScale: 1 }));
});

test('the button of the card with Undo stands beside the words, or below them with large text and where a word would break', () => {
  const upright = { width: 402, height: 874, side: 16 };
  const low = { width: 874, height: 402, side: 62 };
  assert.ok(!cardLayout({ ...upright, fontScale: 1 }, 'Approved', 'Undo').below);
  assert.ok(cardLayout({ ...upright, fontScale: 1.6 }, 'Approved', 'Undo').below);
  // A long word goes first, and only when the text is larger than normal.
  assert.ok(!cardLayout({ ...upright, fontScale: 1 }, 'Freigegeben', 'Rückgängig').below);
  assert.ok(cardLayout({ ...upright, fontScale: 1.3 }, 'Freigegeben', 'Rückgängig').below);
  // Nothing to place, and no height for it.
  assert.ok(!cardLayout({ ...upright, fontScale: 3 }, 'Sending…').below);
  assert.ok(!cardLayout({ ...low, fontScale: 3 }, 'Freigegeben', 'Rückgängig').below);
  assert.ok(cardLayout({ ...low, fontScale: 1 }, 'Sent').room < CARD);
});

test('no word on the card with Undo breaks, in any language, on any phone and at any text size', () => {
  for (const [width, height, side] of [[320, 568, 16], [375, 667, 16], [402, 874, 16], [667, 375, 16], [874, 402, 62]]) {
    for (const fontScale of [1, 1.35, 1.5, 2, 3.571]) for (const language of languages) for (const key of ['Approved', 'Rejected', 'Discarded', 'Removed']) {
      const heading = translate(language, key);
      const { room, beside, below } = cardLayout({ width, height, fontScale, side }, heading, translate(language, 'Undo'));
      const size = 16 * Math.min(fontScale, cardScale({ width, height }));
      for (const word of heading.split(' ')) assert.ok(textWidth(word) * size <= (below ? room : beside), [language, word, width, fontScale].join(' '));
    }
  }
});

test('a long text keeps its place when the phone is turned, there and back', () => {
  let page = sized({ y: 1200, width: 0, height: 0 }, 402, 3000, 0);
  assert.equal(page.y, 1200);
  // The page is wider at once, its text is measured again a moment later, and the safe areas come last.
  page = sized(page, 874, 2900, 5000);
  page = sized(page, 874, 1500, 5050);
  assert.equal(page.y, 600);
  page = sized(page, 750, 1700, 5300);
  assert.equal(page.y, 680);
  // Whatever comes in after that doesn't move what is being read.
  page = sized(page, 750, 1900, 6500);
  assert.equal(page.y, 680);
  page = sized(page, 750, 1700, 6600);
  assert.equal(sized(page, 402, 3000, 9000).y, 1200);
});

test('a page at its top stays there when the phone is turned, and a finger decides from then on', () => {
  assert.equal(sized({ y: 0, width: 402, height: 3000 }, 874, 1500, 5000).y, 0);
  // Under a bar the phone counts from above the page.
  assert.equal(sized({ y: -54, width: 402, height: 3000 }, 874, 1500, 5000).y, -54);
  const turned = sized({ y: 1200, width: 402, height: 3000 }, 874, 1500, 5000);
  assert.equal(sized({ ...turned, y: 90, turn: undefined }, 874, 1700, 5100).y, 90);
});

test('at rest nothing of the bar can be seen, and scrolled away the small title is there', () => {
  for (const y of [-120, -1, 0]) {
    assert.equal(edge(y), 0);
    assert.equal(smallTitle(y, end), 0);
  }
  assert.equal(end, 34);
  assert.equal(smallTitle(end, end), 1);
  assert.equal(edge(end), 1);
  // Two lines of large text push the title down. The small one waits for it.
  const large = collapsedAt(260, bar);
  assert.equal(smallTitle(large - FADE, large), 0);
  assert.equal(smallTitle(large, large), 1);
});

test('the edge and the small title only grow on the way down, without a step', () => {
  for (let y = 0; y < 80; y++) for (const step of [edge, (at: number) => smallTitle(at, end)]) {
    const grown = step(y + 1) - step(y);
    assert.ok(grown >= 0 && grown < .1, String(y));
  }
});

test('large text never pushes the workspace name out of the page', () => {
  assert.equal(firstLine(bar, 21), 12);
  assert.equal(firstLine(barOf({ ios: false, glass: false, width: 412, height: 915 }), 21), 18);
  for (const scale of [1.5, 2, 3.1]) assert.ok(firstLine(bar, 21 * scale) >= 4);
});

test('a title let go halfway opens or closes, also after a fling, and never hides the end of a short page', () => {
  assert.equal(settledAt(10, end, 900), 0);
  assert.equal(settledAt(20, end, 900), end);
  for (const y of [-30, 0, end, 500]) assert.equal(settledAt(y, end, 900), undefined);
  // This page can move 12 points. Going back would hide its last line for good.
  assert.equal(settledAt(12, end, 12), undefined);
  // Rounded to the pixels of the phone it has arrived, and doesn't start again.
  for (const y of [.33, end - .33, end + .33]) assert.equal(settledAt(y, end, 900), undefined);
});

test('the bar offers the search when what is left of it lies in the fade, and never at rest', () => {
  // The search of Drafts: 16 below the title, 46 high.
  const bottom = title + 16 + 46;
  const gone = goneAt(bottom, bar);
  assert.ok(gone > end);
  assert.ok(bottom - gone < bar.height + FADE / 2);
  // On its side there is no large title, and the search starts right below the bar.
  const low = barOf({ ...phone, width: 874, height: 402 });
  assert.ok(goneAt(low.height + 4 + 46, low) > 24);
});

test('the edge has the color of the sky behind it, from the clock down to the page', () => {
  const day = { sky: '#c1e6ff', page: '#f2f7fc', top: 62, height: 874 };
  assert.equal(skyAt(0, day), day.sky);
  assert.equal(skyAt(62, day), day.sky);
  assert.equal(skyAt(340, day), day.page);
  assert.equal(skyAt(700, day), day.page);
  assert.equal(skyAt(201, day), '#daeffe');
  // On its side the sky ends halfway down, so most of the page has its own color.
  assert.equal(horizon(402), 201);
  assert.equal(skyAt(201, { ...day, top: 0, height: 402 }), day.page);
});

test('the fade starts as the color above it and ends as nothing', () => {
  const { colors, locations } = fade('#c1e6ff', '#cbe9fe');
  assert.equal(colors[0], '#c1e6ff');
  assert.equal(colors[3], '#cbe9fe00');
  assert.equal(colors.length, locations.length);
  for (const color of colors) assert.match(color, /^#[0-9a-f]{6}([0-9a-f]{2})?$/);
});
