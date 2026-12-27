import { createContext, type ReactNode, type RefObject, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, FadeIn, ReduceMotion, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { SkyBackdrop, FlightHeader as OpeningBackdrop } from './SkyBackdrop';
import { Plane } from '../attention/Plane';
import { t } from '../i18n/index.ts';
import { useAir } from './Air';
import type { Clock } from './Breeze';
import { useReducedMotion } from './Motion';
import { leave, openingPose, skyLeft } from './openingPose.ts';

// Above everything that opens the app: one opening screen takes over from another, and the plane flies on.
type Flown = { clock: Clock; begun: RefObject<boolean> };
const Flown = createContext<Flown | null>(null);
export function OpeningClock({ children }: { children: ReactNode }) {
  const clock = useSharedValue(0);
  const [value] = useState<Flown>(() => ({ clock, begun: { current: false } }));
  return <Flown.Provider value={value}>{children}</Flown.Provider>;
}

type Props = {
  shown: boolean;
  /** The first page is under it: the plane flies off. Otherwise it only fades, to the sky of the sign-in page. */
  fly?: boolean;
  leaving?: boolean;
};

/** What covers the app until it can show something. */
export function Opening({ shown, fly = false, leaving = false }: Props) {
  const calm = useReducedMotion();
  const [gone, setGone] = useState(!shown);
  if (shown && gone) setGone(false);
  if (gone) return null;
  return <Cover shown={shown} leaving={leaving} flies={fly && !calm} done={() => setGone(true)} />;
}

function Cover({ shown, leaving, flies, done }: { shown: boolean; leaving: boolean; flies: boolean; done: () => void }) {
  /** Milliseconds since the app was ready, for the plane and for the whole screen. */
  const out = useSharedValue(0);
  const faded = useSharedValue(0);
  const label = leaving ? t('Signing out…') : t('Opening MCPEmails…');
  const slow = useSlowOpening(shown);
  useLayoutEffect(() => {
    if (shown) return;
    const [clock, end] = flies ? [out, leave.end] : [faded, leave.fades];
    clock.value = withTiming(end, { duration: end, easing: Easing.linear,
      // A fade is what Reduce Motion asks for. Without this it is skipped.
      reduceMotion: ReduceMotion.Never }, finished => {
      'worklet';
      if (finished) scheduleOnRN(done);
    });
    return () => { cancelAnimation(clock); clock.value = 0; };
    // Decided when it starts. `done` only sets state.
  }, [shown, out, faded]);
  const cover = useAnimatedStyle(() => ({
    opacity: shown ? 1 : skyLeft(out.value) * (1 - faded.value / leave.fades),
    pointerEvents: shown || (out.value > 0 && out.value < leave.touch) ? 'auto' as const : 'none' as const,
  }));
  const text = leaving ? label : slow && shown ? t('Taking longer than usual…') : undefined;
  return <Animated.View testID="launch" accessibilityViewIsModal={shown} accessibilityElementsHidden={!shown}
    importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
    style={[StyleSheet.absoluteFill, s.cover, cover]}>
    <View accessible accessibilityRole="progressbar" accessibilityLabel={text && !leaving ? label + ' ' + text : label}
      accessibilityState={{ busy: true }} accessibilityLiveRegion="polite" style={StyleSheet.absoluteFill}>
      <Sky out={out} text={text} leaving={leaving} />
    </View>
  </Animated.View>;
}

function useSlowOpening(shown: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [shown]);
  return slow;
}

export { OpeningBackdrop };

// Above the idle glider while verifying, then behind the flight in case
// the account takes longer to open. No timed delay before the first page.
export function AccountProgress({ exchanging }: { exchanging: boolean }) {
  const air = useAir();
  const slow = useSlowOpening(true);
  const showSky = !useReducedMotion() && exchanging;
  return <View style={[StyleSheet.absoluteFill, { justifyContent: 'center', zIndex: exchanging ? 3 : 1,
    backgroundColor: showSky ? 'transparent' : air.page }]}
    accessible accessibilityRole="progressbar" accessibilityState={{ busy: true }} accessibilityLiveRegion="polite"
    accessibilityLabel={slow ? t('Taking longer than usual…') : t('Opening MCPEmails…')}>
    {!showSky && <OpeningBackdrop />}
    <ActivityIndicator size="large" color={air.blue} />
    {slow && <View style={[s.below, { top: '58%' }]}><Words text={t('Taking longer than usual…')} /></View>}
  </View>;
}

function Words({ text }: { text: string }) {
  const air = useAir();
  const calm = useReducedMotion();
  return <Animated.View entering={calm ? undefined : FadeIn.duration(200)} style={s.words}>
    <Text style={[s.text, { color: air.body }]}>{text}</Text>
  </Animated.View>;
}

function Sky({ out, text, leaving }: { out: Clock; text?: string; leaving: boolean }) {
  const { page } = useAir();
  const calm = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const { clock, begun } = useContext(Flown)!;
  const [fresh] = useState(() => !begun.current);
  useEffect(() => {
    begun.current = true;
    return () => { begun.current = false; };
  }, [begun]);
  const frames = useFrameCallback(({ timeSincePreviousFrame }) => {
    'worklet';
    clock.value += Math.min(50, timeSincePreviousFrame ?? 0);
  }, false);
  useEffect(() => {
    if (fresh) clock.value = 0;
    const update = () => frames.setActive(!calm && AppState.currentState !== 'background');
    const listener = AppState.addEventListener('change', update);
    update();
    return () => { listener.remove(); frames.setActive(false); };
  }, [calm, clock, frames, fresh]);
  const at = useDerivedValue(() => openingPose(clock.value, out.value, width, height, calm));
  return <View style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: page }]}>
    {leaving ? <SkyBackdrop /> : <OpeningBackdrop />}
    <Animated.View pointerEvents="none" entering={fresh && !calm ? FadeIn.duration(120) : undefined} style={StyleSheet.absoluteFill}>
      <Plane sky at={at} clock={clock} height={height} />
    </Animated.View>
    {text && <View style={[s.below, { top: height * .49 + 56 }]}><Words text={text} /></View>}
  </View>;
}

const s = StyleSheet.create({
  cover: { zIndex: 2 },
  below: { position: 'absolute', left: 24, right: 24 },
  words: { alignItems: 'center' },
  text: { textAlign: 'center', fontSize: 16, lineHeight: 22 },
});
