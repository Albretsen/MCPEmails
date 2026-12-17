import { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Animated, { Easing, FadeInUp, FadeOutUp, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { feedback, panel, useAttention } from '../attention/theme';
import { Touch } from '../ui/Touch';
import { useReducedMotion } from '../ui/Motion';

const enter = FadeInUp.duration(245).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System);
const exit = FadeOutUp.duration(155).easing(Easing.in(Easing.quad)).reduceMotion(ReduceMotion.System);

export function ForegroundBanner({ subject, dismiss, review }: {
  subject?: string; dismiss: () => void; review: (sheet: boolean) => void;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const title = 'New approval request';
  useEffect(() => {
    feedback();
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(title);
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (ms: number) => {
      if (live) timer = setTimeout(dismiss, Math.max(6500, ms));
    };
    if (Platform.OS === 'android') {
      void AccessibilityInfo.getRecommendedTimeoutMillis(6500).then(schedule, () => schedule(6500));
    } else {
      void AccessibilityInfo.isScreenReaderEnabled().then(on => schedule(on ? 15000 : 6500), () => schedule(6500));
    }
    return () => { live = false; clearTimeout(timer); };
  }, [dismiss]);
  return (
    <Animated.View entering={reduced ? undefined : enter} exiting={reduced ? undefined : exit}
      style={[s.outer, { top: inset.top + 8, maxWidth: 540, paddingHorizontal: Math.max(inset.left, inset.right, 12) }]}>
      <View style={[s.shadow, { backgroundColor: air.paper, borderCurve: panel.borderCurve }]}>
        <View style={[panel, s.card, { backgroundColor: air.paper, borderColor: air.line }]}>
          <Touch accessibilityRole="button" testID="approval-notification" accessibilityLiveRegion="polite"
            accessibilityHint="Opens the request for review" onPress={() => review(false)}
            onLongPress={() => { feedback(); review(true); }} onAccessibilityEscape={dismiss} style={s.open}>
            <View style={[s.icon, { backgroundColor: air.wash }]}>
              <SymbolView name={{ ios: 'paperplane.fill', android: 'send' }} size={21} tintColor={air.blue} />
            </View>
            <View style={s.copy}>
              <Text style={[s.title, { color: air.ink }]}>{title}</Text>
              <Text numberOfLines={1} style={[s.subject, { color: air.body }]}>{subject || 'Tap to review'}</Text>
            </View>
          </Touch>
          <Touch accessibilityRole="button" testID="dismiss-notification" accessibilityLabel="Dismiss notification"
            onPress={dismiss} style={s.close}>
            <SymbolView name={{ ios: 'xmark.circle.fill', android: 'close' }} size={22} tintColor={air.muted} />
          </Touch>
        </View>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  outer: { position: 'absolute', alignSelf: 'center', width: '100%', zIndex: 10 },
  shadow: { borderRadius: panel.borderRadius, shadowColor: '#071834', shadowRadius: 14, shadowOpacity: .17, shadowOffset: { width: 0, height: 6 } },
  card: { flexDirection: 'row', alignItems: 'center', borderWidth: StyleSheet.hairlineWidth, elevation: 6 },
  open: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, paddingVertical: 14 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 3 },
  title: { fontSize: 16, fontWeight: '600', letterSpacing: -.25 },
  subject: { fontSize: 15 },
  close: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
