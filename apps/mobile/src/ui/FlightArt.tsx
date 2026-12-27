import type { ComponentRef, Ref } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useDerivedValue, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useAir } from './Air';
import { type Clock, useScreenWind } from './Breeze';
import { flightPush, takeoff } from './flightPush';
import { fadeOut } from './arrivalTiming';
import { useReducedMotion } from './Motion';
import { Brand } from './Brand';

const Trail = Animated.createAnimatedComponent(Path);
type Props = {
  width: number; compact?: boolean; registration?: boolean; step?: number;
  flightRef?: Ref<ComponentRef<typeof View>>;
};

export function PaperPlane({ width }: { width: number }) {
  const { dark } = useAir();
  return <Animated.Image accessible={false} fadeDuration={0}
    source={dark ? require('./glider-night.png') : require('./glider.png')}
    style={{ width, height: width * 128 / 247 }} />;
}

export function FlightArt({ compact, ...props }: Props) {
  const { dark } = useAir();
  return <View pointerEvents="box-none" style={{ alignItems: 'center', gap: compact ? 8 : 20 }}>
    <Brand large color={dark ? '#eff5ff' : '#0b2445'} />
    <PaperFlight {...props} />
  </View>;
}

export function PaperFlight({ width, registration, step, flightRef, clock, distance = 0 }: Props & {
  clock?: Clock; distance?: number;
}) {
  const { dark } = useAir();
  const reduced = useReducedMotion();
  const wind = useScreenWind();
  const scale = width / 354;
  const progress = Math.max(0, Math.min(Math.round(step ?? 0), 2));
  const plane = 177;
  const height = plane * 128 / 247;
  const left = 111 + (registration ? 10 : progress * 12);
  const top = 33 - (registration ? 6 : progress * 4);
  const pushX = useSharedValue(0), pushY = useSharedValue(0);
  const position = useDerivedValue(() => {
    const time = !reduced && wind ? (wind.value + (clock?.value ?? 0)) / 1000 : 0;
    const x = 6 * Math.sin(time * .97) + pushX.value;
    const y = 5 * Math.sin(time * 1.39) + pushY.value;
    const angle = -3 * Math.sin(time * 1.27) + pushX.value * .14 + pushY.value * .09 - (registration ? 4 : progress * 2);
    return { x, y, angle, wave: Math.sin(time * 1.15) * 6 };
  });
  // Pivot on the rear fold of the original texture, so the wake stays attached while banking.
  const pivotX = plane * 47 / 247, pivotY = plane * 115 / 247;
  const pose = useAnimatedStyle(() => {
    const { x, y, angle } = position.value;
    const out = takeoff(clock?.value ?? 0, distance);
    return { transform: [{ translateX: scale * x + out.x }, { translateY: scale * y + out.y }, { rotate: (angle + out.bank) + 'deg' }] };
  });
  const wake = useAnimatedProps(() => {
    const { x, y, wave } = position.value;
    const ms = clock?.value ?? 0;
    const out = takeoff(ms, distance);
    const end = left + pivotX + x + out.x / scale, tail = top + pivotY + y + out.y / scale;
    return { opacity: fadeOut(ms, 400, 720), d: 'M-10 ' + (88 + wave) + ' C33 141 90 ' + (154 - wave) + ' 87 97 C84 ' +
      (64 + wave) + ' 57 78 65 108 C74 ' + (138 - wave) + ' ' + (end - 30) + ' ' + (tail + 13) + ' ' + end + ' ' + tail };
  });
  const nudge = (value: number) => withSequence(
    withTiming(value, { duration: 165, easing: Easing.out(Easing.cubic) }),
    withTiming(0, { duration: 820, easing: Easing.inOut(Easing.cubic) }),
  );
  return <View ref={flightRef} collapsable={false} pointerEvents="box-none" style={{ width, height: 180 * scale }}>
    <View pointerEvents="none">
      <Svg width={width} height={180 * scale} viewBox="0 0 354 180" fill="none">
        <Trail animatedProps={wake} stroke={dark ? '#d4e6ffbc' : '#ffffffed'}
          strokeWidth={2} strokeDasharray="4 6" strokeLinecap="round" />
      </Svg>
    </View>
    <Pressable accessible={false} disabled={!!clock} testID={clock ? undefined : 'paper-plane'} hitSlop={12}
      style={({ pressed }) => ({ position: 'absolute', left: left * scale, top: top * scale, opacity: reduced && pressed ? .78 : 1 })}
      onPressIn={({ nativeEvent: { locationX, locationY } }) => {
        if (reduced) return;
        const impulse = flightPush(locationX, locationY, plane * scale, height * scale);
        pushX.value = nudge(impulse.x);
        pushY.value = nudge(impulse.y);
      }}>
      <Animated.View pointerEvents="none" style={[{ transformOrigin: [pivotX * scale, pivotY * scale, 0] }, pose]}>
        <PaperPlane width={plane * scale} />
      </Animated.View>
    </Pressable>
  </View>;
}
