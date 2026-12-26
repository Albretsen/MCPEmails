import { StyleSheet, Text, useColorScheme, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { iconScale } from './scale.ts';

/** The logo mark alone, for the phone's light or dark look. As in apps/web/public/logo-mark.svg. */
export function BrandMark({ size }: { size: number }) {
  const dark = useColorScheme() === 'dark';
  return <Svg width={size} height={size} viewBox="0 0 48 48" fill="none" stroke={dark ? '#8eaaff' : '#2547e5'} strokeWidth={2.6}>
    <Rect x={4} y={11} width={40} height={28} rx={5} />
    <Path d="M5.5 13.5 L24 27 L42.5 13.5" strokeLinejoin="round" strokeLinecap="round" />
    <Circle cx={39} cy={12} r={5.5} fill="#1fcb8b" stroke={dark ? '#0b1020' : '#fff'} strokeWidth={2.2} />
  </Svg>;
}

/** The mark and the name. `large` is the header of a sign-in page. It takes its color because Air.tsx, which has the theme, draws it too. */
export function Brand({ color, large }: { color: string; large?: boolean }) {
  const scale = iconScale(useWindowDimensions().fontScale);
  const size = (large ? 26 : 22) * scale;
  return <View accessible accessibilityRole={large ? 'header' : undefined} accessibilityLabel="MCPEmails" style={s.brand}>
    <BrandMark size={(large ? 42 : 34) * scale} />
    {/* The name is never on two lines. It grows as much as the mark, and gets smaller where that is too much. */}
    <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit
      style={[s.name, { color, fontSize: size, letterSpacing: size * -.045, marginLeft: size * .27 }]}>MCPEmails</Text>
  </View>;
}

const s = StyleSheet.create({
  brand: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  name: { fontWeight: '700', flexShrink: 1 },
});
