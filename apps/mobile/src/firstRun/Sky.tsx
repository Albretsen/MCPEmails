import { t } from '../i18n/index.ts';
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedRef, useScrollOffset } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAir } from '../ui/Air';
import { CloudSky } from '../ui/CloudSky';

export function Sky({ children, onExit }: { children: ReactNode; onExit?: () => void }) {
  const air = useAir();
  const { width, height } = useWindowDimensions();
  const inset = useSafeAreaInsets();
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const offset = useScrollOffset(scroll);
  const art = Math.min(400, Math.max(155, height * (height < 730 ? .29 : .36)));
  return (
    <Animated.ScrollView ref={scroll} contentInsetAdjustmentBehavior="never"
      style={{ backgroundColor: air.paper }} contentContainerStyle={{ flexGrow: 1 }}>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={[StyleSheet.absoluteFill, s.clip]}>
        <CloudSky width={width} canvas={height} height={art} offset={offset} dark={air.dark} />
      </View>
      {onExit && (
        <Pressable testID="welcome-exit" accessibilityRole="button" accessibilityLabel={t("Exit welcome preview")}
          onPress={onExit} style={({ pressed }) => [s.exit, { top: inset.top, right: inset.right + 16, opacity: pressed ? .6 : 1 }]}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: air.ink }}>{t("Exit preview")}</Text>
        </Pressable>
      )}
      <View style={[s.body, {
        marginTop: art + (height < 730 ? 18 : 32),
        paddingHorizontal: Math.max(25, inset.left, inset.right),
        paddingBottom: inset.bottom + 28,
      }]}>
        {children}
      </View>
    </Animated.ScrollView>
  );
}

export function AccountLink({ onPress, testID }: { onPress: () => void; testID: string }) {
  const air = useAir();
  return (
    <Pressable accessibilityRole="button" testID={testID} onPress={onPress}
      style={({ pressed }) => [s.account, pressed && { opacity: .6 }]}>
      <Text style={[s.label, { color: air.dark ? air.blue : '#133ba7' }]}>{t("I already have an account")}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  clip: { overflow: 'hidden' },
  body: { width: '100%', maxWidth: 468, alignSelf: 'center' },
  exit: { position: 'absolute', minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
  account: { alignSelf: 'center', alignItems: 'center', minHeight: 50, justifyContent: 'center', marginTop: 4 },
  label: { fontSize: 16, fontWeight: '600', textAlign: 'center' },
});
