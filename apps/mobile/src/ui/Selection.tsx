import { type ReactNode, useEffect } from 'react';
import { Platform, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { type EntryAnimationsValues, type ExitAnimationsValues, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import { bottomRoom } from './Air';
import { bottomBar } from './bottomBar.ts';
import { gliding } from './JoinedCard';
import { useReducedMotion } from './Motion';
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
export function TextLink({ label, id, onPress, disabled, style }: {
  label: string; id: string; onPress: () => void; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const air = useAttention();
  return <Touch testID={id} accessibilityRole="button" disabled={disabled} hitSlop={8} style={[s.press, style]} onPress={onPress}>
    <Words beside={48} style={[s.link, { color: air.blue, opacity: disabled ? .45 : 1 }]}>{label}</Words>
  </Touch>;
}

/** Takes the place of the tab bar while something is being selected. It lies over the page, so no row moves. `children` are the buttons. */
export function SelectionBar({ count, id, cancel, busy, above, more, children }: {
  count: number; cancel: () => void; children: ReactNode;
  /** The testID of Cancel. */
  id: string;
  /** Cancel waits. */
  busy?: boolean;
  above?: ReactNode;
  /** Between the count and Cancel. */
  more?: ReactNode;
}) {
  const air = useAttention();
  const inset = useSafeAreaInsets();
  const reduced = useReducedMotion();
  useEffect(() => () => bottomBar.set(0), []);
  return <Animated.View entering={reduced ? undefined : rise} exiting={reduced ? undefined : sink} onLayout={event => bottomBar.set(event.nativeEvent.layout.height)}
    style={[s.edge, { backgroundColor: air.paper, borderColor: air.line, paddingBottom: bottomRoom(inset), paddingHorizontal: Math.max(inset.left, inset.right, 20) }]}>
    <View style={s.width}>
      {above}
      <View style={s.bar}>
        <Text accessibilityLiveRegion="polite" style={[s.link, { color: air.ink }]}>{t('{count} selected', { count })}</Text>
        {more}
        <TextLink id={id} label={t('Cancel')} disabled={busy} onPress={cancel} />
      </View>
      {children}
    </View>
  </Animated.View>;
}

const s = StyleSheet.create({
  edge: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 4 },
  width: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 4 },
  bar: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, justifyContent: 'space-between', alignItems: 'center' },
  press: { minHeight: 44, justifyContent: 'center' },
  link: { fontSize: 16, fontWeight: '600', flexShrink: 1 },
});
