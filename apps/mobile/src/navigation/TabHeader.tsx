import { StyleSheet, Text, View } from 'react-native';
import { useAttention } from '../attention/theme';
import { t } from '../i18n/index.ts';
import type { AppData } from '../settings/contract';
import { accountLabels } from '../settings/identity';
import { SymbolView } from '../ui/Symbol';
import { Touch, space } from '../ui/Touch';

export function TabHeader({ data, title, settings }: { data: AppData; title: string; settings: () => void }) {
  const air = useAttention();
  const workspace = accountLabels(data).workspace + (data.noDelivery ? ' · Staging' : '');
  return <View style={s.head}>
    <View style={{ flex: 1, gap: 4 }}>
      <Text numberOfLines={2} accessibilityLabel={workspace} style={[s.caption, { color: air.body }]}>{workspace}</Text>
      <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit style={[s.title, { color: air.ink }]}>{title}</Text>
    </View>
    <Touch testID="open-settings" accessibilityLabel={t('Settings')} accessibilityRole="button"
      style={[s.gear, { backgroundColor: air.paper }]} onPress={settings}>
      <SymbolView name={{ ios: 'gearshape', android: 'settings' }} size={24} tintColor={air.ink} />
    </Touch>
  </View>;
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', gap: space[12], alignItems: 'center' },
  caption: { fontSize: 15, lineHeight: 21 },
  title: { fontSize: 36, fontWeight: '700', letterSpacing: -1.1 },
  gear: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
