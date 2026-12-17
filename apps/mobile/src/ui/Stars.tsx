import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';

type Props = { width: number; height: number; breeze: SharedValue<number> };

// Fixed positions keep the same sky across navigation. Leave room for the
// status bar, the glider's idle arc and the central column of text.
const dust = [
  // x, y, diameter in points, opacity
  [.044, .101, 1.2, .53], [.166, .088, 1, .39], [.269, .096, 1.5, .58],
  [.346, .075, 1, .33], [.454, .094, 1.2, .56], [.606, .079, 1, .36],
  [.648, .108, 1.6, .61], [.788, .088, 1, .46], [.943, .102, 1.4, .54],
  [.192, .118, 1, .34], [.517, .128, 1, .38], [.568, .149, 1.5, .58],
  [.727, .135, 1.2, .47], [.842, .149, 1, .38], [.969, .175, 1.2, .52],
  [.469, .184, 1.4, .56], [.611, .176, 1, .41], [.668, .195, 1.3, .58],
  [.864, .201, 1.4, .46], [.296, .202, 1.1, .39], [.368, .221, 1.3, .43],
  [.552, .246, 1.2, .48], [.711, .229, 1, .4], [.751, .214, 1, .33],
  [.075, .258, 1.4, .29], [.232, .287, 1, .35], [.658, .273, 1, .27],
  [.919, .267, 1.3, .34], [.148, .334, 1.3, .37], [.824, .314, 1, .41],
  [.941, .378, 1.5, .4], [.055, .397, 1.2, .33], [.202, .416, 1, .28],
  [.872, .433, 1.2, .35], [.036, .516, 1, .24], [.952, .539, 1, .33],
  [.923, .586, 1.4, .25], [.069, .622, 1.2, .23],
] as const;

// Only these lights change brightness. A second, slower wave varies the
// intensity of each peak without moving the stars or running another timer.
const lights = [
  // x, y, core diameter, period in ms, phase, length of diffraction rays
  [.107, .118, 2.1, 4870, .8, 0], [.538, .091, 2.4, 6120, 4.1, 8],
  [.89, .119, 1.9, 4360, 3, 0], [.76, .163, 2.7, 5280, 1.6, 11],
  [.424, .235, 1.9, 3770, 5.2, 0], [.587, .21, 2.2, 5620, .2, 0],
  [.964, .302, 1.7, 6910, 2.7, 0], [.099, .298, 1.9, 5850, 4.8, 0],
] as const;

function Twinkle({ breeze, light, width, height }: Props & { light: typeof lights[number] }) {
  const [x, y, size, period, phase, rays] = light;
  const shimmer = useAnimatedStyle(() => {
    const t = breeze.value * 2 * Math.PI / period;
    const pulse = .5 + .5 * Math.sin(t + phase);
    const strength = .84 + .16 * Math.sin(.41 * t + 2 * phase);
    return { opacity: (.38 + .62 * pulse * pulse * strength) * (y > .27 ? .63 : 1) };
  });

  return (
    <Animated.View style={[{ position: 'absolute', left: x * width - 10, top: y * height - 10 }, shimmer]}>
      <Svg width={20} height={20} viewBox="-10 -10 20 20">
        <Defs>
          <RadialGradient id="glow">
            <Stop stopColor="#e8f7ff" stopOpacity={.8} offset={0} />
            <Stop stopColor="#91cbff" stopOpacity={.28} offset={.28} />
            <Stop stopColor="#75afff" stopOpacity={0} offset={1} />
          </RadialGradient>
        </Defs>
        <Circle r={size * 3.4} fill="url(#glow)" />
        {rays > 0 && (
          <Path
            d="M0 -5 Q.27 -.34 4 0 Q.27 .34 0 5 Q-.27 .34 -4 0 Q-.27 -.34 0 -5Z"
            scale={rays / 10}
            fill="#dff4ff"
          />
        )}
        <Circle r={size / 2} fill="#f4fbff" />
      </Svg>
    </Animated.View>
  );
}

export const Stars = memo(function Stars({ width, height, breeze }: Props) {
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}>
      {dust.map(([x, y, size, opacity]) => (
        <View key={x} style={{
          position: 'absolute', left: width * x, top: height * y,
          width: size, height: size, opacity, backgroundColor: '#d9eaff', borderRadius: size / 2,
        }} />
      ))}
      {lights.map(light => (
        <Twinkle key={light[0]} light={light} width={width} height={height} breeze={breeze} />
      ))}
    </View>
  );
});
