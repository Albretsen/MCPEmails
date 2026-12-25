import { StyleSheet, useWindowDimensions } from 'react-native';
import Animated, { type SharedValue, useAnimatedProps, useAnimatedStyle } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { type pose, thread } from './pull.ts';
import { useAttention } from './theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** The paper plane and its thread, in a layer as wide as the screen. */
export function Plane({ at, clock, height }: {
  at: SharedValue<ReturnType<typeof pose>>; clock: SharedValue<number>; height: number;
}) {
  const air = useAttention();
  const { width } = useWindowDimensions();
  const line = useAnimatedProps(() => {
    const { x, y, size, air: wind, thread: opacity } = at.value;
    return { opacity, d: opacity ? thread(clock.value, x, y, size, wind) : 'M0 0' };
  });
  const plane = useAnimatedStyle(() => ({
    opacity: at.value.plane,
    transform: [
      { translateX: at.value.x - 12 }, { translateY: at.value.y - 29 },
      { rotate: at.value.tilt + 'deg' }, { scale: at.value.size },
    ],
  }));
  return <>
    <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
      <AnimatedPath animatedProps={line} stroke={air.dark ? '#b4ccff' : '#2143c8'} strokeOpacity={air.dark ? .7 : .42}
        strokeWidth={1.5} strokeLinecap="round" fill="none" />
    </Svg>
    <Animated.Image accessible={false} style={[s.plane, plane]}
      source={air.dark ? require('../ui/glider-night.png') : require('../ui/glider.png')} />
  </>;
}

const s = StyleSheet.create({
  plane: { position: 'absolute', top: 0, left: 0, width: 62, height: 32.13, transformOrigin: [12, 29, 0] },
});
