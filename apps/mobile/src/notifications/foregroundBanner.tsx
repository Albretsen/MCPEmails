import { t } from '../i18n/index.ts';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { SymbolView } from '../ui/Symbol';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { bannerFrame, finishBanner, remainingBannerTime, type Banner } from './bannerTransition';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { feedback, panel, useAttention } from '../attention/theme';
import { Touch } from '../ui/Touch';
import { useReducedMotion } from '../ui/Motion';
import { topPlace } from '../ui/topPlace.ts';

type Actions = {
  lease: { current: { key: string; started: number } | null };
  deferred?: boolean;
  dismiss: () => void; review: (sheet: boolean) => void;
};

// Keep the outgoing card mounted through its last frame. A newer arrival can
// replace the pending one without restarting the exit or leaving stacked cards.
export function ForegroundBanner({ current, ...actions }: Actions & { current?: Banner }) {
  const reduced = useReducedMotion();
  const [previous, setPrevious] = useState(current);
  const { shown, leaving } = bannerFrame(previous, current, reduced);
  useLayoutEffect(() => { setPrevious(shown); }, [shown]);
  const finished = useCallback((key: string) => setPrevious(old => finishBanner(old, key)), []);
  return shown ? <Card key={shown.key} banner={shown} leaving={leaving} finished={finished}
    {...actions} /> : null;
}

function Card({ banner, leaving, finished, dismiss, review, lease, deferred }: Actions & {
  banner: Banner; leaving: boolean; finished: (key: string) => void;
}) {
  const { key, subject } = banner;
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);
  const motion = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: -22 * (1 - progress.value) }],
  }));
  useLayoutEffect(() => {
    if (reduced) progress.value = 1;
    else if (leaving) {
      progress.value = withTiming(0, { duration: 170, easing: Easing.in(Easing.quad) }, done => {
        if (done) scheduleOnRN(finished, key);
      });
    } else {
      progress.value = withTiming(1, { duration: 210, easing: Easing.out(Easing.cubic) });
    }
    return () => cancelAnimation(progress);
  }, [finished, key, leaving, progress, reduced]);

  // Whatever else is said at the top waits until this is gone.
  useLayoutEffect(() => topPlace.join(Symbol(), true), []);
  const title = t('New approval request');
  useEffect(() => {
    if (leaving || lease.current?.key === key) return;
    lease.current = { key, started: Date.now() };
    feedback();
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(title);
  }, [lease, key, leaving]);
  useEffect(() => {
    if (leaving) return;
    const started = lease.current?.started ?? Date.now();
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (ms: number) => {
      if (!live) return;
      clearTimeout(timer);
      timer = setTimeout(dismiss, remainingBannerTime(started, ms));
    };
    schedule(15000);
    if (Platform.OS === 'android') {
      void AccessibilityInfo.getRecommendedTimeoutMillis(6500).then(schedule, () => schedule(6500));
    } else {
      void AccessibilityInfo.isScreenReaderEnabled().then(on => schedule(on ? 15000 : 6500), () => schedule(6500));
    }
    return () => { live = false; clearTimeout(timer); };
  }, [dismiss, leaving, lease]);
  return (
    <Animated.View pointerEvents={leaving ? 'none' : 'auto'} accessibilityElementsHidden={leaving}
      importantForAccessibility={leaving ? 'no-hide-descendants' : 'auto'}
      style={[s.outer, motion, { top: inset.top + 8, maxWidth: 540, paddingHorizontal: Math.max(inset.left, inset.right, 12) }]}>
      <View style={[s.shadow, { backgroundColor: air.paper, borderCurve: panel.borderCurve }]}>
        <View style={[panel, s.card, { backgroundColor: air.paper, borderColor: air.line }]}>
          <Touch disabled={leaving} accessibilityRole="button" testID="approval-notification" accessibilityLiveRegion="polite"
            accessibilityHint={deferred ? t('Opens the request after closing this sheet') : t('Opens the request for review')} onPress={() => review(false)}
            onLongPress={() => { feedback(); review(true); }} onAccessibilityEscape={dismiss} style={s.open}>
            <View style={[s.icon, { backgroundColor: air.wash }]}>
              <SymbolView name={{ ios: 'paperplane.fill', android: 'send' }} size={21} tintColor={air.blue} />
            </View>
            <View style={s.copy}>
              <Text style={[s.title, { color: air.ink }]}>{title}</Text>
              <Text numberOfLines={1} style={[s.subject, { color: air.body }]}>{deferred ? t('Review after closing this sheet') : subject || t('Tap to review')}</Text>
            </View>
          </Touch>
          <Touch disabled={leaving} accessibilityRole="button" testID="dismiss-notification" accessibilityLabel={t('Dismiss notification')}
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
