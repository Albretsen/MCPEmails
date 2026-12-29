import { useEffect } from 'react';
import { type AccessibilityProps, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, FadeIn, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { t } from '../i18n/index';
import { CARD, cardLayout, cardScale } from '../ui/bars';
import { glide } from '../ui/JoinedCard';
import { useReducedMotion } from '../ui/Motion';
import { SymbolView } from '../ui/Symbol';
import { Touch } from '../ui/Touch';
import type { Card } from '../ui/undo';

const navy = '#102855';
const sky = '#b8d4ff';
const Ring = Animated.createAnimatedComponent(Circle);
const circumference = 2 * Math.PI * 16;
type Window = NonNullable<Card['draftSend']>;

/** The ring measures time left to undo, never the progress of a network request. */
function UndoRing({ startedAt, duration }: Window) {
  const elapsed = useSharedValue(0);
  useEffect(() => {
    const left = Math.max(0, Math.min(duration, startedAt + duration - Date.now()));
    elapsed.value = duration ? 1 - left / duration : 1;
    elapsed.value = withTiming(1, { duration: left, easing: Easing.linear });
  }, [duration, startedAt, elapsed]);
  const stroke = useAnimatedProps(() => ({ strokeDashoffset: elapsed.value * circumference }));
  return <Svg width={36} height={36} style={StyleSheet.absoluteFill} pointerEvents="none">
    <Circle cx={18} cy={18} r={16} fill="none" stroke={sky} strokeOpacity={.24} strokeWidth={2} />
    <Ring cx={18} cy={18} r={16} fill="none" stroke={sky} strokeWidth={2} strokeLinecap="round"
      transform="rotate(-90 18 18)" strokeDasharray={[circumference, circumference]} animatedProps={stroke} />
  </Svg>;
}

/** The same feedback above the tabs and while looking at the read-only copy. */
export function SendConfirmation({ message, phase, timing, onUndo, onOpen, read }: {
  message: string; phase: Card['phase']; timing: Window; onUndo: () => void;
  onOpen?: () => void; read?: AccessibilityProps;
}) {
  const window = useWindowDimensions();
  const reduced = useReducedMotion();
  const done = phase === 'done';
  const open = phase === 'open';
  const most = cardScale(window);
  const { below } = cardLayout({ ...window, side: 16 }, message, open ? t('Undo') : undefined);
  const words = <>
    <Animated.View key={done ? 'sent' : 'plane'} entering={reduced ? undefined : FadeIn.duration(160)}
      accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[s.mark, done && s.check]}>
      {open && !reduced && <UndoRing {...timing} />}
      <SymbolView fixed name={done ? { ios: 'checkmark', android: 'check' } : { ios: 'paperplane', android: 'send' }}
        size={done ? 16 : 18} weight="semibold" tintColor={done ? navy : sky} />
    </Animated.View>
    <Text testID={onOpen ? 'decision-result' : 'receipt-status'} maxFontSizeMultiplier={most}
      style={s.label}>{message}</Text>
  </>;
  const info = [s.info, !done && s.fill];
  return <Animated.View testID="draft-confirmation" layout={reduced ? undefined : glide}
    style={[s.pill, done ? s.sent : s.sending, below && s.stacked]}>
    {onOpen ? <Touch testID="decision-open" accessibilityRole="button" accessibilityHint={t('Open')} {...read}
      onPress={onOpen} style={info}>{words}</Touch>
      : <View accessible accessibilityLabel={message} accessibilityLiveRegion="polite" style={info}>{words}</View>}
    {open && <Touch testID={onOpen ? 'undo' : 'receipt-undo'} accessibilityRole="button"
      onPress={onUndo} style={[s.undo, below && s.wide]}>
      <Text maxFontSizeMultiplier={most} style={[s.label, s.action]}>{t('Undo')}</Text>
    </Touch>}
  </Animated.View>;
}

const s = StyleSheet.create({
  pill: { alignSelf: 'center', maxWidth: CARD, flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: navy, borderRadius: 32, boxShadow: '0 5px 18px rgba(8, 31, 72, 0.24)' },
  sending: { width: '100%', padding: 8, paddingLeft: 14 },
  sent: { flexShrink: 1, paddingVertical: 5, paddingLeft: 12, paddingRight: 20, borderRadius: 28 },
  stacked: { flexDirection: 'column', alignItems: 'stretch', padding: 12, borderRadius: 24, borderCurve: 'continuous' },
  info: { minHeight: 44, flexShrink: 1, gap: 10, flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  fill: { flexGrow: 1 },
  mark: { height: 36, width: 36, alignItems: 'center', justifyContent: 'center' },
  check: { height: 28, width: 28, borderRadius: 14, backgroundColor: '#6fe6bc' },
  label: { color: '#fff', fontWeight: '600', fontSize: 16, letterSpacing: -.25, flexShrink: 1 },
  undo: { minHeight: 44, minWidth: 60, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 32,
    backgroundColor: '#f0f6ff', justifyContent: 'center', alignItems: 'center' },
  wide: { width: '100%' },
  action: { color: navy, textAlign: 'center' },
});
