import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { addressParts, dotted } from './addressUtils';

// The enclosing row announces the original address. Flex wrap can move the
// entire domain onto a new line without injecting invisible text into it.
// Only a part that is longer than a line breaks again, at its dots.
export function AddressValue({ value, style }: { value: string; style: StyleProp<TextStyle> }) {
  return <View style={s.line}>
    {addressParts(value).map((part, index) => <View key={index} style={s.line}>
      {dotted(part).map((piece, index) => <Text key={index} style={[style, { maxWidth: '100%' }]}>{piece}</Text>)}
    </View>)}
  </View>;
}

const s = StyleSheet.create({ line: { flexDirection: 'row', flexWrap: 'wrap', flexShrink: 1 } });
