// The bar at the top of a page and the buttons at its bottom, in points, as
// plain steps: they run on the UI thread and in a test. Worklets capture each
// other when they are defined: keep helpers above the functions that use them.
// Header.tsx draws what they say.
import { fits, iconScale, LARGE, OVERLAY, textWidth } from './scale.ts';

/** How wide text can be and still be easy to read. The phone's own apps stop at the same width. */
export const COLUMN = 672;
/** How wide a page is at most, with a margin of 20 on both sides. */
export const PAGE = COLUMN + 40;
/** A page is still fading out this far below a bar. At rest nothing on a page starts higher. */
export const FADE = 20;

function clamp(x: number) {
  'worklet';
  return Math.max(0, Math.min(1, x));
}
function smooth(x: number) {
  'worklet';
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}

/** The room beside the content: past the notch, and as much as centers it on a wide screen. */
export const margin = (width: number, { left, right }: { left: number; right: number }) =>
  Math.max(20, left, right, (width - COLUMN) / 2);

/** A phone on its side. There a large title would take a third of the page, so the small one is there from the start. */
export const isLow = (height: number) => height < 500;

/** Whether the buttons of a request stay at the bottom of the screen. They go to the end of the page where they would leave
 * too little of it: with large text, and on a phone on its side while the keyboard is up. */
export const docks = ({ height, fontScale, typing }: { height: number; fontScale: number; typing?: boolean }) =>
  height >= 320 && fontScale <= LARGE && !(typing && isLow(height));

/** How wide a card that lies over a page is at most (ui/topCard.ts). */
export const CARD = 540;
/** How much its text grows. A small screen has less room for that. */
export const cardScale = ({ width, height }: { width: number; height: number }) => isLow(height) || width < 360 ? LARGE : OVERLAY;
/** The card with Undo (attention/DecisionToast.tsx). `room`: how wide its words can be, and `beside` its button. That goes `below`
 * them with large text, and where a word would break. On its side a phone has the width for both, and no height for that. */
export function cardLayout({ width, height, fontScale, side }: { width: number; height: number; fontScale: number; side: number },
  heading: string, button?: string) {
  const scale = Math.min(fontScale, cardScale({ width, height }));
  const room = Math.min(width - 2 * side, CARD) - 56 - 22 * iconScale(fontScale);
  const beside = button ? room - 43 - 16 * textWidth(button) * scale : room;
  return { room, beside, below: !!button && !isLow(height) && (fontScale > LARGE || !fits(heading.split(' '), 16, beside, scale)) };
}

/** How far down a page was left. `turn`: what that was before the phone was turned, and when it was turned. */
export type Left = { y: number; width: number; height: number; turn?: { y: number; height: number; at: number } };
// The safe areas, the text of an email and its formatting get their new size a moment after the page.
const SETTLED = 1000;
/** A page got another size. After a turn its lines are longer or shorter, so what was at the top is as far down the page as before, and
 * not as many points. A page that only grows, because something came in, stays where it is. */
export function sized({ y, turn: before, ...was }: Left, width: number, height: number, now: number): Left {
  const turn = before && now - before.at < SETTLED ? before
    : was.width && was.width !== width ? { y, height: was.height, at: now } : undefined;
  return { y: turn && turn.y > 0 ? turn.y * height / turn.height : y, width, height, turn };
}

/** `row`: what the title and the buttons are centered in. `height`: where the bar ends. */
export type Bar = { row: number; height: number };

/** As large as the system's own bar on the pages that open from a tab, so nothing jumps between them.
 * Since iOS 26 that one has 10 points of air below its row (measured on an iPhone with iOS 27). */
export function barOf({ ios, glass, width, height }: { ios: boolean; glass: boolean; width: number; height: number }): Bar {
  const row = ios ? 44 : Math.min(width, height) >= 600 ? 64 : width > height ? 48 : 56;
  return { row, height: row + (glass && !isLow(height) ? 10 : 0) };
}

/** Where a tab's page starts, from the top of the bar. The workspace name is level with the settings button. */
export const firstLine = (bar: Bar, line: number) => Math.max(4, Math.round((bar.row - line) / 2));

/** How far a page has scrolled when its large title is gone and the small one is there. `bottom`: where the large one ends at rest. */
export const collapsedAt = (bottom: number, bar: Bar) => Math.max(FADE, Math.round(bottom - bar.height + 8));

/** How much of the soft edge shows. None at rest: then the page looks as if there were no bar. */
export function edge(y: number) {
  'worklet';
  return smooth(y / 24);
}

/** How much of the small title shows. It comes as the last of the large one goes. */
export function smallTitle(y: number, end: number) {
  'worklet';
  return smooth((y - end + FADE) / FADE);
}

/** How far a page has scrolled when a search or a filter on it can't be used any more. `bottom`: where that ends at rest. */
export const goneAt = (bottom: number, bar: Bar) => bottom - bar.height - 8;

/** Where a page that was let go halfway should stop. Not on a page too short to get there.
 * A point off counts as there: the phone rounds to its pixels. */
export const settledAt = (y: number, end: number, most: number) =>
  y > 1 && y < end - 1 && most >= end ? y < end / 2 ? 0 : end : undefined;

/** Where the sky at the top of a tab has turned into the color of the page. */
export const horizon = (height: number) => Math.min(340, height / 2);

/** The color at a height in that sky. Behind the clock it is one color. */
export function skyAt(at: number, { sky, page, top, height }: { sky: string; page: string; top: number; height: number }) {
  const share = clamp((at - top) / (horizon(height) - top));
  const part = (color: string, i: number) => parseInt(color.slice(1 + 2 * i, 3 + 2 * i), 16);
  return '#' + [0, 1, 2].map(i => Math.round(part(sky, i) + (part(page, i) - part(sky, i)) * share).toString(16).padStart(2, '0')).join('');
}

/** What lies behind a bar, down to nothing. Eased, or the eye finds the line where it starts. */
export const fade = (from: string, to = from) => ({
  colors: [from, from + 'bd', to + '42', to + '00'] as const, locations: [0, .33, .67, 1] as const,
});
