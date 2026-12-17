import { NavigationContext } from '@react-navigation/native';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useFrameCallback, useSharedValue, type FrameInfo, type SharedValue } from 'react-native-reanimated';

export type Clock = SharedValue<number>;
export const Breeze = createContext<Clock | null>(null);

// Keep time above the navigator. A Google sheet, form submission or the
// handoff to Session must never restart the wind at the top of its cycle.
export function useBreeze(visible: boolean, reducedMotion: boolean) {
  const elapsed = useSharedValue(0);
  const advance = useCallback(({ timeSincePreviousFrame }: FrameInfo) => {
    'worklet';
    if (timeSincePreviousFrame != null) elapsed.value += Math.min(50, timeSincePreviousFrame);
  }, [elapsed]);
  const frame = useFrameCallback(advance, false);
  useEffect(() => {
    const update = () => frame.setActive(visible && !reducedMotion && AppState.currentState !== 'background');
    const listener = AppState.addEventListener('change', update);
    update();
    return () => {
      listener.remove();
      frame.setActive(false);
    };
  }, [visible, reducedMotion, frame]);
  return elapsed;
}

// A native stack keeps the covered route mounted. Freeze its pose while a
// password screen is above it, then rejoin the same wind on swipe-back.
export function useScreenWind() {
  const navigation = useContext(NavigationContext);
  const wind = useContext(Breeze)!;
  const frozen = useSharedValue(0);
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    if (!navigation) return;
    const blur = navigation.addListener('blur', () => {
      frozen.value = wind.value;
      setCovered(true);
    });
    const focus = navigation.addListener('focus', () => setCovered(false));
    return () => { blur(); focus(); };
  }, [navigation, frozen, wind]);
  return covered ? frozen : wind;
}

// Ease to each extremum, including across the cycle boundary.
export function cycle(ms: number, period: number, stops: number[], values: number[]) {
  'worklet';
  const phase = (ms % period) / period;
  let end = 1;
  while (end < stops.length - 1 && phase > stops[end]) end++;
  const start = end - 1;
  const t = (phase - stops[start]) / (stops[end] - stops[start]);
  return values[start] + (values[end] - values[start]) * t * t * (3 - 2 * t);
}
