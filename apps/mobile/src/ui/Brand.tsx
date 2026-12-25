import { Image, StyleSheet, Text, useColorScheme, View } from 'react-native';

/** The logo mark alone, for the phone's light or dark look. */
export function BrandMark({ size }: { size: number }) {
  const dark = useColorScheme() === 'dark';
  return <Image accessible={false} source={dark ? require('./mark-dark.png') : require('./mark.png')} style={{ width: size, height: size }} />;
}

/** The mark and the name. `large` is the header of a sign-in page. It takes its color because Air.tsx, which has the theme, draws it too. */
export function Brand({ color, large }: { color: string; large?: boolean }) {
  return <View accessible accessibilityRole={large ? 'header' : undefined} accessibilityLabel="MCPEmails" style={[s.brand, { gap: large ? 7 : 6 }]}>
    <BrandMark size={large ? 42 : 34} />
    <Text style={[s.name, large && s.large, { color }]}>MCPEmails</Text>
  </View>;
}

const s = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 22, letterSpacing: -.95, fontWeight: '700', flexShrink: 1 },
  large: { fontSize: 26, letterSpacing: -1.25 },
});
