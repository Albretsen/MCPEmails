// Milliseconds on the arrival.wav track. The whoosh crests around 560, as
// the plane crosses the sky, and the pop lands with the tick around 900.
export const arrival = {
  settle: 910,
  clearTrail: 990,
  clearCheck: 1050,
  reveal: 1060,
  end: 1270,
} as const;

export function fadeOut(time: number, start: number, end: number) {
  'worklet';
  const t = Math.max(0, Math.min(1, (time - start) / (end - start)));
  return 1 - t * t * (3 - 2 * t);
}

// Match native hit testing to the reveal in the same UI-thread frame.
export function skyPointerEvents(time: number) {
  'worklet';
  return time < arrival.reveal ? 'box-only' as const : 'none' as const;
}
