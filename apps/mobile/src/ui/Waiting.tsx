import { useIsFocused } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { AccessibilityInfo, AppState, Platform, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { FADE, fade } from './bars.ts';
import { useReducedMotion } from './Motion';
import { OVERLAY } from './scale.ts';
import { SymbolView } from './Symbol';
import { Words } from './Words';

/** The connection dropped while a page is open. A thin line right under its title, gone by itself once the app is back.
 * Whatever changes something waits meanwhile. */
export function Waiting({ shown, start = false, bar }: {
  shown?: boolean; /** Under a title that starts at the left. */ start?: boolean;
  /** Right below the system's bar and above what scrolls. Then the page fades out below this line and not over it (ui/Header.tsx). */
  bar?: boolean;
}) {
  const air = useAttention();
  const reduced = useReducedMotion();
  useEffect(() => {
    if (shown && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibilityWithOptions(t('Waiting for connection'), { queue: true });
  }, [shown]);
  if (!shown) return null;
  return <Animated.View testID="waiting-for-connection" entering={reduced ? undefined : FadeIn.duration(200)} exiting={reduced ? undefined : FadeOut.duration(150)}
    style={[s.line, start && { justifyContent: 'flex-start', paddingHorizontal: 0 }, bar && s.bar]}>
    <View><SymbolView name={{ ios: 'wifi.slash', android: 'wifi_off' }} size={16} tintColor={air.amber} /></View>
    <Words beside={72} {...bar && { maxFontSizeMultiplier: OVERLAY }} accessibilityLiveRegion="polite" style={[s.text, { color: air.amber }]}>{t('Waiting for connection')}</Words>
    {bar && <LinearGradient pointerEvents="none" {...fade(air.page)} style={s.edge} />}
  </Animated.View>;
}

/** For a page that doesn't try again by itself. Only while it is in front. */
export function useRetry(waiting: boolean, retry: () => void) {
  const focused = useIsFocused();
  useEffect(() => {
    if (!waiting || !focused) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') retry(); }, 5000);
    return () => clearInterval(timer);
  }, [waiting, focused, retry]);
}

const s = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 20 },
  text: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
  // Over the page that comes after it.
  bar: { paddingTop: FADE, zIndex: 1 },
  edge: { position: 'absolute', left: 0, right: 0, bottom: -FADE, height: FADE },
});
