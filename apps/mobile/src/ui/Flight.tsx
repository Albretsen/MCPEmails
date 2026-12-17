import { StyleSheet, View } from 'react-native';
import Animated, {
  Extrapolation, interpolate, useAnimatedProps, useAnimatedStyle, useDerivedValue,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { arrival, fadeOut } from './arrivalTiming';
import { type Clock, cycle } from './Breeze';

const AnimatedPath = Animated.createAnimatedComponent(Path);

// AirHome uses the "breeze" variant of lab/air/Sky.tsx. Its original paper
// texture is 1774 × 887. The trailing fold at (250, 411) is the bank pivot.
const loopStops = [0, .125, .25, .375, .5, .625, .75, .875, 1];
const legs = [
  // milliseconds, horizontal travel (viewport left after pivot), vertical travel
  [175, -.022, .012], [460, .12, -.052], [670, .317, -.076],
  [850, .54, -.063], [1070, .85, -.2], [1250, 1.24, -.47],
];

function flightAt(wind: number, ms: number, distance: number) {
  'worklet';
  // Continue the breeze from its current phase and tangent until the
  // aircraft gains speed. The launch clock takes over from the idle clock.
  const t = wind + ms;
  const carry = interpolate(ms, [0, 175, 590, 1030, 1250], [1, 1, .6, .07, 0], Extrapolation.CLAMP);
  const sail = cycle(t, 13000, [0, .14, .45, .67, .86, 1], [0, 33, -17, 12, -12, 0]);
  const lift = cycle(t, 8400, [0, .14, .46, .69, .92, 1], [0, -33, 6, -16, 5, 0]);
  const tilt = cycle(t, 6200, [0, .11, .38, .64, .88, 1], [0, -5, 3, -2, 3, 0]);
  const lag = cycle(t, 14000, loopStops, [0, -13, -22, -14, 1, 10, -3, -8, 0]);
  const loop = cycle(t, 14000, loopStops, [0, 8, -9, -13, -5, 8, 13, 4, 0]);
  const pull = cycle(Math.min(ms, 175), 350, [0, .5, 1], [0, 1, 0]);
  const dx = sail * carry + distance * legs[0][1] * pull;
  const dy = lift * carry + 887 * legs[0][2] * pull;
  let x = 250 + dx;
  let y = 411 + dy;
  // Keep the offscreen end outside the left edge. The fixed final control
  // point preserves the tangent into the tail while the loop ripples.
  let d = 'M-64 449 C' + (64 + loop + dx) + ' ' + (439 + lag + dy)
    + ' ' + (173 + loop + dx) + ' ' + (370 + lag + dy)
    + ' ' + (135 + loop + dx) + ' ' + (364 + lag + dy)
    + ' C' + (89 + loop + dx) + ' ' + (356 + lag + dy)
    + ' ' + (42 + loop + dx) + ' ' + (463 + lag + dy)
    + ' ' + (163 + loop + dx) + ' ' + (436 + lag + dy)
    + ' C' + (193 + loop + dx) + ' ' + (429 + lag + dy)
    + ' ' + (223 + dx) + ' ' + (422 + dy) + ' ' + x + ' ' + y;

  // Append only the flown portion of each cubic. Subdivide at the exact
  // aircraft position, so the path endpoint and the pivot cannot diverge.
  for (let i = 0; i < legs.length - 1 && ms > legs[i][0]; i++) {
    const a = legs[Math.max(0, i - 1)];
    const b = legs[i];
    const c = legs[i + 1];
    const next = legs[Math.min(legs.length - 1, i + 2)];
    const span = c[0] - b[0];
    const u = Math.min(1, (ms - b[0]) / span);
    const v = 1 - u;
    const enter = i === 0 ? 0 : span / (3 * (c[0] - a[0]));
    const exit = span / (3 * (next[0] - b[0]));
    const endX = x + distance * (c[1] - b[1]);
    const endY = y + 887 * (c[2] - b[2]);
    const qx = x + distance * (c[1] - a[1]) * enter;
    const qy = y + 887 * (c[2] - a[2]) * enter;
    const rx = endX - distance * (next[1] - b[1]) * exit;
    const ry = endY - 887 * (next[2] - b[2]) * exit;
    const x1 = v*x + u*qx;
    const y1 = v*y + u*qy;
    const x2 = v*x1 + u*(v*qx + u*rx);
    const y2 = v*y1 + u*(v*qy + u*ry);
    x = v*x2 + u*(v*v*qx + 2*v*u*rx + u*u*endX);
    y = v*y2 + u*(v*v*qy + 2*v*u*ry + u*u*endY);
    d += ' C' + x1 + ' ' + y1 + ' ' + x2 + ' ' + y2 + ' ' + x + ' ' + y;
  }
  return { x, y, d, tilt: tilt * carry };
}

type Props = { width: number; height: number; clock?: Clock; wind: Clock; dark: boolean; inset?: boolean };

export function Flight({ width, height, clock, wind, dark, inset }: Props) {
  const scale = Math.max(height / 887, width / 1774);
  const offset = (height - 887 * scale) / 2;
  const ink = dark ? '#b4ccff' : 'white';
  // Keep the glider and its full wake together, clear of a floating back button.
  const left = inset ? Math.max(76, width * .5 - 325 * scale) : 0;
  // Keep the original wind-up, then cross the sky at the crest of the air
  // sound. The length available to fly is shorter on inset signup screens.
  const travel = useDerivedValue(() => interpolate(clock?.value ?? 0,
    [0, 175, 420, 635, 960], [0, 175, 525, 840, 1250], Extrapolation.CLAMP));
  const flight = useDerivedValue(() => flightAt(wind.value, travel.value, (width - left) / scale - 250));
  const trail = useAnimatedProps(() => ({
    d: flight.value.d,
    opacity: .95 * fadeOut(clock?.value ?? 0, 525, arrival.clearTrail),
  }));
  const plane = useAnimatedStyle(() => {
    const ms = travel.value;
    const { x, y, tilt } = flight.value;
    const bank = interpolate(ms, [0, 175, 335, 490, 650, 790, 920, 1100, 1250],
      [0, 7, -3, 4, 27, 30, 15, -10, -20], Extrapolation.CLAMP);
    return { opacity: fadeOut(clock?.value ?? 0, 850, arrival.clearTrail), transform: [
      { translateX: (x - 250) * scale },
      { translateY: (y - 411) * scale },
      { rotate: (tilt + bank) + 'deg' },
      { scaleY: interpolate(ms, [0, 185, 425, 710, 860, 1050, 1250], [1, .985, 1, .83, .91, 1, .92], Extrapolation.CLAMP) },
      { scale: interpolate(ms, [0, 175, 495, 750, 1100, 1250], [1, .98, 1.05, 1.08, .83, .68], Extrapolation.CLAMP) },
    ] };
  });

  return (
    <View style={[StyleSheet.absoluteFill, { top: offset, left }]}>
      <Svg width={1774 * scale} height={887 * scale} viewBox="0 0 1774 887">
        {inset && <Defs>
          <LinearGradient id="wake" gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={96} y2={0}>
            <Stop offset={0} stopColor={ink} stopOpacity={0} />
            <Stop offset={1} stopColor={ink} />
          </LinearGradient>
        </Defs>}
        <AnimatedPath animatedProps={trail} stroke={inset ? 'url(#wake)' : ink} strokeWidth={3.5} strokeLinecap="round" fill="none" />
      </Svg>
      <Animated.Image
        accessible={false}
        source={dark ? require('./glider-night.png') : require('./glider.png')}
        style={[{
          position: 'absolute', left: 203 * scale, top: 296 * scale,
          transformOrigin: [47 * scale, 115 * scale, 0],
          width: 247 * scale, height: 128 * scale,
        }, plane]}
      />
    </View>
  );
}
