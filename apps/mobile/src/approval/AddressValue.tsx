import { Text, View, type StyleProp, type TextStyle } from 'react-native';
import { addressParts } from './addressUtils';

// The enclosing row announces the original address. Flex wrap can move the
// entire domain onto a new line without injecting invisible text into it.
export function AddressValue({ value, style }: { value: string; style: StyleProp<TextStyle> }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', flexShrink: 1 }}>
    {addressParts(value).map((part, index) =>
      <Text key={index} style={[style, { maxWidth: '100%' }]}>{part}</Text>)}
  </View>;
}
