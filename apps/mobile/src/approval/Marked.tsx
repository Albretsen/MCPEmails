import { StyleSheet, Text, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { addresses } from './addressUtils';

/** One line of addresses with the wrong one as a red chip. */
export function Marked({ value, wrong }: { value: string; wrong: string }) {
  const air = useAttention();
  return <View style={s.line}>
    {addresses(value).map((address, index) => address.toLowerCase() === wrong.toLowerCase()
      ? <View key={index} testID="wrong-address" style={[s.wrong, { backgroundColor: air.errorWash }]}>
        <Text style={[s.text, { color: air.error, fontWeight: '600' }]}>{address}</Text>
      </View> : <Text key={index} style={[s.text, { color: air.ink, flexShrink: 1 }]}>{address}</Text>)}
  </View>;
}

const s = StyleSheet.create({
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
  wrong: { borderRadius: 9, borderCurve: 'continuous', paddingVertical: 3, paddingHorizontal: 8, maxWidth: '100%' },
  text: { fontSize: 16, lineHeight: 23 },
});
