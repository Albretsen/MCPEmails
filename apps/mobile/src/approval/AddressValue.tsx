import { StyleSheet, Text, useWindowDimensions, View, type StyleProp, type TextStyle } from 'react-native';
import { PAGE } from '../ui/bars.ts';
import { growth } from '../ui/scale.ts';
import { addressParts, dotted } from './addressUtils';

// The enclosing row announces the original address. Flex wrap can move the
// entire domain onto a new line without injecting invisible text into it.
// Only a part that is longer than a line breaks again, at its dots, and what is between them stays whole.
export function AddressValue({ value, style }: { value: string; style: StyleProp<TextStyle> }) {
  const { width } = useWindowDimensions();
  const parts = addressParts(value).map(dotted);
  const { fontSize = 16 } = StyleSheet.flatten(style) ?? {};
  // The margins of the page and of the card the address is in.
  const most = growth(parts.flat().join(' '), fontSize, Math.min(width, PAGE) - 72);
  return <View style={s.line}>
    {parts.map((pieces, index) => <View key={index} style={s.line}>
      {pieces.map((piece, index) => <Text key={index} maxFontSizeMultiplier={most} style={[style, { maxWidth: '100%' }]}>{piece}</Text>)}
    </View>)}
  </View>;
}

const s = StyleSheet.create({ line: { flexDirection: 'row', flexWrap: 'wrap', flexShrink: 1 } });
