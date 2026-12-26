import { type ComponentProps, type ReactNode, useEffect } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { type EntryAnimationsValues, type ExitAnimationsValues, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { Action, bottomRoom } from './Air';
import { isLow, margin } from './bars.ts';
import { bottomBar } from './bottomBar.ts';
import { gliding } from './JoinedCard';
import { useReducedMotion } from './Motion';
import { fits, OVERLAY } from './scale.ts';
import { SymbolView } from './Symbol';
import { Touch } from './Touch';
import { Words } from './Words';

// The tab bar of the iPhone slides away first, and the room it leaves is measured by then. Android's is gone at once.
const after = Platform.OS === 'ios' ? 80 : 0;
const rise = ({ targetHeight }: EntryAnimationsValues) => {
  'worklet';
  return { initialValues: { transform: [{ translateY: targetHeight }] }, animations: { transform: [{ translateY: withDelay(after, withTiming(0, gliding)) }] } };
};
const sink = ({ currentHeight }: ExitAnimationsValues) => {
  'worklet';
  return { initialValues: { transform: [{ translateY: 0 }] }, animations: { transform: [{ translateY: withTiming(currentHeight, gliding) }] } };
};

/** In front of a row that can be selected. */
export function Check({ checked }: { checked: boolean }) {
  const air = useAttention();
  return <SymbolView name={checked ? { ios: 'checkmark.circle.fill', android: 'check_circle' }
    : { ios: 'circle', android: 'radio_button_unchecked' }} size={25} tintColor={checked ? air.blue : air.muted} />;
}

/** Select, Select all, Cancel. */
export function TextLink({ label, id, onPress, disabled, style, bar }: {
  label: string; id: string; onPress: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>;
  /** It is in the bar below. */
  bar?: boolean;
}) {
  const air = useAttention();
  return <Touch testID={id} accessibilityRole="button" disabled={disabled} hitSlop={8} style={[s.press, style]} onPress={onPress}>
    <Words beside={48} {...bar && { maxFontSizeMultiplier: OVERLAY }} style={[s.link, { color: air.blue, opacity: disabled ? .45 : 1 }]}>{label}</Words>
  </Touch>;
}

/** Takes the place of the tab bar while something is being selected. It lies over the page, so no row moves. */
export function SelectionBar({ count, id, cancel, busy, above, more, children, buttons }: {
  count: number; cancel: () => void;
  /** Said right above the buttons. */
  children?: ReactNode;
  /** The main one last. */
  buttons: Pick<ComponentProps<typeof Action>, 'label' | 'testID' | 'kind' | 'disabled' | 'onPress'>[];
  /** The testID of Cancel. */
  id: string;
  /** Cancel waits. */
  busy?: boolean;
  above?: ReactNode;
  /** Between the count and Cancel, with `bar`. */
  more?: ReactNode;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const reduced = useReducedMotion();
  const side = margin(width, inset);
  // One below the other where their words would get much smaller than the rest. A phone on its side has no height for that.
  const stacked = !isLow(height) && !fits(buttons.map(button => button.label), 15, (width - 2 * side - 12) / 2 - 16, Math.min(fontScale, OVERLAY));
  useEffect(() => () => bottomBar.set(0), []);
  return <Animated.View entering={reduced ? undefined : rise} exiting={reduced ? undefined : sink} onLayout={event => bottomBar.set(event.nativeEvent.layout.height)}
    style={[s.edge, { backgroundColor: air.paper, borderColor: air.line, paddingBottom: bottomRoom(inset), paddingHorizontal: side }]}>
    {above}
    <View style={s.parts}>
      <View style={s.bar}>
        <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={OVERLAY} style={[s.link, { color: air.ink }]}>{t('{count} selected', { count })}</Text>
        {more}
        <TextLink bar id={id} label={t('Cancel')} disabled={busy} onPress={cancel} style={s.last} />
      </View>
      <View style={s.choice}>
        {children}
        <View style={stacked ? s.stack : s.pair}>
          {buttons.map(button => <View key={button.testID} style={!stacked && s.half}><Action fit {...button} /></View>)}
        </View>
      </View>
    </View>
  </Animated.View>;
}

const s = StyleSheet.create({
  edge: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 4 },
  // One row where there is the width for it: on a phone on its side, and on a tablet.
  parts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 16, rowGap: 4 },
  bar: { flexGrow: 1, flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, alignItems: 'center' },
  // At the end, also of a line of its own.
  last: { marginLeft: 'auto' },
  choice: { flexGrow: 1, flexShrink: 1, flexBasis: 280 },
  pair: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  stack: { flexDirection: 'column-reverse', gap: 8 },
  press: { minHeight: 44, justifyContent: 'center' },
  link: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
});
