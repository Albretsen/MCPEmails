import { t } from '../i18n/index.ts';
import { NotificationFeedbackType, notificationAsync } from 'expo-haptics';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, Extrapolation, interpolate, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { arrival } from './arrivalTiming';
import type { Clock } from './Breeze';
import type { useAuth } from '../auth/useAuth';

// Millisecond clock shared by the plane, wake and tick. Every visible change
// is interpolated by native views, with no JS callbacks on individual frames.
const duration = arrival.end;
export function useArrival(
  auth: ReturnType<typeof useAuth> | null, reducedMotion: boolean, play: () => () => void, dismissed = false,
) {
  const consumeFreshSignIn = auth?.consumeFreshSignIn;
  const [fresh] = useState(auth?.freshSignIn ?? true);
  const clock = useSharedValue(fresh && !reducedMotion ? 0 : duration);
  useEffect(() => {
    if (!fresh || dismissed) return;
    let stop: (() => void) | undefined;
    let haptic: ReturnType<typeof setTimeout> | undefined;
    let pending = true;
    const finish = () => {
      pending = false;
      stop?.();
      clearTimeout(haptic);
      cancelAnimation(clock);
      clock.value = duration;
    };
    const start = () => {
      if (!pending) return;
      pending = false;
      if (consumeFreshSignIn && !consumeFreshSignIn()) return finish();
      AccessibilityInfo.announceForAccessibility(consumeFreshSignIn ? t("You’re signed in") : t("Test mode. Sample data."));
      if (reducedMotion) {
        feedback();
        return finish();
      }
      clock.value = withTiming(duration, { duration, easing: Easing.linear });
      stop = play();
      haptic = setTimeout(feedback, arrival.settle);
    };
    // The provider sheet can still be dismissing when the session arrives.
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') start();
      else if (state === 'background' || !pending) finish();
    });
    if (AppState.currentState === 'active') start();
    else if (AppState.currentState === 'background') finish();
    return () => {
      listener.remove();
      finish();
    };
  }, [clock, consumeFreshSignIn, dismissed, fresh, play, reducedMotion]);
  return fresh ? clock : null;
}

function feedback() {
  void notificationAsync(NotificationFeedbackType.Success).catch(() => {});
}

function Stroke({ clock, ink, first }: { clock: Clock | null; ink: string; first?: boolean }) {
  const draw = useAnimatedStyle(() => ({
    transform: [{ scaleX: interpolate(clock?.value ?? duration,
      first ? [410, 565, 737] : [723, 780, arrival.settle], [0, .35, 1], Extrapolation.CLAMP) }],
  }));
  return (
    <View style={{
      position: 'absolute', left: first ? 11 : 18.5, top: first ? 22 : 31.5,
      transform: [{ rotate: first ? '45deg' : '-48deg' }], transformOrigin: 'left center',
    }}>
      <Animated.View style={[{
        width: first ? 14 : 25, height: 4, borderRadius: 2, backgroundColor: ink, transformOrigin: 'left center',
      }, draw]} />
    </View>
  );
}

export function ArrivalCheck({ clock, dark, takeoff = false }: { clock: Clock | null; dark: boolean; takeoff?: boolean }) {
  const fill = dark ? '#a6c3ff' : '#2143c8';
  const ink = dark ? '#111d33' : '#fff';
  const halo = useAnimatedStyle(() => ({
    opacity: interpolate(clock?.value ?? duration, [790, 930, 1370], [0, .19, 0], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(clock?.value ?? duration, [800, 960, 1170, 1370], [.9, 1.29, 1.6, 1.68], Extrapolation.CLAMP) }],
  }));
  const pop = useAnimatedStyle(() => ({
    opacity: interpolate(clock?.value ?? duration, takeoff ? [30, 230] : [290, 510], [0, 1], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(clock?.value ?? duration,
      takeoff ? [0, 60, 145, 230, 345, 740, 845, 930, 1020, 1100, 1220]
        : [280, 370, 450, 525, 610, 770, 860, 930, 1020, 1100, 1220],
      [.5, .58, .8, .96, 1, 1, .97, 1.09, 1.025, .993, 1], Extrapolation.CLAMP,
    ) }],
  }));

  return (
    <View style={styles.badge} accessible={false} pointerEvents="none">
      <Animated.View style={[styles.disc, { backgroundColor: fill }, halo]} />
      <Animated.View style={[styles.disc, { backgroundColor: fill }, pop]}>
        <Stroke first clock={clock} ink={ink} />
        <Stroke clock={clock} ink={ink} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { width: 48, height: 48, alignSelf: 'center' },
  disc: { ...StyleSheet.absoluteFill, borderRadius: 24 },
});
