import { t } from '../i18n/index.ts';
import { SymbolView } from '../ui/Symbol';
import { useState, useSyncExternalStore } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider } from 'react-native-safe-area-context';
import { Modal } from '../ui/Modal';
import { rounded, useAir } from '../ui/Air';
import { Exit } from '../ui/Exit';
import { haptic } from '../ui/haptics';
import { Question } from '../ui/Question';
import { Switch } from '../ui/Switch';
import { Touch } from '../ui/Touch';
import { available, observeChoice, setChoice, sharing } from './events';

export function JourneyChoice({ settings = false }: { settings?: boolean }) {
  const air = useAir(!settings);
  const enabled = useSyncExternalStore(observeChoice, sharing);
  const [open, setOpen] = useState(false);
  if (!available || (settings && !enabled && !open)) return null;
  const close = () => setOpen(false);
  const status = enabled ? t("On") : t("Off");
  return <>
    <Touch testID="setup-privacy" accessibilityRole="button" accessibilityLabel={t("Setup statistics")}
      accessibilityValue={{ text: status }} accessibilityHint={t("Review or change sharing for this session")}
      onPress={() => { haptic.select(); setOpen(true); }} style={s.link}>
      <SymbolView name={{ ios: 'chart.bar', android: 'bar_chart' }} size={16} tintColor={air.body} />
      <Text style={[s.linkText, { color: air.body }]}>{t("Setup statistics")}</Text>
      <Text style={[s.status, { color: enabled ? air.blue : air.body }]}>{status}</Text>
      <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right' }} size={13} tintColor={air.body} />
    </Touch>
    <Exit>{open && <Modal visible transparent animationType="none" onRequestClose={close}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <Question title={t("Setup statistics")} cancel={close}
          text={t("Help us improve setup by sharing your device platform, the first example you choose, which steps you reach and roughly how long they take.")}
          choices={[{ label: t("Done"), id: 'setup-privacy-done', kind: 'main', press: close }]}>
          <View style={[rounded, s.choice, { backgroundColor: air.wash }]}>
            <Text style={[s.label, { color: air.ink }]}>{t("Share for this session")}</Text>
            <Switch testID="share-setup" accessibilityLabel={t("Share setup statistics for this session")}
              value={enabled} onValueChange={setChoice} />
          </View>
          <View style={s.note}>
            <SymbolView name={{ ios: 'lock', android: 'lock' }} size={16} tintColor={air.body} />
            <Text style={[s.caption, { color: air.body }]}>
              {t("Sharing is optional. We exclude email content and account IDs. You can turn it off here or in Settings.")}</Text>
          </View>
        </Question>
      </SafeAreaProvider>
    </Modal>}</Exit>
  </>;
}

const s = StyleSheet.create({
  link: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 6, paddingHorizontal: 12 },
  linkText: { fontSize: 15, flexShrink: 1 },
  status: { fontSize: 15, fontWeight: '600', marginLeft: 4 },
  choice: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 },
  label: { fontSize: 17, fontWeight: '600', flex: 1 },
  note: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  caption: { fontSize: 14, lineHeight: 20, flex: 1 },
});
