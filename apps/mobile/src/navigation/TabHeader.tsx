import { StyleSheet, Text, View } from 'react-native';
import { useAttention } from '../attention/theme';
import type { AppData } from '../settings/contract';
import { accountLabels } from '../settings/identity';
import { SettingsButton } from '../ui/Sliders';
import { space } from '../ui/Touch';

export function TabHeader({ data, title, settings }: { data: AppData; title: string; settings: () => void }) {
  const air = useAttention();
  const workspace = accountLabels(data).workspace + (data.noDelivery ? ' · Staging' : '');
  return <View style={s.head}>
    <View style={{ flex: 1, gap: 4 }}>
      <Text numberOfLines={2} accessibilityLabel={workspace} style={[s.caption, { color: air.body }]}>{workspace}</Text>
      <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[s.title, { color: air.ink }]}>{title}</Text>
    </View>
    <SettingsButton onPress={settings} />
  </View>;
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', gap: space[12], alignItems: 'center' },
  caption: { fontSize: 15, lineHeight: 21 },
  title: { fontSize: 36, fontWeight: '700', letterSpacing: -1.1 },
});
