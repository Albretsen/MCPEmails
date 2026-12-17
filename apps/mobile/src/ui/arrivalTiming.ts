// Milliseconds on the existing arrival.wav track. The air peaks at 600–650,
// followed by two notes around 750 and 910. The sound can ring out after
// the destination is completely visible.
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
