import { useState } from 'react';
import { type LayoutRectangle, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, LinearTransition } from 'react-native-reanimated';
import { useAttention } from '../attention/theme';
import { rounded } from './Air';
import { haptic } from './haptics';
import { useReducedMotion } from './Motion';
import { segmentColumns } from './segmentColumns.ts';
import { Touch } from './Touch';

const slide = LinearTransition.duration(180).easing(Easing.out(Easing.cubic));
// A single word that is still too wide gets smaller.
const fit = { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: .4 };

/** The one segmented control of the app: a few choices of which one is always picked. */
export function Segments<Value extends string>({ options, value, choose, width }: {
  /** `id` is the testID. */
  options: readonly { value: Value; label: string; id: string }[];
  value: Value; choose: (value: Value) => void;
  /** The room it has. Names that don't fit beside each other go below. */
  width: number;
}) {
  const { fontScale } = useWindowDimensions();
  const columns = segmentColumns(options.map(({ label }) => label), width - 8, fontScale);
  // A new number of columns starts over: React Native keeps the old widths when only the style changes.
  return <Choices key={columns} {...{ options, value, choose, columns }} />;
}

function Choices<Value extends string>({ options, value, choose, columns }: Pick<Parameters<typeof Segments<Value>>[0], 'options' | 'value' | 'choose'> & { columns: number }) {
  const air = useAttention();
  const reduced = useReducedMotion();
  const [places, setPlaces] = useState<Partial<Record<Value, LayoutRectangle>>>({});
  const place = places[value];
  const wraps = columns < options.length;
  // The one that is picked lies on top. In the dark that is the lighter of the two, as in the phone's own control.
  const [track, thumb] = air.dark ? [air.paper, air.line] : [air.wash, air.paper];
  return <View style={[s.choices, { backgroundColor: track, borderColor: air.line }]}>
    {/* It slides to what was picked. Until the first layout the choice itself has the color. */}
    {place && <Animated.View layout={reduced ? undefined : slide} style={[s.thumb, { backgroundColor: thumb,
      left: place.x, top: place.y, width: place.width, height: place.height }]} />}
    {options.map(({ value: option, label, id }) => {
      const selected = option === value;
      return <Touch key={option} testID={id} accessibilityRole="button" accessibilityState={{ selected }}
        onLayout={({ nativeEvent: { layout } }) => setPlaces(old => ({ ...old, [option]: layout }))}
        style={[s.choice, wraps ? { width: columns === 2 ? '50%' : '100%' } : { flexGrow: 1 }, selected && !place && { backgroundColor: thumb }]}
        onPress={() => { if (!selected) { haptic.select(); choose(option); } }}>
        <Text {...wraps && fit} style={[s.label, { color: selected ? air.blue : air.body }]}>{label}</Text>
      </Touch>;
    })}
  </View>;
}

const s = StyleSheet.create({
  choices: { ...rounded, flexDirection: 'row', flexWrap: 'wrap', padding: 3, borderWidth: StyleSheet.hairlineWidth },
  choice: { ...rounded, borderRadius: 15, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  thumb: { ...rounded, borderRadius: 15, position: 'absolute' },
  // The same weight for all: a bolder one would push the others aside with every tap.
  label: { fontSize: 14, letterSpacing: -.15, fontWeight: '600' },
});
