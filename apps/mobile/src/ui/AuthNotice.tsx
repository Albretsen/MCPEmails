import { t } from '../i18n/index.ts';
import { SymbolView } from 'expo-symbols';
import { useEffect } from 'react';
import { AccessibilityInfo, Platform, StyleSheet, Text, View } from 'react-native';
import { rounded, useAir } from './Air';
import { Touch } from './Touch';

// Keep recovery actions visible. Persistent problems stay beside their retry
// button, while a one-off message can be dismissed without clearing the form.
export function AuthNotice({ message, dismiss }: {
  message?: string | null;
  dismiss?: () => void;
}) {
  const air = useAir();
  useEffect(() => {
    if (message && Platform.OS === 'ios') {
      AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
    }
  }, [message]);
  if (!message) return null;
  return <View style={[s.row, { backgroundColor: air.wash }]}>
    <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <SymbolView name={{ ios: 'info.circle', android: 'info' }} tintColor={air.blue} size={19} />
    </View>
    <Text testID="auth-notice" accessibilityRole="alert" accessibilityLiveRegion="polite"
      style={[s.text, { color: air.ink }]}>{message}</Text>
    {dismiss && <Touch testID="dismiss-auth-notice" accessibilityLabel={t("Dismiss message")}
      accessibilityRole="button" onPress={dismiss} style={s.close}>
      <SymbolView name={{ ios: 'xmark', android: 'close' }} tintColor={air.body} size={16} />
    </Touch>}
  </View>;
}

const s = StyleSheet.create({
  row: { ...rounded, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 10, minHeight: 48 },
  text: { flex: 1, fontSize: 15, lineHeight: 21, paddingVertical: 12 },
  close: { width: 48, height: 48, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
});
