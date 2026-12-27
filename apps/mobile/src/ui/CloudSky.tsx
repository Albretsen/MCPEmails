import { createContext, type RefObject } from 'react';
import Animated, { Extrapolation, interpolate, useAnimatedStyle } from 'react-native-reanimated';
import { type Clock, useScreenWind } from './Breeze';
import { Flight } from './Flight';

// Carry the focused sign-in screen's layout across the navigation handoff.
// This stores only geometry; the breeze clock is already shared.
export type SkyLayout = {
  height: number; inset: boolean;
  provider?: { x: number; y: number; width: number; registration: boolean };
};
export const DepartingSky = createContext<RefObject<SkyLayout | null> | null>(null);

// Draw only the moving plane. The page underneath owns the background, including during overscroll.
export function CloudSky({ width, height, dark, clock, offset, insetFlight }: {
  insetFlight?: boolean; width: number; height: number; dark: boolean; offset: Clock; clock?: Clock | null;
}) {
  const wind = useScreenWind();
  const glider = useAnimatedStyle(() => ({
    opacity: interpolate(offset.value, [0, height * .28], [1, 0], Extrapolation.CLAMP),
  }));
  if (clock === null) return null;
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, width, height }, glider]}>
    <Flight width={width} height={height} clock={clock} wind={wind} dark={dark} inset={insetFlight} />
  </Animated.View>;
}
