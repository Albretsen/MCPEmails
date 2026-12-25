// The plane on the opening screen. In points from the top left of the screen: (x, y) is the
// fold the thread is tied to (attention/pull.ts). Keep helpers above what uses them.

/** Milliseconds from ready until the opening screen is gone. The page can be tapped from `touch`.
 * `fades`: without the plane flying off, to the sign-in page or with Reduce Motion. */
export const leave = { fade: 220, touch: 400, end: 600, fades: 240 } as const;

function smooth(x: number) {
  'worklet';
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/** How much of the sky is left, `out` ms after the app was ready. */
export function skyLeft(out: number) {
  'worklet';
  return 1 - smooth((out - leave.fade) / (leave.end - leave.fade));
}

/** `ms` since the app was opened, `out` since it was ready. `calm`: nothing moves. */
export function openingPose(ms: number, out: number, width: number, height: number, calm: boolean) {
  'worklet';
  const home = width / 2 - 34;
  const middle = height * .49;
  if (calm) return { x: home, y: middle, tilt: 0, size: 1.75, plane: 1, thread: 0, air: 0 };
  const w = ms / 1000 * 2 * Math.PI;
  const inn = smooth(ms / 700);
  const go = Math.max(0, Math.min(1, out / 520));
  const u = go * go * (1.6 - .6 * go);
  return {
    x: home - 92 * (1 - inn) + 6 * Math.sin(w * .35) + u * (width / 2 + 160),
    y: middle - 8 * Math.sin(w * .45) - u * height * .22,
    tilt: -8 * (1 - inn) - 4 * Math.sin(w * .45 + .7) - u * 16,
    size: 1.75 * (1 - .15 * u), plane: 1, thread: 1 - smooth(go / .6), air: 1,
  };
}
