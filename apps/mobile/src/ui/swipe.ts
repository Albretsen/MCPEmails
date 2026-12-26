// Swiping a row as plain steps, so it can run on the UI thread and in a test.
// `x` is how far the row has moved from its place, in points: to the right is positive.

/** The least width of a button that stands open. A long word makes it wider. */
export const BUTTON = 84;
const PAST = 56;   // points beyond the button before letting go does it
const FAR = 240;   // on a wide screen, no further than a thumb reaches
const SLACK = 12;  // a trembling finger at the line must not tick twice
const FLICK = 500; // points a second

export type Side = 1 | -1;

/** Where the row is for a finger at `to`. One swipe stays on the side it started on, so closing a row with a
 * long swipe can't run on into what is on the other side. */
export function follow(to: number, side: Side, width: number) {
  'worklet';
  return side > 0 ? Math.max(0, Math.min(width, to)) : Math.min(0, Math.max(-width, to));
}

/** How far the row has to go before letting go does it. */
export function line(width: number, button: number) {
  'worklet';
  return Math.min(width * .85, Math.max(button + PAST, Math.min(width / 2, FAR)));
}

/** Whether letting go now would do it. */
export function past(x: number, was: boolean, width: number, button: number) {
  'worklet';
  return width > 0 && Math.abs(x) >= line(width, button) - (was ? SLACK : 0);
}

/** What letting go does. Only the line decides about doing it: a quick flick opens and never acts, and a finger
 * that is already on its way back doesn't either. */
export function letGo(x: number, speed: number, side: Side, armed: boolean, button: number): 'act' | 'open' | 'close' {
  'worklet';
  const out = speed * side;
  if (armed && out > -FLICK) return 'act';
  if (Math.abs(out) > FLICK) return out > 0 ? 'open' : 'close';
  return Math.abs(x) > button / 2 ? 'open' : 'close';
}

/** The icon behind the row: how big it has grown, and how far it is from the edge the row came from. It waits in the
 * middle of its button. Once letting go does it, it goes along with the row (`settled` from 0 to 1). */
export function icon(x: number, settled: number, button: number) {
  'worklet';
  const shown = Math.abs(x);
  const grown = Math.min(1, shown / button);
  const waits = Math.min(shown, button) / 2;
  return { size: .4 + .6 * grown, opacity: Math.min(1, Math.max(0, (grown - .2) / .5)), at: waits + (Math.max(waits, shown - button / 2) - waits) * settled };
}
