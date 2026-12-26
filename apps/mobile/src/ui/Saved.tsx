import { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { useReducedMotion } from './Motion';
import { SymbolView } from './Symbol';

/** Something was saved, and nothing else on the page shows it. A switch needs no such word. */
export function Saved() {
  const air = useAttention();
  const calm = useReducedMotion();
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibilityWithOptions(t('Saved'), { queue: true });
  }, []);
  return <Animated.View entering={calm ? undefined : FadeIn.duration(200)} style={s.line}>
    <SymbolView name={{ ios: 'checkmark', android: 'check' }} size={15} tintColor={air.green} />
    <Text accessibilityLiveRegion="polite" style={[s.text, { color: air.green }]}>{t('Saved')}</Text>
  </Animated.View>;
}

const s = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  text: { fontSize: 15, lineHeight: 20, fontWeight: '600', flexShrink: 1 },
});
