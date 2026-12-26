import { StyleSheet, Text, useWindowDimensions, View, type StyleProp, type TextStyle } from 'react-native';
import { COLUMN } from '../ui/bars.ts';
import { growth } from '../ui/scale.ts';
import { addressParts } from './addressUtils';

// The enclosing row announces the original address. Flex wrap can move the
// rest of an address onto a new line without injecting invisible text into it.
export function AddressValue({ value, style }: { value: string; style: StyleProp<TextStyle> }) {
  const { width } = useWindowDimensions();
  const parts = addressParts(value);
  const { fontSize = 16 } = StyleSheet.flatten(style) ?? {};
  // The margins of the page and of the card the address is in.
  const most = growth(parts.join(' '), fontSize, Math.min(width, COLUMN + 40) - 72);
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap', flexShrink: 1 }}>
    {parts.map((part, index) =>
      <Text key={index} maxFontSizeMultiplier={most} style={[style, { maxWidth: '100%' }]}>{part}</Text>)}
  </View>;
}
