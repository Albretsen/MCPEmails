import Svg, { Circle, Path } from 'react-native-svg';
import { t } from '../i18n/index.ts';
import { useAttention } from '../attention/theme';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { holdToRead, Touch } from './Touch';

/** The one sign for Settings. Drawn here: neither system has two sliders without a circle or a third line. */
function Sliders({ color, size = 28 }: { color: string; size?: number }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round">
    <Path d="M3.5 8h8.9M17.6 8h2.9M3.5 16h2.9M11.6 16h8.9" />
    <Circle cx={15} cy={8} r={2.6} />
    <Circle cx={9} cy={16} r={2.6} />
  </Svg>;
}

export function SettingsButton({ onPress, style }: { onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const air = useAttention();
  return <Touch testID="open-settings" accessibilityLabel={t('Settings')} accessibilityRole="button" {...holdToRead(t('Settings'))}
    android_ripple={{ color: air.line, borderless: true, radius: 24 }} style={[s.button, style]} onPress={onPress}>
    <Sliders color={air.ink} />
  </Touch>;
}

// The lines end where the page's content ends, and the finger has room beyond them.
const s = StyleSheet.create({ button: { width: 52, height: 44, marginRight: -4, paddingRight: 0, alignItems: 'flex-end', justifyContent: 'center' } });
