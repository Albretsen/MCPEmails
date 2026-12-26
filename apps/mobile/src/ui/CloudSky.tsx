import { createContext, type RefObject } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Image, StyleSheet, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle } from 'react-native-reanimated';
import { type Clock, cycle, useScreenWind } from './Breeze';
import { Flight } from './Flight';
import { Stars } from './Stars';

// Carry the focused sign-in screen's layout across the navigation handoff.
// This stores only geometry; the breeze clock is already shared.
export type SkyLayout = { height: number; inset: boolean };
export const DepartingSky = createContext<RefObject<SkyLayout | null> | null>(null);

// From the top of the screen to the bottom.
export const skyColors = {
  day: ['#80cbff', '#95d6ff', '#b6e3ff', '#c2eaff', '#b4e3ff', '#85c6ff'],
  night: ['#13284e', '#213b65', '#192e51', '#111d33', '#162a4b', '#26436f'],
} as const;

const travel = [0, 140, 340, 525, 750, 940, 1080];
const weather = [0, .3, .74, 1];

// The banks float on separate, longer cycles. The outside edges overscan
// their maximum horizontal displacement, including on a compact phone.
export function CloudSky({ width, height, dark, clock, canvas, offset, shown, insetFlight }: {
  insetFlight?: boolean;
  /** On a page that scrolls by `offset`: how much of it is on the screen. */
  shown?: number;
  width: number;
  height: number;
  dark: boolean;
  canvas: number;
  offset: Clock;
  clock?: Clock | null;
}) {
  const wind = useScreenWind();
  const scale = Math.max(height / 887, width / 1774);
  const bankWidth = Math.min(width * .62, height * .8);
  const mist = useAnimatedStyle(() => ({
    opacity: interpolate(clock?.value ?? 0, [0, 440, 640, 805, 940, 1050, 1270],
      [1, 1, .94, .78, .54, .34, .2], Extrapolation.CLAMP),
  }));
  const left = useAnimatedStyle(() => {
    const ms = clock?.value ?? 0;
    const time = wind.value + ms;
    return { transform: [
      { translateX: cycle(time, 23000, weather, [0, 7, -8, 0])
          + width * interpolate(ms, travel, [0, 0, -.04, -.13, -.27, -.4, -.46], Extrapolation.CLAMP) },
      { translateY: cycle(time, 17400, weather, [0, -3, 3.5, 0]) },
    ] };
  });
  const right = useAnimatedStyle(() => {
    const ms = clock?.value ?? 0;
    const time = wind.value + ms;
    return { transform: [
      { translateX: cycle(time, 19200, weather, [0, -6, 7, 0])
          + width * interpolate(ms, travel, [0, 0, .024, .095, .21, .33, .38], Extrapolation.CLAMP) },
      { translateY: cycle(time, 14200, weather, [0, 3, -4, 0])
          + height * interpolate(ms, travel, [0, 0, -.01, -.038, -.073, -.092, -.1], Extrapolation.CLAMP) },
    ] };
  });
  // Let the glider disappear into the sky before it reaches the navigation bar.
  const glider = useAnimatedStyle(() => ({
    opacity: (dark ? 1 : .78) * interpolate(offset.value, [0, height * .28], [1, 0], Extrapolation.CLAMP),
  }));
  // The clouds go along with the page, the colors stay where they are. Otherwise the top of a page that has scrolled
  // would be lighter than the bar above it.
  const still = useAnimatedStyle(() => ({ transform: [{ translateY: Math.max(0, offset.value) }] }));
  if (clock === null) return null;
  const behind = [StyleSheet.absoluteFill, shown !== undefined && { bottom: undefined, height: shown }, still];
  const bank = dark ? require('./bank-night.png') : require('./bank-day.png');
  const wisp = dark ? require('./wisp-night.png') : require('./wisp-day.png');
  const span = Math.min(width, canvas * .58);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View style={[StyleSheet.absoluteFill, mist]}>
        <Animated.View style={behind}>
          <LinearGradient colors={skyColors[dark ? 'night' : 'day']} locations={[0, .21, .37, .62, .84, 1]} style={{ flex: 1 }} />
        </Animated.View>
        <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}>
          {dark && <Stars width={width} height={canvas} breeze={wind} />}
          <Animated.Image
            accessible={false} source={bank}
            style={[{
              position: 'absolute', left: -10, top: (height - 887 * scale) / 2 + 418 * scale,
              width: 1000 * scale, height: 469 * scale,
            }, left]}
          />
          <Animated.Image
            accessible={false} source={wisp}
            style={[{
              position: 'absolute', right: -Math.max(10, bankWidth * .07), top: height * .57,
              width: bankWidth, height: bankWidth * (370 / 820),
            }, right]}
          />
          <Animated.View style={[StyleSheet.absoluteFill, right]}>
            <Image accessible={false} source={bank} style={{
              position: 'absolute', right: -span * .61, top: height * .78,
              width: span * .86, height: span * .403, transform: [{ scaleX: -1 }], opacity: .28,
            }} />
            <Image accessible={false} source={bank} style={{
              position: 'absolute', right: -span * .25, bottom: -span * .16,
              width: span * 1.22, height: span * .572, transform: [{ scaleX: -1 }], opacity: .74,
            }} />
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, left]}>
            <Image accessible={false} source={wisp} style={{
              position: 'absolute', left: -span * .8, top: height * 1.24,
              width: span * 1.08, height: span * .487, transform: [{ scaleX: -1 }], opacity: .24,
            }} />
            <Image accessible={false} source={wisp} style={{
              position: 'absolute', left: -span * .11, bottom: -span * .13,
              width: span * .82, height: span * .37, transform: [{ scaleX: -1 }], opacity: .6,
            }} />
          </Animated.View>
        </View>
        {!dark && <Animated.View style={[behind, { backgroundColor: '#459eff30' }]} />}
      </Animated.View>
      <Animated.View style={[{ height }, glider]}>
        <Flight width={width} height={height} clock={clock} wind={wind} dark={dark} inset={insetFlight} />
      </Animated.View>
    </View>
  );
}
