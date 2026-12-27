import { t } from '../i18n/index.ts';
import { type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAir } from '../ui/Air';
import { OnboardingSky, skySheet } from '../ui/OnboardingSky';
import { Touch } from '../ui/Touch';

export function Sky({ children, onExit, bar }: { children: ReactNode; onExit?: () => void; /** The system's bar is over it. */ bar?: 'clear' }) {
  const air = useAir();
  const inset = useSafeAreaInsets();
  const side = Math.max(24, inset.left, inset.right);
  return (
    <ScrollView style={{ backgroundColor: air.paper }} contentInsetAdjustmentBehavior="never"
      contentContainerStyle={{ flexGrow: 1 }} alwaysBounceVertical={false}>
      <OnboardingSky step={bar ? 2 : 0} top={inset.top + (bar || onExit ? 46 : 0)} full />
      {onExit && (
        <Touch testID="welcome-exit" accessibilityRole="button" accessibilityLabel={t("Exit welcome preview")}
          onPress={onExit} style={[s.exit, { top: inset.top, right: inset.right + 16 }]}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: air.ink }}>{t("Exit preview")}</Text>
        </Touch>
      )}
      <View style={[skySheet, { backgroundColor: air.paper, paddingHorizontal: side, paddingBottom: inset.bottom + 16 }]}>
        <View style={{ width: '100%', alignSelf: 'center', maxWidth: 432 }}>{children}</View>
      </View>
    </ScrollView>
  );
}

export function AccountLink({ onPress, testID }: { onPress: () => void; testID: string }) {
  const air = useAir();
  return (
    <Touch accessibilityRole="button" testID={testID} onPress={onPress} style={s.account}>
      <Text style={[s.label, { color: air.blue }]}>{t("I already have an account")}</Text>
    </Touch>
  );
}

const s = StyleSheet.create({
  exit: { position: 'absolute', minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
  account: { alignSelf: 'center', alignItems: 'center', minHeight: 50, justifyContent: 'center', marginTop: 4 },
  label: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
});
