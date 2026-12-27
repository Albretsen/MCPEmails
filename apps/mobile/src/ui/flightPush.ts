/** Continue from the exact resting pose, then clear the window before the mailbox fades in. */
export function takeoff(ms: number, distance: number) {
  'worklet';
  const t = Math.max(0, Math.min(ms / 840, 1));
  return { x: distance * t * t, y: -distance * .28 * t * t, bank: -9 * Math.sin(Math.PI * t) };
}

/** A tap at an edge nudges the paper away. At the exact centre it floats up. */
export function flightPush(x: number, y: number, width: number, height: number) {
  const away = (point: number, span: number) => Math.min(1, Math.max(-1, 1 - 2 * point / span));
  const dx = away(x, width), dy = away(y, height);
  const radius = Math.hypot(dx, dy);
  const gain = 1 / Math.max(.55, radius);
  return { x: 29 * dx * gain, y: 19 * dy * gain - 10 * Math.max(0, 1 - radius * 3) };
}
