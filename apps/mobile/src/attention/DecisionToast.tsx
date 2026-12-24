import { t } from '../i18n/index.ts';
import { useCallback, useEffect, useLayoutEffect, useRef, type Dispatch } from 'react';
import { AccessibilityInfo, Platform, Pressable, Text, View } from 'react-native';
import Animated, { Easing, FadeInDown, FadeOutDown, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { alerts } from '../ui/alert';
import type { Activity, AttentionAction } from './model';
import { SymbolView } from '../ui/Symbol';
import { useReducedMotion } from '../ui/Motion';
import { panel, useAttention } from './theme';

const enter = FadeInDown.duration(195).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System);
const exit = FadeOutDown.duration(145).easing(Easing.in(Easing.quad)).reduceMotion(ReduceMotion.System);
const duration = 3500;

type Props = { message: string; activity: Activity; dispatch: Dispatch<AttentionAction> };

export function DecisionToast({ message, activity, dispatch }: Props) {
  const dismiss = useCallback(() => dispatch({ type: 'clearReceipt', activity }), [activity, dispatch]);
  return <ResultToast title={activity.title || undefined} message={message} persistent={activity.keep} dismiss={dismiss} />;
}

export function ResultToast({ title, message, dismiss, persistent = false }: {
  /** The email this is about. */
  title?: string; message: string; dismiss: () => void; persistent?: boolean;
}) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const { bottom } = useSafeAreaInsets();
  // Opening something else takes the toast away. It must not come back on return.
  const leave = useRef(() => {});
  useLayoutEffect(() => { leave.current = persistent ? () => {} : dismiss; });
  useEffect(() => () => leave.current(), []);
  const spoken = [title, message].filter(Boolean).join('. ');
  useEffect(() => {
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
      schedule(duration);
    }
    return () => {
      visible = false;
      clearTimeout(timer);
    };
  }, [dismiss, spoken, persistent]);

  return (
    <Animated.View entering={reduced ? undefined : enter} exiting={reduced ? undefined : exit}
      style={{ position: 'absolute', alignSelf: 'center', maxWidth: '92%', bottom: bottom + 12 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={spoken} accessibilityHint={t('Dismisses this message')}
        accessibilityLiveRegion="polite" onAccessibilityEscape={dismiss} onPress={() => { alerts.settle(); dismiss(); }}
        style={({ pressed }) => [panel, { backgroundColor: air.ink, paddingHorizontal: 20, paddingVertical: 12,
          minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? .85 : 1 }]}>
        <View style={{ flexShrink: 1 }}>
          {!!title && <Text testID="decision-title" numberOfLines={1} style={{ color: air.paper, fontSize: 14, textAlign: 'center', opacity: .8 }}>{title}</Text>}
          <Text testID="decision-result" style={{ color: air.paper, fontSize: 16, textAlign: 'center', fontWeight: '600' }}>
            {message}
          </Text>
        </View>
        {/* The whole message closes it. Without a sign nobody knows, and this one never leaves by itself. */}
        {persistent && <SymbolView testID="decision-close" name={{ ios: 'xmark', android: 'close' }} size={18} tintColor={air.paper} />}
      </Pressable>
    </Animated.View>
  );
}
