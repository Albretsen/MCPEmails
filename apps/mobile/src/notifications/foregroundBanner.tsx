import { t } from '../i18n/index.ts';
import { useCallback, useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import { AccessibilityInfo, Keyboard, PanResponder, Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SymbolView } from '../ui/Symbol';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { bannerFrame, finishBanner, remainingBannerTime, takeLease, thrown, type Banner, type Lease } from './bannerTransition';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAttention } from '../attention/theme';
import { alerts } from '../ui/alert';
import { CARD, cardScale, isLow } from '../ui/bars.ts';
import { useSomethingOver } from '../ui/covered';
import { haptic } from '../ui/haptics';
import { Touch } from '../ui/Touch';
import { useReducedMotion } from '../ui/Motion';
import { iconScale } from '../ui/scale.ts';
import { cardText, topCard, topCardPlace, topCardSurface } from '../ui/topCard';

type Actions = {
  lease: RefObject<Lease | undefined>;
  dismiss: (key: string) => void; open: () => void;
};

/** What is being typed can have its Cancel and Save where the card would be. */
function useTyping() {
  const [typing, setTyping] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const [shows, hides] = Platform.OS === 'ios' ? ['keyboardWillShow', 'keyboardWillHide'] as const : ['keyboardDidShow', 'keyboardDidHide'] as const;
    const show = Keyboard.addListener(shows, () => setTyping(true));
    const hide = Keyboard.addListener(hides, () => setTyping(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return typing;
}

/** A new request that comes in while the app is open. It never lies over something a person is in the middle of:
 * it waits, also when it was there already. `waits`: for what this can't see itself.
 * Keep the outgoing card mounted through its last frame. A newer arrival can
 * replace the pending one without restarting the exit or leaving stacked cards. */
export function ForegroundBanner({ current, waits, ...actions }: Actions & { current?: Banner; waits: boolean }) {
  const reduced = useReducedMotion();
  const covered = useSomethingOver();
  const typing = useTyping();
  const [previous, setPrevious] = useState<Banner>();
  const { shown, leaving } = bannerFrame(previous, waits || covered || typing ? undefined : current, reduced);
  useLayoutEffect(() => { setPrevious(shown); }, [shown]);
  const finished = useCallback((key: string) => setPrevious(old => finishBanner(old, key)), []);
  return shown ? <Card key={shown.key} banner={shown} leaving={leaving} finished={finished}
    {...actions} /> : null;
}

function Card({ banner, leaving, finished, dismiss, open, lease }: Actions & {
  banner: Banner; leaving: boolean; finished: (key: string) => void;
}) {
  const { key, count, title, line, inbox } = banner;
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { width, height, fontScale } = useWindowDimensions();
  const lines = fontScale > 1.3 && !isLow(height) ? 3 : 1;
  const most = cardScale({ width, height });
  // What the icon and the cross leave for the words.
  const room = Math.min(width - 2 * Math.max(inset.left, inset.right, 12), CARD) - 90 - 21 * iconScale(fontScale);
  const progress = useSharedValue(reduced ? 1 : 0);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const above = inset.top + 90;
  const motion = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateX: x.value }, { translateY: y.value - above * (1 - progress.value) }],
  }));
  useLayoutEffect(() => {
    if (reduced) progress.value = 1;
    else if (leaving) {
      progress.value = withTiming(0, { duration: 190, easing: Easing.in(Easing.quad) }, done => {
        if (done) scheduleOnRN(finished, key);
      });
    } else {
      progress.value = withTiming(1, { duration: 280, easing: Easing.out(Easing.cubic) });
    }
    return () => cancelAnimation(progress);
  }, [finished, key, leaving, progress, reduced]);

  const spoken = [title, line, inbox].filter(Boolean).join('. ');
  useEffect(() => {
    if (leaving) return;
    const taken = takeLease(lease.current, { key, count });
    lease.current = taken.lease;
    if (taken.first) haptic.press();
    if (taken.more && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(spoken);
  }, [lease, key, count, leaving, spoken]);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (leaving || held) return;
    const since = Date.now();
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (ms: number) => {
      if (!live) return;
      clearTimeout(timer);
      timer = setTimeout(() => dismiss(key), remainingBannerTime(lease.current?.used ?? 0, ms));
    };
    schedule(15000);
    if (Platform.OS === 'android') {
      void AccessibilityInfo.getRecommendedTimeoutMillis(6500).then(schedule, () => schedule(6500));
    } else {
      void AccessibilityInfo.isScreenReaderEnabled().then(on => schedule(on ? 15000 : 6500), () => schedule(6500));
    }
    return () => {
      live = false;
      clearTimeout(timer);
      if (lease.current?.key === key) lease.current.used += Date.now() - since;
    };
  }, [dismiss, key, count, leaving, held, lease]);

  const close = () => dismiss(key);
  const [swipe] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > 8 || Math.abs(dy) > 8,
    onPanResponderMove: (_, { dx, dy }) => {
      const aside = Math.abs(dx) > Math.abs(dy);
      x.value = aside ? dx : 0;
      // Down goes nowhere: it gives a little and comes back.
      y.value = aside ? 0 : dy < 0 ? dy : dy * .15;
    },
    onPanResponderRelease: (_, state) => {
      const way = thrown(state);
      if (way === 'up') y.value = withTiming(-260, { duration: 170 }, () => { scheduleOnRN(close); });
      else if (way) x.value = withTiming(way === 'left' ? -600 : 600, { duration: 170 }, () => { scheduleOnRN(close); });
      else {
        x.value = withTiming(0, { duration: 160 });
        y.value = withTiming(0, { duration: 160 });
      }
    },
    onPanResponderTerminate: () => { x.value = withTiming(0); y.value = withTiming(0); },
  }).panHandlers);
  return (
    <Animated.View pointerEvents={leaving ? 'none' : 'box-none'} accessibilityElementsHidden={leaving}
      importantForAccessibility={leaving ? 'no-hide-descendants' : 'auto'}
      style={[topCardPlace(inset), motion]}>
      <View {...swipe} onTouchStart={() => setHeld(true)} onTouchEnd={() => setHeld(false)} onTouchCancel={() => setHeld(false)}
        style={topCardSurface(air)}>
        <Touch disabled={leaving} accessibilityRole="button" testID="approval-notification" accessibilityLiveRegion="polite"
          accessibilityLabel={spoken} accessibilityHint={count > 1 ? t('Shows the requests in Attention') : t('Opens the request for review')}
          accessibilityActions={[{ name: 'dismiss', label: t('Dismiss notification') }]} onAccessibilityAction={close} onAccessibilityEscape={close}
          onPress={() => { alerts.settle(); open(); }} style={[topCard.content, s.open]}>
          <View style={[topCard.dot, { backgroundColor: air.wash }]}>
            <SymbolView name={{ ios: 'paperplane.fill', android: 'send' }} size={21} tintColor={air.blue} />
          </View>
          <View style={topCard.copy}>
            <Text numberOfLines={lines + 1} {...cardText(title, 16, room, most, fontScale)} style={[topCard.title, { color: air.ink }]} />
            <Text numberOfLines={lines} {...cardText(line, 14, room, most, fontScale)} style={[topCard.line, { color: air.body }]} />
            {!!inbox && <Text testID="notification-inbox" numberOfLines={lines} {...cardText(inbox, 13, room, most, fontScale)} style={[s.inbox, { color: air.muted }]} />}
          </View>
        </Touch>
        <Touch disabled={leaving} accessibilityRole="button" testID="dismiss-notification" accessibilityLabel={t('Dismiss notification')}
          onPress={() => { alerts.settle(); close(); }} style={s.close}>
          <SymbolView name={{ ios: 'xmark.circle.fill', android: 'close' }} size={22} tintColor={air.muted} />
        </Touch>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  open: { flex: 1, paddingRight: 0 },
  inbox: { fontSize: 13, lineHeight: 17 },
  close: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
