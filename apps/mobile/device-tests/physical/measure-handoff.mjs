// Run locally against the readable part of a synthetic iPhone recording.
// The crop should contain stationary text, never a spinner or changing controls.
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const [file, start, end, crop] = process.argv.slice(2);
if (!file || !(Number(start) >= 0 && Number(end) > Number(start) && end - start <= 10) ||
    !/^\d+:\d+:\d+:\d+$/.test(crop)) {
  throw Error('Expected local video, start seconds, end seconds and width:height:x:y in recorded pixels');
}
const [width, height] = crop.split(':').map(Number);
const radius = Math.min(72, Math.floor(height / 4));
if (width < 60 || height < 60) throw Error('Use a larger region of readable text');
const result = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(Number(start)), '-i', resolve(file),
  '-t', String(end - start), '-vf', 'crop=' + crop + ':exact=1,scale=120:ih,format=gray',
  '-fps_mode', 'passthrough', '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 96 * 1024 * 1024 });
if (result.error) throw result.error;
if (result.status) throw Error(result.stderr.toString());
const size = 120 * height;
const count = result.stdout.length / size;
if (!Number.isInteger(count) || count < 2) throw Error('Expected at least two frames');
// Compare every frame to the last, settled frame. Horizontal samples of local
// contrast retain text baselines without depending on the light/dark theme.
function profile(i) {
  return Array.from({ length: height }, (_, y) => {
    const row = i * size + y * 120;
    let contrast = 0;
    for (let x = 1; x < 120; x++) contrast += Math.abs(result.stdout[row + x] - result.stdout[row + x - 1]);
    return contrast / 119;
  });
}
const final = profile(count - 1);
const middle = final.slice(radius, -radius);
const energy = middle.reduce((sum, x) => sum + x * x, 0);
if (energy < middle.length) throw Error('Insufficient contrast. Include more text.');
let maxShift = 0;
let uncertain = 0;
for (let i = 0; i < count; i++) {
  const frame = profile(i);
  let best = Infinity;
  let shift = 0;
  for (let dy = -radius; dy <= radius; dy++) {
    let error = 0;
    for (let y = radius; y < height - radius; y++) error += (frame[y + dy] - final[y]) ** 2;
    if (error < best) { best = error; shift = dy; }
  }
  if (best > energy * 0.2) uncertain++;
  else maxShift = Math.max(maxShift, Math.abs(shift));
}
console.log({ frames: count, maxVerticalShiftPixels: maxShift, uncertain });
if (uncertain || maxShift > 1) process.exitCode = 1;
