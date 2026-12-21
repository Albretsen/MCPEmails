import { t } from '../i18n/index.ts';
import { SymbolView } from 'expo-symbols';
import { useState, useSyncExternalStore } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { rounded, useAir } from '../ui/Air';
import { useReducedMotion } from '../ui/Motion';
import { Touch } from '../ui/Touch';
import { available, observeChoice, setChoice, sharing } from './events';

export function JourneyChoice({ settings = false }: { settings?: boolean }) {
  const air = useAir();
  const inset = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const enabled = useSyncExternalStore(observeChoice, sharing);
  const [open, setOpen] = useState(false);
  if (!available || (settings && !enabled && !open)) return null;
  const close = () => setOpen(false);
  const tint = air.dark || settings ? air.body : '#29496b';
  const status = enabled ? t("On") : t("Off");
  return <>
    <Touch testID="setup-privacy" accessibilityRole="button" accessibilityLabel={t("Setup statistics")}
      accessibilityValue={{ text: status }} accessibilityHint={t("Review or change sharing for this session")}
      onPress={() => setOpen(true)} style={s.link}>
      <SymbolView accessible={false} name={{ ios: 'chart.bar', android: 'bar_chart' }} size={16} tintColor={tint} />
      <Text style={[s.linkText, { color: tint }]}>{t("Setup statistics")}</Text>
      <Text style={[s.status, { color: enabled ? air.blue : tint }]}>{status}</Text>
      <SymbolView accessible={false} name={{ ios: 'chevron.right', android: 'chevron_right' }} size={13} tintColor={tint} />
    </Touch>
    <Modal visible={open} transparent animationType={reduced ? 'none' : 'fade'} onRequestClose={close}>
      <View style={[s.overlay, { paddingTop: inset.top + 16 }]} accessibilityViewIsModal onAccessibilityEscape={close}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
        <View style={[s.sheet, { backgroundColor: air.paper }]}>
          <View style={[s.header, { paddingLeft: Math.max(24, inset.left), paddingRight: Math.max(16, inset.right) }]}>
            <Text accessibilityRole="header" style={[s.heading, { color: air.ink }]}>{t("Setup statistics")}</Text>
            <Touch testID="setup-privacy-done" accessibilityRole="button" onPress={close} style={s.done}>
              <Text style={[s.doneText, { color: air.blue }]}>{t("Done")}</Text>
            </Touch>
          </View>
          <ScrollView bounces={false} contentContainerStyle={[s.content, {
            paddingBottom: Math.max(28, inset.bottom + 12), paddingHorizontal: Math.max(24, inset.left, inset.right),
          }]}>
            <Text style={[s.body, { color: air.body }]}>
              {t("Help us improve setup by sharing your device platform, the first example you choose, which steps you reach and roughly how long they take.")}</Text>
            <View style={[rounded, s.choice, { backgroundColor: air.wash }]}>
              <Text style={[s.label, { color: air.ink }]}>{t("Share for this session")}</Text>
              <Switch testID="share-setup" accessibilityLabel={t("Share setup statistics for this session")}
                value={enabled} onValueChange={setChoice} thumbColor={Platform.OS === 'android' ? '#fff' : undefined}
                trackColor={{ true: '#2852df', false: air.dark ? '#536782' : '#8294ad' }} />
            </View>
            <View style={s.note}>
              <SymbolView accessible={false} name={{ ios: 'lock', android: 'lock' }} size={16} tintColor={air.body} />
              <Text style={[s.caption, { color: air.body }]}>
                {t("Sharing is optional. We exclude email content and account IDs. You can turn it off here or in Settings.")}</Text>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  </>;
}

const s = StyleSheet.create({
  link: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', minHeight: 48, gap: 6, paddingHorizontal: 12 },
  linkText: { fontSize: 15, flexShrink: 1 },
  status: { fontSize: 15, fontWeight: '600', marginLeft: 4 },
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: 'rgba(4, 20, 48, .38)' },
  sheet: { maxWidth: 560, width: '100%', maxHeight: '100%', borderCurve: 'continuous', borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  header: { flexDirection: 'row', alignItems: 'center', paddingTop: 16, paddingBottom: 8, gap: 12 },
  heading: { flex: 1, fontSize: 23, fontWeight: '700', letterSpacing: -.55 },
  done: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 8 },
  doneText: { fontSize: 17, fontWeight: '600' },
  content: { gap: 18 },
  body: { fontSize: 17, lineHeight: 24 },
  choice: { flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 },
  label: { fontSize: 17, fontWeight: '600', flex: 1 },
  note: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  caption: { fontSize: 14, lineHeight: 20, flex: 1 },
});
