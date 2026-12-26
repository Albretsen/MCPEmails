import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useAttention } from '../attention/theme';
import type { AppData } from '../settings/contract';
import { accountLabels } from '../settings/identity';
import { grows, useBarTitle } from '../ui/Header';
import { SettingsButton } from '../ui/Sliders';

/** The large title of a tab. It scrolls away with the page, and the bar over the page takes over: see `ui/Header.tsx`.
 * The settings button is in that bar from the start, level with the workspace name. */
export function TabHeader({ data, title, settings }: { data: AppData; title: string; settings: () => void }) {
  const air = useAttention();
  const { fontScale } = useWindowDimensions();
  const workspace = accountLabels(data).workspace + (data.noDelivery ? ' · Staging' : '');
  const bar = useBarTitle({ title, workspace, settings });
  if (bar?.low) return null;
  return <View onLayout={event => bar?.large(event.nativeEvent.layout.height)}>
    <Text numberOfLines={2} maxFontSizeMultiplier={grows.workspace} accessibilityLabel={workspace} style={[s.caption, { color: air.body }]}>{workspace}</Text>
    <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={grows.title} style={[s.title, { color: air.ink }]}>{title}</Text>
    {(!bar || bar.reader) && <View style={[s.settings, { top: (21 * Math.min(fontScale, grows.workspace) - 44) / 2 }]}><SettingsButton onPress={settings} /></View>}
  </View>;
}

const s = StyleSheet.create({
  caption: { fontSize: 15, lineHeight: 21, paddingRight: 60 },
  title: { fontSize: 36, fontWeight: '700', letterSpacing: -1.1, marginTop: 4 },
  settings: { position: 'absolute', right: 0 },
});
