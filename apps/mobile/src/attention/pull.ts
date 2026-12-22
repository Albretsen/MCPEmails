// Pull to refresh as plain steps. The scroll view reports how far it has been
// pulled past its top; everything here follows from that and from time, so it
// can run on the UI thread and in a test. Worklets capture each other when they
// are defined: keep helpers above the functions that use them.

export const READY = 64; // points: let go from here, and the gap kept open while checking
const KEEP = 3;          // a trembling finger at the line must not tick twice
const CHECK = 600;       // ms: a faster answer still reads as a check, not a flash
const LEAVE = 300;       // ms into the fly-off before the page settles
const GONE = 680;
const FADE = 300;
const STIFF = 13;        // 1/s, the critically damped return

export type Pull = {
  mode: 'idle' | 'load' | 'done' | 'fail';
  held: boolean;
  pull: number;   // from the scroll view: past the top is positive, scrolled away is negative
  shift: number;  // the gap we add on top, so the page stays open after the native return
  speed: number;
  peak: number;
  own: boolean;   // pulled by a finger, not a fling that ran into the top
  armed: boolean;
  lock: boolean;  // still holding when a check ended
  gate: number;   // fades the plane back in after that
  room: boolean;  // the last rows need extra scroll space while the page sits lower
  result: 'done' | 'fail' | null;
  pop: number;    // ms since armed
  age: number;    // ms since released
  out: number;    // ms since the check ended
  over: number;   // pose when the check ended
  from: number;
  clock: number;
};

export const still: Pull = {
  mode: 'idle', held: false, pull: 0, shift: 0, speed: 0, peak: READY, own: false, armed: false, lock: false,
  gate: 1, room: false, result: null, pop: 9000, age: 0, out: 0, over: 0, from: 0, clock: 0,
};

function clamp(x: number, a = 0, b = 1) {
  'worklet';
  return Math.max(a, Math.min(b, x));
}
function smooth(x: number) {
  'worklet';
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}
function mix(a: number, b: number, t: number) {
  'worklet';
  return a + (b - a) * t;
}

/** How low the page's top is, never less than resting. */
export function gap(s: Pull) {
  'worklet';
  return Math.max(0, s.pull) + s.shift;
}

// A gap the person already scrolled away stays until they come back to it.
// Removing it at once would move the rows they are reading.
function covered(s: Pull) {
  'worklet';
  return Math.max(0, -s.pull);
}

function arm(s: Pull): Pull {
  'worklet';
  if (s.mode !== 'idle') return s;
  const low = s.pull + s.shift;
  if (low < .5) return { ...s, own: false, armed: false, gate: 1, lock: false };
  const own = s.own || s.held;
  const lock = s.lock && !(s.held && low < READY / 2);
  const armed = s.held && !lock && s.gate === 1 && s.pull >= (s.armed ? READY - KEEP : READY);
  return { ...s, own, lock, armed, pop: armed && !s.armed ? 0 : s.pop };
}

export function grab(s: Pull): Pull {
  'worklet';
  return s.held ? s : { ...s, held: true };
}

export function move(s: Pull, to: number): Pull {
  'worklet';
  const pull = s.mode === 'idle' && s.shift === 0 ? Math.max(0, to) : to;
  if (pull === s.pull) return s;
  let shift = s.shift;
  if (s.mode === 'load') {
    // Grows as the native return shrinks. The sum glides from where the finger
    // let go to READY, and only grows, so a new grab follows the finger exactly.
    shift = Math.max(shift, READY * (1 - clamp(pull / s.peak)));
  } else if (shift <= covered(s) + .05) {
    shift = Math.min(shift, Math.max(0, -pull));
  }
  // Extra scroll space must not change under a finger or a return in progress.
  const room = pull > .5 ? s.room : shift > 0;
  return arm({ ...s, pull, shift, room });
}

export function release(s: Pull, cancelled = false): Pull {
  'worklet';
  if (!s.armed || cancelled) return { ...s, held: false, armed: false };
  return { ...s, held: false, armed: false, mode: 'load', peak: Math.max(READY, s.pull),
    shift: 0, speed: 0, age: 0, out: 0, result: null };
}

export function finish(s: Pull, ok: boolean): Pull {
  'worklet';
  return s.mode === 'load' ? { ...s, result: ok ? 'done' : 'fail' } : s;
}

export function advance(s: Pull, ms: number): Pull {
  'worklet';
  let n: Pull = { ...s, clock: s.clock + ms, pop: s.pop + ms };
  if (n.mode === 'load') {
    n.age += ms;
    if (n.result && n.age >= CHECK) {
      n.mode = n.result;
      n.over = Math.max(0, gap(n) - READY);
      n.from = gap(n);
    }
    return n;
  }
  if (n.mode !== 'idle') n.out += ms;
  if (n.mode !== 'done' || n.out > LEAVE) {
    const target = covered(n);
    const x = n.shift - target;
    if (x > .05) {
      const t = ms / 1000;
      const c = n.speed + STIFF * x;
      const e = Math.exp(-STIFF * t);
      n.shift = target + (x + c * t) * e;
      n.speed = (n.speed - STIFF * c * t) * e;
    } else {
      n.shift = Math.min(n.shift, target);
      n.speed = 0;
      if (!n.shift && n.pull <= .5) n.room = false;
    }
  }
  if (n.mode !== 'idle' && n.out > (n.mode === 'done' ? GONE : FADE)) {
    n = { ...n, mode: 'idle', lock: n.held, gate: 0, result: null };
  }
  if (n.mode === 'idle' && n.held && !n.lock && n.pull + n.shift >= .5) n.gate = clamp(n.gate + ms / 160);
  return arm(n);
}

/** Nothing left to draw or move: the frame loop stops here. */
export function resting(s: Pull) {
  'worklet';
  return s.mode === 'idle' && s.pull + s.shift < .5 && s.shift <= covered(s) && (s.shift > 0 || !s.room);
}

// Where the plane is, in points from the top left of the screen. (x, y) is the
// fold the thread is tied to. From the approved R3 design, drawn at 393 wide.
export function pose(s: Pull, width: number, top: number, calm: boolean) {
  'worklet';
  const low = gap(s);
  const home = width / 2 - 18.5;
  const height = (low: number) => top + (low + 12) / 2 + 13 * clamp(low / READY);
  const p = clamp((low - 6) / (READY - 6));
  const seen = s.own ? s.gate : 0;
  let x = mix(-58, home, 1 - Math.pow(1 - p, 1.25)) + Math.max(0, low - READY) * .5;
  let y = height(low);
  let tilt = mix(-16, 0, p);
  let plane = seen * smooth((low - 10) / 16);
  let thread = plane;
  let size = 1;
  let air = 0;
  let fade = 0;
  if (s.mode !== 'idle') {
    plane = thread = 1;
    air = s.mode === 'load' ? smooth(s.age / 300) : 1;
    if (s.mode !== 'load') {
      x = home + s.over * .5;
      y = height(s.from);
    }
    const w = (s.age + s.out) / 1000 * 2 * Math.PI;
    x += air * 4 * Math.sin(w * .8);
    y -= air * 4 * Math.sin(w * 1.05);
    tilt = -air * 4 * Math.sin(w * 1.05 + .7);
    if (s.mode === 'done') {
      const f = clamp(s.out / 640);
      const u = f * f * (1.6 - .6 * f);
      x += u * (width / 2 + 78.5);
      y -= u * 40;
      tilt -= u * 9;
      size = 1 - .12 * u;
      thread = 1 - smooth(f / .55);
      fade = clamp(s.out / 400);
    } else if (s.mode === 'fail') {
      plane = thread = 1 - smooth(s.out / 260);
    }
  }
  if (s.pop < 260) tilt -= 9 * Math.sin(Math.PI * s.pop / 260);
  let words = 0;
  if (calm) {
    x = home;
    y = height(s.mode === 'done' || s.mode === 'fail' ? s.from : low) - 14;
    tilt = 0;
    size = .9;
    thread = 0;
    plane = s.mode === 'idle' ? p * seen : s.mode === 'load' ? 1 : 1 - smooth(s.out / 260);
    words = s.mode === 'load' ? smooth((s.age - 80) / 160) : s.mode === 'idle' ? 0 : 1 - smooth(s.out / 160);
  }
  return { x, y, tilt, plane, thread, size, words, air: air * mix(1, .3, fade), low };
}

// The curl from the sign-in sky (ui/wake.ts) at a quarter size, tied to the
// plane, with waves that run back to the edge of the screen.
export function thread(clock: number, x: number, y: number, size: number, air: number) {
  'worklet';
  const ph = clock / 1000 * 2 * Math.PI;
  const k = .27 * size;
  const sway = (8 + 16 * air) * Math.sin(ph * .55);
  const crest = (8 + 18 * air) * Math.sin(ph * .45);
  const arc = (6 + 14 * air) * Math.sin(ph * .45 + 1.1);
  const X = (v: number) => (x + (v - 250) * k).toFixed(2);
  const Y = (v: number) => (y + (v - 411) * k).toFixed(2);
  const jx = x - 230 * k;
  const jy = y + (35 + arc) * k;
  const edge = Math.min(-20, jx - 60);
  const ey = y + 4 + air * 5 * Math.sin(ph * .45 + 2);
  return 'M' + edge.toFixed(2) + ' ' + ey.toFixed(2)
    + ' C' + mix(edge, jx, .4).toFixed(2) + ' ' + (ey - air * 6 * Math.sin(ph * .45 + 2.6) - 4).toFixed(2)
    + ' ' + mix(edge, jx, .7).toFixed(2) + ' ' + (jy + 3).toFixed(2) + ' ' + jx.toFixed(2) + ' ' + jy.toFixed(2)
    + ' C' + X(90 + sway) + ' ' + Y(437 + crest * .3) + ' ' + X(178 + sway) + ' ' + Y(368 + crest)
    + ' ' + X(138 + sway) + ' ' + Y(362 + crest)
    + ' C' + X(92 + sway) + ' ' + Y(354 + crest) + ' ' + X(60 - sway * .5) + ' ' + Y(461 + arc)
    + ' ' + X(163) + ' ' + Y(436 + arc * .5)
    + ' C' + X(193) + ' ' + Y(429 + arc * .3) + ' ' + X(223) + ' ' + Y(422) + ' ' + X(250) + ' ' + Y(411);
}
