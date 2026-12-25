import { t } from '../i18n/index.ts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Dispatch } from 'react';
import { AccessibilityInfo, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, FadeInUp, FadeOutUp, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { alerts } from '../ui/alert';
import type { Activity, AttentionAction } from './model';
import { SymbolView } from '../ui/Symbol';
import { useReducedMotion } from '../ui/Motion';
import { titleAndReason, topPlace } from '../ui/topPlace.ts';
import { useAttention } from './theme';

const enter = FadeInUp.duration(210).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System);
const exit = FadeOutUp.duration(170).easing(Easing.in(Easing.quad)).reduceMotion(ReduceMotion.System);
const duration = 3500;

type Props = { message: string; activity: Activity; dispatch: Dispatch<AttentionAction>; open?: () => void };

export function DecisionToast({ message, activity, dispatch, open }: Props) {
  const dismiss = useCallback(() => dispatch({ type: 'clearReceipt', activity }), [activity, dispatch]);
  return <ResultToast title={activity.title || undefined} message={message} persistent={activity.keep} dismiss={dismiss} open={open} />;
}

/** How something ended, on a card that drops in from the top like a notification. A success leaves by itself.
 * A failure (`persistent`) stays until it is swiped away or opened. Mounted only on the screen in front. */
export function ResultToast({ title, message, dismiss, persistent = false, open, id = 'decision-result' }: {
  /** The email this is about. */
  title?: string; message: string; dismiss: () => void; persistent?: boolean;
  /** Shows that email. */
  open?: () => void;
  id?: string;
}) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const inset = useSafeAreaInsets();
  const [place] = useState(() => Symbol());
  useLayoutEffect(() => topPlace.join(place), [place]);
  const shown = useSyncExternalStore(topPlace.subscribe, () => topPlace.has(place));
  // Opening something else takes a success away. It must not come back on return.
  const leave = useRef(() => {});
  useLayoutEffect(() => { leave.current = persistent ? () => {} : dismiss; });
  useEffect(() => () => leave.current(), []);
  const [heading, reason] = titleAndReason(message);
  const spoken = [heading, title, reason].filter(Boolean).join('. ');
  useEffect(() => {
    if (!shown) return;
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(spoken);
    if (persistent) return;
    let visible = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function schedule(ms: number) {
      if (visible) timer = setTimeout(dismiss, Math.max(duration, ms));
    }
    if (Platform.OS === 'android') {
      void AccessibilityInfo.getRecommendedTimeoutMillis(duration).then(schedule, () => schedule(duration));
    } else {
      void AccessibilityInfo.isScreenReaderEnabled().then(on => schedule(on ? 6500 : duration), () => schedule(duration));
    }
    return () => {
      visible = false;
      clearTimeout(timer);
    };
  }, [dismiss, spoken, persistent, shown]);

  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const latest = useRef(dismiss);
  useLayoutEffect(() => { latest.current = dismiss; });
  const swiped = () => latest.current();
  const [swipe] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > 8 || Math.abs(dy) > 8,
    onPanResponderMove: (_, { dx, dy }) => {
      const aside = Math.abs(dx) > Math.abs(dy);
      x.value = aside ? dx : 0;
      // Down goes nowhere: it gives a little and comes back.
      y.value = aside ? 0 : dy < 0 ? dy : dy * .15;
    },
    onPanResponderRelease: (_, { dx, dy, vx, vy }) => {
      const aside = Math.abs(dx) > Math.abs(dy);
      const away = aside ? Math.abs(dx) > 90 || Math.abs(vx) > .8 : dy < -24 || vy < -.5;
      if (!away) {
        x.value = withTiming(0, { duration: 160 });
        y.value = withTiming(0, { duration: 160 });
      } else if (aside) x.value = withTiming(Math.sign(dx) * 600, { duration: 170 }, () => { scheduleOnRN(swiped); });
      else y.value = withTiming(-260, { duration: 170 }, () => { scheduleOnRN(swiped); });
    },
    onPanResponderTerminate: () => { x.value = withTiming(0); y.value = withTiming(0); },
  }).panHandlers);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }] }));

  if (!shown) return null;
  const name = persistent ? { ios: 'exclamationmark.circle', android: 'error' } as const : { ios: 'checkmark.circle', android: 'check_circle' } as const;
  const actions = [{ name: 'dismiss', label: t('Dismiss notification') }];
  const card = [s.card, { backgroundColor: air.paper, borderColor: air.line }];
  const content = <>
    <View style={[s.dot, { backgroundColor: persistent ? air.errorWash : air.wash }]}>
      <SymbolView name={name} size={22} tintColor={persistent ? air.error : air.green} />
    </View>
    <View style={s.copy}>
      <Text testID={id} style={[s.title, { color: air.ink }]}>{heading}</Text>
      {!!title && <Text testID="decision-title" numberOfLines={1} style={[s.line, { color: air.body }]}>{title}</Text>}
      {!!reason && <Text testID="decision-reason" style={[s.line, { color: air.body }]}>{reason}</Text>}
    </View>
  </>;
  return (
    <Animated.View entering={reduced ? undefined : enter} exiting={reduced ? undefined : exit} pointerEvents="box-none"
      style={[s.outer, { top: inset.top + 8, paddingHorizontal: Math.max(inset.left, inset.right, 12) }]}>
      <Animated.View {...swipe} style={moved}>
        {open ? <Pressable testID="decision-open" accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={t('Opens the email')}
          accessibilityLiveRegion="polite" accessibilityActions={actions} onAccessibilityAction={dismiss} onAccessibilityEscape={dismiss}
          onPress={() => { alerts.settle(); dismiss(); open(); }} style={({ pressed }) => [card, pressed && s.pressed]}>
          {content}
          <Text style={[s.open, { color: air.blue }]}>{t('Open')}</Text>
        </Pressable> : <Pressable accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={t('Dismisses this message')}
          accessibilityLiveRegion="polite" accessibilityActions={actions} onAccessibilityAction={dismiss} onAccessibilityEscape={dismiss}
          onPress={() => { alerts.settle(); dismiss(); }} style={({ pressed }) => [card, pressed && s.pressed]}>
          {content}
          {/* The whole card closes it. Without a sign nobody knows, and this one never leaves by itself. */}
          {persistent && <SymbolView testID="decision-close" name={{ ios: 'xmark', android: 'close' }} size={16} tintColor={air.muted} />}
        </Pressable>}
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  outer: { position: 'absolute', alignSelf: 'center', width: '100%', maxWidth: 540, zIndex: 10, elevation: 10 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, minHeight: 62, borderRadius: 24,
    borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, boxShadow: '0 8px 30px rgba(11, 36, 69, 0.22)' },
  pressed: { opacity: .85 },
  dot: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 1 },
  title: { fontSize: 16, lineHeight: 21, fontWeight: '600', letterSpacing: -.2 },
  line: { fontSize: 14, lineHeight: 19 },
  open: { fontSize: 16, fontWeight: '600', paddingVertical: 8, paddingLeft: 4 },
});
