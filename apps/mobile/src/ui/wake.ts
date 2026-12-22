// The upper curl leads the lower arc. The two waves travel back toward
// the edge of the screen while the last handle stays locked to the fold.
export function wakePath(ms: number, dx: number, dy: number) {
  'worklet';
  const phase = ms * (2 * Math.PI / 4800);
  const sway = 19 * Math.sin(phase);
  const crest = 25 * Math.sin(phase * .75);
  const arc = 18 * Math.sin(phase * .75 + 1.1);
  const drift = 32 * Math.sin(phase * .75 + 2.2);
  const x = dx + sway;
  const y = dy + crest;
  return 'M-64 ' + (449 + drift) + ' C' + (64 + x) + ' ' + (439 + drift + dy)
    + ' ' + (173 + x) + ' ' + (370 + y)
    + ' ' + (135 + x) + ' ' + (364 + y)
    + ' C' + (89 + x) + ' ' + (356 + y)
    + ' ' + (42 + dx - sway) + ' ' + (463 + arc + dy)
    + ' ' + (163 + dx) + ' ' + (436 + arc * .5 + dy)
    + ' C' + (193 + dx) + ' ' + (429 + arc * .3 + dy)
    + ' ' + (223 + dx) + ' ' + (422 + dy) + ' ' + (250 + dx) + ' ' + (411 + dy);
}
