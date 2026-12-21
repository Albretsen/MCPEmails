import { t } from '../i18n/index.ts';
import { useEffect, type Dispatch } from 'react';
import { AccessibilityInfo, Platform, Pressable, Text } from 'react-native';
import Animated, { Easing, FadeInDown, FadeOutDown, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Activity, AttentionAction } from './model';
import { useReducedMotion } from '../ui/Motion';
import { panel, useAttention } from './theme';

const enter = FadeInDown.duration(195).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System);
const exit = FadeOutDown.duration(145).easing(Easing.in(Easing.quad)).reduceMotion(ReduceMotion.System);
const duration = 3500;

type Props = { message: string; activity: Activity; dispatch: Dispatch<AttentionAction> };

export function DecisionToast({ message, activity, dispatch }: Props) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const { bottom } = useSafeAreaInsets();
  useEffect(() => {
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(message);
    let visible = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function schedule(ms: number) {
      if (visible) timer = setTimeout(() => dispatch({ type: 'clearReceipt', activity }), Math.max(duration, ms));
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
  }, [activity, dispatch, message]);

  const dismiss = () => dispatch({ type: 'clearReceipt', activity });
  return (
    <Animated.View entering={reduced ? undefined : enter} exiting={reduced ? undefined : exit}
      style={{ position: 'absolute', alignSelf: 'center', maxWidth: '92%', bottom: bottom + 12 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={message} accessibilityHint={t('Dismisses this message')}
        accessibilityLiveRegion="polite" onAccessibilityEscape={dismiss} onPress={dismiss}
        style={({ pressed }) => [panel, { backgroundColor: air.ink, paddingHorizontal: 20, paddingVertical: 12,
          minHeight: 48, justifyContent: 'center', opacity: pressed ? .85 : 1 }]}>
        <Text testID="decision-result" style={{ color: air.paper, fontSize: 16, textAlign: 'center', fontWeight: '600' }}>
          {message}
        </Text>
      </Pressable>
    </Animated.View>
  );
}
