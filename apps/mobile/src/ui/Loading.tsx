import { useIsFocused } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, useDerivedValue, useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { Plane } from '../attention/Plane';
import { pose, READY, still } from '../attention/pull.ts';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { useReducedMotion } from './Motion';

const HEIGHT = 110;

/** The first load of a page that has nothing to show yet: the plane from pull to refresh, waiting in the middle. */
export function Loading() {
  const air = useAttention();
  const calm = useReducedMotion();
  const { width } = useWindowDimensions();
  // A tab is there before it is opened, and nothing is read until then.
  const visible = useIsFocused();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [visible]);
  const clock = useSharedValue(0);
  const frames = useFrameCallback(({ timeSincePreviousFrame }) => {
    'worklet';
    clock.value += Math.min(50, timeSincePreviousFrame ?? 0);
  }, false);
  useEffect(() => { frames.setActive(visible && !calm); }, [frames, visible, calm]);
  const at = useDerivedValue(() => ({
    ...pose({ ...still, mode: 'load', shift: READY, age: 1000 + clock.value }, width, 0, calm), words: 0,
  }), [width, calm]);
  return <View accessible accessibilityRole="progressbar" accessibilityLabel={t('Loading')} accessibilityState={{ busy: true }} style={s.page}>
    {/* As wide as the screen, whatever the margins of the page: the thread comes in from the edge. An answer that comes at once shows nothing. */}
    <Animated.View entering={FadeIn.delay(150).duration(250)} pointerEvents="none" style={{ width, height: HEIGHT }}>
      <Plane at={at} clock={clock} height={HEIGHT} />
    </Animated.View>
    {slow && <Text accessibilityLiveRegion="polite" style={[s.slow, { color: air.body }]}>{t('Taking longer than usual…')}</Text>}
  </View>;
}

const s = StyleSheet.create({
  page: { flexGrow: 1, minHeight: 280, alignItems: 'center', justifyContent: 'center' },
  slow: { fontSize: 15, lineHeight: 21, textAlign: 'center', paddingHorizontal: 12 },
});
