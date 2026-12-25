import { LinearGradient } from 'expo-linear-gradient';
import { createContext, type ReactNode, type RefObject, useContext, useEffect, useLayoutEffect, useState } from 'react';
import { AppState, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  cancelAnimation, Easing, FadeIn, ReduceMotion, useAnimatedStyle, useDerivedValue, useFrameCallback, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Plane } from '../attention/Plane';
import { t } from '../i18n/index.ts';
import { Page, useAir } from './Air';
import type { Clock } from './Breeze';
import { DepartingSky, skyColors } from './CloudSky';
import { useReducedMotion } from './Motion';
import { leave, openingPose, skyLeft } from './openingPose.ts';
import { Stars } from './Stars';

// Above everything that opens the app: one opening screen takes over from another, and the plane flies on.
type Flown = { clock: Clock; begun: RefObject<boolean> };
const Flown = createContext<Flown | null>(null);
export function OpeningClock({ children }: { children: ReactNode }) {
  const clock = useSharedValue(0);
  const [value] = useState<Flown>(() => ({ clock, begun: { current: false } }));
  return <Flown.Provider value={value}>{children}</Flown.Provider>;
}

const picture = (dark: boolean) => dark
  ? { bank: require('./bank-night.png'), wisp: require('./wisp-night.png') }
  : { bank: require('./bank-day.png'), wisp: require('./wisp-day.png') };

type Props = {
  shown: boolean;
  /** The first page is under it: the plane flies off. Otherwise it only fades, to the sky of the sign-in page. */
  fly?: boolean;
  leaving?: boolean;
  /** Right after a sign-in it keeps the sky of that page, which then flies off itself (App.tsx, Arrival). */
  signedIn?: boolean;
};

/** What covers the app until it can show something. */
export function Opening({ shown, fly = false, leaving = false, signedIn = false }: Props) {
  const calm = useReducedMotion();
  const [gone, setGone] = useState(!shown);
  if (shown ? gone : !gone && signedIn) setGone(!shown);
  if (gone) return null;
  return <Cover shown={shown} leaving={leaving} signedIn={signedIn} flies={fly && !calm} done={() => setGone(true)} />;
}

function Cover({ shown, leaving, signedIn, flies, done }: { shown: boolean; leaving: boolean; signedIn: boolean; flies: boolean; done: () => void }) {
  /** Milliseconds since the app was ready, for the plane and for the whole screen. */
  const out = useSharedValue(0);
  const faded = useSharedValue(0);
  const departure = useContext(DepartingSky);
  const label = leaving ? t('Signing out…') : t('Opening MCPEmails…');
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [shown]);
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
  }), [shown]);
  const text = leaving ? label : slow && shown ? t('Taking longer than usual…') : undefined;
  return <Animated.View testID="launch" accessibilityViewIsModal={shown} accessibilityElementsHidden={!shown}
    importantForAccessibility={shown ? 'auto' : 'no-hide-descendants'}
    style={[StyleSheet.absoluteFill, s.cover, cover]}>
    <View accessible accessibilityRole="progressbar" accessibilityLabel={text && !leaving ? label + ' ' + text : label}
      accessibilityState={{ busy: true }} accessibilityLiveRegion="polite" style={StyleSheet.absoluteFill}>
      {signedIn ? <Page sky={departure?.current} environment="staging" testLogin welcome>{text && <Words text={text} />}</Page>
        : <Sky out={out} text={text} />}
    </View>
  </Animated.View>;
}

function Words({ text }: { text: string }) {
  const air = useAir(true);
  const calm = useReducedMotion();
  return <Animated.View entering={calm ? undefined : FadeIn.duration(200)} style={s.words}>
    <Text style={[s.text, { color: air.body }]}>{text}</Text>
  </Animated.View>;
}

function Sky({ out, text }: { out: Clock; text?: string }) {
  const { dark } = useAir();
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
  const at = useDerivedValue(() => openingPose(clock.value, out.value, width, height, calm), [width, height, calm]);
  // The clouds drift, and part as the plane leaves.
  const part = useDerivedValue(() => { const u = Math.min(1, out.value / leave.end); return u * u; });
  const right = useAnimatedStyle(() => ({ transform: [
    { translateX: -10 * Math.sin(clock.value / 1770) + part.value * 70 }, { translateY: 4 * Math.sin(clock.value / 2600) }] }));
  const left = useAnimatedStyle(() => ({ transform: [
    { translateX: 10 * Math.sin(clock.value / 1990) - part.value * 80 }, { translateY: -4 * Math.sin(clock.value / 3100) }] }));
  const { bank, wisp } = picture(dark);
  const span = Math.min(560, width);
  const colors = skyColors[dark ? 'night' : 'day'];
  return <View style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: colors[0] }]}>
    <LinearGradient colors={colors} locations={[0, .21, .37, .62, .84, 1]} style={StyleSheet.absoluteFill} />
    {dark && <Stars width={width} height={height} breeze={clock} />}
    <Animated.Image accessible={false} source={wisp} style={[s.piece, { right: -span * .23, top: height * .11, width: span * .8, height: span * .361 }, right]} />
    <Animated.Image accessible={false} source={bank} style={[s.piece, { left: -span * .4, top: height * .655, width: span * 1.26, height: span * .591 }, left]} />
    <Animated.View style={[s.piece, { right: -span * .37, bottom: -span * .14 }, right]}>
      <Animated.Image accessible={false} source={bank} style={{ width: span * 1.26, height: span * .591, transform: [{ scaleX: -1 }] }} />
    </Animated.View>
    <Animated.View pointerEvents="none" entering={fresh && !calm ? FadeIn.duration(120) : undefined} style={StyleSheet.absoluteFill}>
      <Plane sky at={at} clock={clock} height={height} />
    </Animated.View>
    {text && <View style={[s.below, { top: height * .49 + 56 }]}><Words text={text} /></View>}
  </View>;
}

const s = StyleSheet.create({
  cover: { zIndex: 2 },
  piece: { position: 'absolute' },
  below: { position: 'absolute', left: 24, right: 24 },
  words: { alignItems: 'center' },
  text: { textAlign: 'center', fontSize: 16, lineHeight: 22 },
});
