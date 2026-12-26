import { StyleSheet, Text, type TextStyle, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { breakable } from '../ui/scale.ts';
import { AddressValue } from './AddressValue';
import { addresses } from './addressUtils';

/** One line of addresses with the wrong one as a red chip. */
export function Marked({ value, wrong, stacked }: { value: string; wrong: string; stacked?: boolean }) {
  const air = useAttention();
  // Large text breaks a long address in the same places as on the other lines.
  const line = (address: string, style: TextStyle) => stacked ? <AddressValue value={address} style={[s.text, style]} />
    : <Text style={[s.text, { flexShrink: 1 }, style]}>{breakable(address)}</Text>;
  return <View style={s.line}>
    {addresses(value).map((address, index) => address.toLowerCase() === wrong.toLowerCase()
      ? <View key={index} testID="wrong-address" style={[s.wrong, { backgroundColor: air.errorWash }]}>{line(address, { color: air.error, fontWeight: '600' })}</View>
      : <View key={index} style={{ maxWidth: '100%' }}>{line(address, { color: air.ink })}</View>)}
  </View>;
}

const s = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
  wrong: { borderRadius: 9, borderCurve: 'continuous', paddingVertical: 3, paddingHorizontal: 8, maxWidth: '100%' },
  text: { fontSize: 16, lineHeight: 23 },
});
