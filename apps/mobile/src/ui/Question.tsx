import { type ComponentRef, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Keyboard, PanResponder, Pressable, ScrollView, StyleSheet, type Text, useWindowDimensions, View,
} from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { useAttention } from '../attention/theme';
import { Action } from './Air';
import { exitTime, useLeaving } from './Exit';
import { useReducedMotion } from './Motion';
import { SymbolView, type SymbolViewProps } from './Symbol';
import { Sentence, Words } from './Words';

/** `quiet`: another way out, or Cancel. */
export type Choice = { label: string; id: string; press: () => void; kind?: 'main' | 'destructive' | 'quiet'; busy?: boolean; disabled?: boolean };
/** Which email a question is about, and who gets it or what happens to it. */
export type AboutEmail = { subject: string; detail?: string; icon?: 'send' | 'bin' | 'mail' };
const icons: Record<NonNullable<AboutEmail['icon']>, SymbolViewProps['name']> = {
  send: { ios: 'paperplane', android: 'send' }, bin: { ios: 'trash', android: 'delete' }, mail: { ios: 'envelope', android: 'mail' },
};

const away = 600;

/** Every question the app asks: a sheet from the bottom. It is only a view, so its owner decides where it lies
 * (ui/AlertHost.tsx) and takes just one answer. `cancel` is also a swipe down and a tap outside. In ui/Exit.tsx it goes
 * the way it came. */
export function Question({ id, title, text, email, choices, cancel, children, above, locked = false, scroll }: {
  id?: string; title: string; text?: string; email?: AboutEmail; choices: Choice[]; cancel: () => void; children?: ReactNode;
  /** Right above the buttons, however long the rest is. */
  above?: ReactNode;
  /** The answer is on its way: nothing closes the sheet. */
  locked?: boolean;
  scroll?: RefObject<ComponentRef<typeof ScrollView> | null>;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { height, fontScale } = useWindowDimensions();
  const heading = useRef<ComponentRef<typeof Text>>(null);
  const [thrown, throwDown] = useState(false);
  const leaving = useLeaving();
  const shown = useSharedValue(reduced ? 1 : 0);
  const pulled = useSharedValue(0);
  const latest = useRef({ cancel, locked, leaving });
  useLayoutEffect(() => { latest.current = { cancel, locked, leaving }; });
  const close = () => {
    if (!latest.current.locked) return latest.current.cancel();
    // It was locked on its way out.
    throwDown(false);
    back();
  };
  const back = () => { pulled.value = withTiming(0, { duration: 160, easing: Easing.out(Easing.cubic) }); };
  // Screen readers begin with the question. They pass over what is still transparent, and would land on the last button.
  const begin = () => { if (heading.current) AccessibilityInfo.sendAccessibilityEvent(heading.current, 'focus'); };
  useLayoutEffect(() => {
    if (leaving) shown.value = withTiming(0, { duration: exitTime, easing: Easing.bezier(.8, 0, .8, .2) });
    else if (!reduced) shown.value = withTiming(1, { duration: 240, easing: Easing.bezier(.2, .8, .2, 1) }, done => { if (done) scheduleOnRN(begin); });
    else shown.value = 1;
  }, [leaving, reduced, shown]);
  useLayoutEffect(() => () => { cancelAnimation(shown); cancelAnimation(pulled); }, [shown, pulled]);
  useEffect(() => { if (reduced && !leaving) begin(); }, [reduced, leaving]);
  useEffect(() => { Keyboard.dismiss(); }, []);
  const shade = useAnimatedStyle(() => ({ opacity: shown.value * (1 - Math.min(1, pulled.value / away)) }));
  const sheet = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: 40 * (1 - shown.value) + pulled.value }] }));

  // Text that fills the screen scrolls, and then only the top of the sheet pulls it down.
  const [room, setRoom] = useState(0);
  const [size, setSize] = useState(0);
  const scrolls = size > room + 1;
  const still = useRef(true);
  still.current = !scrolls;
  const [pull] = useState(() => {
    const responder = (top: boolean) => PanResponder.create({
      // Taken at the first touch: inside a Modal, React Native's own view around it would take it, and then nobody in it is asked again.
      onStartShouldSetPanResponder: () => !latest.current.locked && top !== still.current,
      onMoveShouldSetPanResponder: (_, { dx, dy }) => !latest.current.locked && (top || still.current) && dy > 6 && dy > Math.abs(dx) * 1.5,
      onPanResponderMove: (_, { dy }) => { pulled.value = Math.max(0, dy); },
      onPanResponderRelease: (_, { dy, vy }) => {
        if (latest.current.locked || dy < 90 && (dy < 6 || vy < .7)) back();
        else {
          throwDown(true);
          // In ui/Exit.tsx it moves on after the answer. Anywhere else the answer takes it away, so that waits.
          const stays = latest.current.leaving !== undefined;
          pulled.value = withTiming(away, { duration: 180, easing: Easing.in(Easing.quad) }, stays ? undefined : () => { scheduleOnRN(close); });
          if (stays) close();
        }
      },
      onPanResponderTerminate: back,
    }).panHandlers;
    return { top: responder(true), all: responder(false) };
  });

  const main = choices.find(choice => choice.kind === 'main' || choice.kind === 'destructive');
  const red = main?.kind === 'destructive';
  const buttons = <View style={s.buttons}>
    {above}
    {choices.map(({ label, id: choiceId, press, kind, busy, disabled }) => <Action key={choiceId} testID={choiceId} label={label} onPress={press} busy={busy} disabled={disabled}
      kind={kind === 'quiet' ? 'quiet' : kind === 'destructive' ? 'danger' : 'solid'} tight={fontScale > 1.6} />)}
  </View>;
  // Large text can make the buttons alone as high as the screen. Then everything scrolls together.
  const fixed = height > 540 && fontScale < 1.6;
  const bottom = Math.max(24, inset.bottom + 8);
  return <View testID={id} accessibilityViewIsModal={!leaving} onAccessibilityEscape={close} pointerEvents={leaving || thrown ? 'none' : 'auto'}
    accessibilityElementsHidden={!!leaving} importantForAccessibility={leaving ? 'no-hide-descendants' : 'auto'}
    style={[StyleSheet.absoluteFill, s.place, { paddingTop: inset.top + 12 }]}>
    <Animated.View style={[StyleSheet.absoluteFill, s.shade, shade]} />
    <Pressable testID="question-outside" accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={close} />
    <Animated.View {...pull.all} style={[s.sheet, sheet, { backgroundColor: air.paper }]}>
      <View {...pull.top} style={s.top}><View style={[s.grabber, { backgroundColor: air.dark ? '#52698a' : '#c3d0e2' }]} /></View>
      <ScrollView ref={scroll} bounces={false} scrollEnabled={scrolls} style={s.scroll} onLayout={event => setRoom(event.nativeEvent.layout.height)}
        onContentSizeChange={(_, content) => setSize(content)}
        contentContainerStyle={[s.content, { paddingLeft: Math.max(18, inset.left), paddingRight: Math.max(18, inset.right) }, !fixed && { paddingBottom: bottom }]}>
        <Words ref={heading} beside={36} page={560} accessibilityRole="header" style={[s.title, { color: air.ink }]}>{title}</Words>
        {!!text && <Sentence style={[s.text, { color: air.body }]}>{text}</Sentence>}
        {email && <View accessible style={[s.email, { backgroundColor: air.page }]}>
          <View style={[s.dot, { backgroundColor: red ? air.errorWash : air.wash }]}>
            <SymbolView name={icons[email.icon ?? (red ? 'bin' : 'send')]} size={22} tintColor={red ? air.error : air.blue} />
          </View>
          <View style={s.copy}>
            <Words beside={124} page={560} style={[s.subject, { color: air.ink }]}>{email.subject}</Words>
            {!!email.detail && <Words beside={124} page={560} style={[s.detail, { color: air.body }]}>{email.detail}</Words>}
          </View>
        </View>}
        {children}
        {!fixed && buttons}
      </ScrollView>
      {fixed && <View style={{ paddingTop: 14, paddingBottom: bottom, paddingLeft: Math.max(18, inset.left), paddingRight: Math.max(18, inset.right) }}>{buttons}</View>}
    </Animated.View>
  </View>;
}

const s = StyleSheet.create({
  place: { justifyContent: 'flex-end', alignItems: 'center' },
  shade: { backgroundColor: 'rgba(0, 12, 32, 0.45)' },
  sheet: { width: '100%', maxWidth: 560, maxHeight: '100%', borderCurve: 'continuous', borderTopLeftRadius: 30, borderTopRightRadius: 30, overflow: 'hidden' },
  top: { height: 28, alignItems: 'center', paddingTop: 10 },
  grabber: { width: 38, height: 5, borderRadius: 3 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 14 },
  title: { fontSize: 20, lineHeight: 25, fontWeight: '700', letterSpacing: -.4 },
  text: { fontSize: 16, lineHeight: 22 },
  email: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderCurve: 'continuous', padding: 12 },
  dot: { padding: 8, borderRadius: 100 },
  copy: { flex: 1, gap: 2 },
  subject: { fontSize: 16, lineHeight: 21, fontWeight: '600' },
  detail: { fontSize: 14, lineHeight: 20 },
  buttons: { gap: 10 },
});
