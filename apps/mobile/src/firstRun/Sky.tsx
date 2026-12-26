import { t } from '../i18n/index.ts';
import { type ReactNode } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedRef } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAir } from '../ui/Air';
import { SkyPage, useSkyPage } from '../ui/SkyPage';
import { Touch } from '../ui/Touch';

export function Sky({ children, onExit, bar }: { children: ReactNode; onExit?: () => void; /** The system's bar is over it. */ bar?: 'clear' }) {
  const air = useAir();
  const { height } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const { sky, column } = useSkyPage({ shares: [.29, .36], gap: height < 730 ? 18 : 32, bar });
  return (
    <SkyPage scroller={scroll} sky={sky} bar={bar} contentContainerStyle={{ flexGrow: 1 }}>
      {onExit && (
        <Touch testID="welcome-exit" accessibilityRole="button" accessibilityLabel={t("Exit welcome preview")}
          onPress={onExit} style={[s.exit, { top: inset.top, right: inset.right + 16 }]}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: air.ink }}>{t("Exit preview")}</Text>
        </Touch>
      )}
      <View style={[column, { paddingBottom: inset.bottom + 28 }]}>
        {children}
      </View>
    </SkyPage>
  );
}

export function AccountLink({ onPress, testID }: { onPress: () => void; testID: string }) {
  const air = useAir(true);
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
