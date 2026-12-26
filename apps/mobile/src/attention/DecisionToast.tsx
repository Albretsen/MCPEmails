import { t } from '../i18n/index.ts';
import { type ComponentRef, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, type AccessibilityActionEvent, Keyboard, type KeyboardMetrics, PanResponder, Platform, StyleSheet, Text,
  useWindowDimensions, View } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { unsure } from '../drafts/words.ts';
import { thrown } from '../notifications/bannerTransition';
import { alerts } from '../ui/alert';
import { CARD, cardLayout, cardScale, isLow } from '../ui/bars.ts';
import { bottomBar } from '../ui/bottomBar.ts';
import { haptic } from '../ui/haptics';
import { glide, gliding } from '../ui/JoinedCard';
import { useReducedMotion } from '../ui/Motion';
import { LARGE } from '../ui/scale.ts';
import { SymbolView } from '../ui/Symbol';
import { cardText, topCard, topCardSurface } from '../ui/topCard';
import { space, Touch } from '../ui/Touch';
import { type Card, titleAndReason, undo } from '../ui/undo.ts';
import { useAttention } from './theme';

const arriving = { duration: 260, easing: Easing.out(Easing.cubic) };
const leaving = { duration: 180, easing: Easing.in(Easing.quad) };
// It comes up from behind the bar, and goes back there.
const enter = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 40 }, { scale: .96 }] },
    animations: { opacity: withTiming(1, { duration: 160 }), transform: [{ translateY: withTiming(0, arriving) }, { scale: withTiming(1, arriving) }] },
  };
};
const exit = () => {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
    animations: { opacity: withTiming(0, leaving), transform: [{ translateY: withTiming(40, leaving) }, { scale: withTiming(.96, leaving) }] },
  };
};
/** What changes while the card stays where it is. */
const change = FadeIn.duration(200);

const faces = {
  done: { icon: { ios: 'checkmark.circle', android: 'check_circle' }, color: 'green', wash: 'wash' },
  going: { icon: { ios: 'paperplane', android: 'send' }, color: 'blue', wash: 'wash' },
  failed: { icon: { ios: 'exclamationmark.circle', android: 'error' }, color: 'error', wash: 'errorWash' },
  // As in Activity and on a draft's row. Red is for an email that certainly didn't go out.
  unsure: { icon: { ios: 'questionmark.circle', android: 'help' }, color: 'amber', wash: 'amberWash' },
} as const;

// Another tab shows the same card when it opens. It doesn't come in there again, and isn't read out again.
let seen = 0;
let heard = '';

/** What was just done, right above the bar at the bottom: with Undo while it can be taken back, and then how it went.
 * One card for the whole app (ui/undo.ts). It belongs on every page in front that has no buttons of its own down there. */
export function UndoCard() {
  const card = useSyncExternalStore(undo.subscribe, undo.get);
  const bar = useSyncExternalStore(bottomBar.subscribe, bottomBar.get);
  const inset = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const page = useRef<ComponentRef<typeof View>>(null);
  const [keyboard, cover] = useState(0);
  useEffect(() => {
    const measure = (keys?: KeyboardMetrics | null) => {
      if (!keys?.height) return cover(0);
      page.current?.measureInWindow((_x, y, _width, height) => cover(Math.max(0, y + height - keys.screenY)));
    };
    const ios = Platform.OS === 'ios';
    // A search can be open while something is done to a row it found.
    measure(Keyboard.metrics());
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', event => measure(event.endCoordinates));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => measure());
    return () => { show.remove(); hide.remove(); };
  }, []);
  const rest = Math.max(inset.bottom, bar, keyboard) + space[8];
  const side = Math.max(inset.left, inset.right, space[16]);
  const height = useSharedValue(rest);
  const visible = !!card;
  useLayoutEffect(() => { height.value = visible && !reduced ? withTiming(rest, gliding) : rest; }, [height, rest, visible, reduced]);
  const above = useAnimatedStyle(() => ({ transform: [{ translateY: -height.value }] }));
  return <View ref={page} collapsable={false} pointerEvents="box-none" style={s.page}>
    <Animated.View pointerEvents="box-none" style={[s.page, s.place, { paddingHorizontal: side }, above]}>
      {card && <Panel key={card.id} card={card} side={side} />}
    </Animated.View>
  </View>;
}

function Panel({ card: { id, title, message, phase, open }, side }: { card: Card; side: number }) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const [comes] = useState(() => seen !== id);
  const [heading, reason] = titleAndReason(message);
  const spoken = [heading, title, reason].filter(Boolean).join('. ');
  const undoable = phase === 'open';
  useEffect(() => {
    seen = id;
    if (heard === id + spoken) return;
    heard = id + spoken;
    // In line: the page that just closed is read out as well.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibilityWithOptions(undoable ? spoken + '. ' + t('Undo') : spoken, { queue: true });
  }, [id, spoken, undoable]);

  const close = (opened = false) => { undo.dismiss(id, opened); };
  const back = () => { alerts.settle(); if (undo.undo(id)) haptic.select(); };
  // A finger on it stops the time. A tap on Undo is answered before the time runs again.
  const release = () => requestAnimationFrame(() => undo.hold(id, false));
  useEffect(() => () => undo.hold(id, false), [id]);

  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const [swipe] = useState(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > 8 || Math.abs(dy) > 8,
    onPanResponderMove: (_, { dx, dy }) => {
      const aside = Math.abs(dx) > Math.abs(dy);
      x.value = aside ? dx : 0;
      // Up goes nowhere: it gives a little and comes back.
      y.value = aside ? 0 : dy > 0 ? dy : dy * .15;
    },
    onPanResponderRelease: (_, { dx, dy, vx, vy }) => {
      // The one at the top is thrown up, this one down.
      const way = thrown({ dx, dy: -dy, vx, vy: -vy });
      if (way === 'up') y.value = withTiming(260, { duration: 170 }, () => { scheduleOnRN(close); });
      else if (way) x.value = withTiming(way === 'left' ? -600 : 600, { duration: 170 }, () => { scheduleOnRN(close); });
      else {
        x.value = withTiming(0, { duration: 160 });
        y.value = withTiming(0, { duration: 160 });
      }
    },
    onPanResponderTerminate: () => { x.value = withTiming(0); y.value = withTiming(0); },
  }).panHandlers);
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }] }));

  // What ends in "…" is still under way, in every language.
  const face = phase === 'failed' ? message === unsure() ? 'unsure' : 'failed' : heading.endsWith('…') ? 'going' : 'done';
  const { icon, color, wash } = faces[face];
  const here = useRef(false);
  useEffect(() => { here.current = true; }, []);
  const swap = reduced || !here.current ? undefined : change;
  const layout = reduced ? undefined : glide;
  const window = useWindowDimensions();
  const most = cardScale(window);
  const { room, beside, below } = cardLayout({ ...window, side }, heading, undoable ? t('Undo') : open && t('Open'));
  const wide = below ? room : phase === 'failed' && !open ? room - s.close.width : beside;
  const lines = window.fontScale > LARGE && !isLow(window.height) ? 2 : 1;
  const words = <>
    <Animated.View key={face} entering={swap} style={[topCard.dot, { backgroundColor: air[wash] }]}>
      <SymbolView name={icon} size={22} tintColor={air[color]} />
    </Animated.View>
    <View style={topCard.copy}>
      <Animated.Text key={heading} entering={swap} testID="decision-result" {...cardText(heading, 16, wide, most, window.fontScale)} style={[topCard.title, { color: air.ink }]} />
      {/* As large with a button beside it as without: it stays when the button goes. */}
      {!!title && <Text testID="decision-title" numberOfLines={lines} {...cardText(title, 14, room, most, window.fontScale)} style={[topCard.line, { color: air.body }]} />}
      {!!reason && <Text testID="decision-reason" {...cardText(reason, 14, wide, most, window.fontScale)} style={[topCard.line, { color: air.body }]} />}
    </View>
  </>;
  const read = {
    // On Android the live region reads its label out, so that says too what can be done.
    accessibilityLabel: undoable && Platform.OS === 'android' ? spoken + '. ' + t('Undo') : spoken,
    accessibilityLiveRegion: 'polite',
    accessibilityActions: [...undoable ? [{ name: 'undo', label: t('Undo') }] : [], { name: 'dismiss', label: t('Dismiss notification') }],
    onAccessibilityAction: ({ nativeEvent }: AccessibilityActionEvent) => nativeEvent.actionName === 'undo' ? back() : close(),
    onAccessibilityEscape: () => close(),
  } as const;
  const button = [s.button, { backgroundColor: air.wash }, below && s.below];
  const label = [s.label, { color: air.blue }];
  return <Animated.View entering={reduced || !comes ? undefined : enter} exiting={reduced ? undefined : exit} layout={layout} style={s.card}>
    <Animated.View {...swipe} onTouchStart={() => undo.hold(id, true)} onTouchEnd={release} onTouchCancel={release} style={moved}>
      <Animated.View layout={layout} style={[topCardSurface(air), below && s.stacked]}>
        {open ? <Touch testID="decision-open" accessibilityRole="button" accessibilityHint={t('Open')} {...read}
          onPress={() => { alerts.settle(); haptic.select(); close(true); open(); }} style={[s.fill, s.whole, below && s.stacked]}>
          <View style={[topCard.content, s.fill, s.words]}>{words}</View>
          <View style={button}><Text maxFontSizeMultiplier={most} style={label}>{t('Open')}</Text></View>
        </Touch> : <>
          <View accessible {...read} style={[topCard.content, s.fill, s.words]}>{words}</View>
          {undoable ? <Touch testID="undo" accessibilityRole="button" hitSlop={space[8]} onPress={back} style={button}>
            <Text maxFontSizeMultiplier={most} style={label}>{t('Undo')}</Text>
          </Touch> : phase === 'failed' && <Touch testID="decision-close" accessibilityRole="button" accessibilityLabel={t('Close')}
            onPress={() => { alerts.settle(); haptic.select(); close(); }} style={s.close}>
            <SymbolView name={{ ios: 'xmark', android: 'close' }} size={16} tintColor={air.muted} />
          </Touch>}
        </>}
      </Animated.View>
    </Animated.View>
  </Animated.View>;
}

const s = StyleSheet.create({
  page: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  place: { justifyContent: 'flex-end', alignItems: 'center' },
  card: { width: '100%', maxWidth: CARD },
  fill: { flexGrow: 1, flexShrink: 1 },
  whole: { flexDirection: 'row', alignItems: 'center' },
  // As high with one line as with two, so nothing moves from "Approved" to "Sent".
  words: { minHeight: 66 },
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  button: { minHeight: 44, minWidth: 44, borderRadius: 100, paddingHorizontal: space[16], alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  below: { marginLeft: 14, marginRight: 14, marginBottom: 14, paddingVertical: space[8] },
  label: { fontSize: 16, fontWeight: '600' },
  close: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
});
