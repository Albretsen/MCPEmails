import { t } from '../i18n/index.ts';
import { useContext, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, useAnimatedStyle } from 'react-native-reanimated';
import type { useAuth } from '../auth/useAuth';
import { Action, ErrorText, Page, useAir } from './Air';
import { LoadProblem } from './LoadProblem';
import { DepartingSky } from './CloudSky';
import { useScreenWind } from './Breeze';
import { useReducedMotion } from './Motion';

type Auth = ReturnType<typeof useAuth>;

// Keep the same moving sky, glider and wordmark as sign-in. The short
// contrail shows activity even if JS is busy mounting the destination.
function Trail({ leaving }: { leaving: boolean }) {
  const air = useAir();
  const wind = useScreenWind();
  const reduced = useReducedMotion();
  const [explain, setExplain] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setExplain(true), 1100);
    return () => clearTimeout(timer);
  }, []);
  const motion = useAnimatedStyle(() => {
    const phase = (wind.value % 1450) / 1450;
    return {
      transform: [{ translateX: -38 + 158 * phase }],
      opacity: Math.min(1, phase * 6, (1 - phase) * 6),
    };
  });
  const message = leaving ? t("Signing out…") : t("Opening MCPEmails…");
  return <View accessible accessibilityLabel={message} accessibilityLiveRegion="polite" style={s.progress}>
    {!reduced && <View style={[s.trail, { backgroundColor: air.ink + '20' }]}>
      <Animated.View style={[s.light, { backgroundColor: air.blue }, motion]} />
    </View>}
    {(reduced || explain || leaving) && <Animated.Text entering={reduced ? undefined : FadeIn.duration(200)}
      style={[s.detail, { color: air.body }]}>{message}</Animated.Text>}
  </View>;
}

export function Launch({ leaving = false, flight = false }: { leaving?: boolean; flight?: boolean }) {
  const reduced = useReducedMotion();
  const source = useContext(DepartingSky);
  return <Animated.View testID="launch" accessibilityViewIsModal style={[StyleSheet.absoluteFill, { zIndex: 2 }]}
    exiting={reduced || flight ? undefined : FadeOut.duration(240)}>
    <Page sky={flight ? source?.current : undefined} environment="staging" testLogin welcome>
      <Trail leaving={leaving} />
    </Page>
  </Animated.View>;
}

export function Session({ auth }: { auth: Auth }) {
  const air = useAir();
  const reduced = useReducedMotion();
  const unlocking = auth.status === 'unlocking';
  const offline = auth.status === 'offline';
  return <Page testLogin={auth.automatic} environment={auth.environment} welcome>
    <Animated.View entering={reduced ? undefined : FadeIn.duration(220)} style={s.actions}>
      {offline ? <LoadProblem id="retry" title={t("Couldn’t open your account")} detail={auth.error ?? undefined} retry={auth.retry} /> : <>
        <Text accessibilityRole="header" style={[s.title, { color: air.ink }]}>{t("Welcome back")}</Text>
        <ErrorText id="auth-notice" message={auth.error} />
        <Action testID="unlock" label={auth.biometric ? t("Unlock with {method}", { method: auth.biometric }) : t("Unlock")}
          onPress={auth.unlock} disabled={unlocking} />
      </>}
      <Action label={t("Sign out")} testID="sign-out" secondary disabled={unlocking} onPress={auth.signOut} />
    </Animated.View>
  </Page>;
}

const s = StyleSheet.create({
  title: { marginTop: 12, marginBottom: 20, textAlign: 'center', fontSize: 28, letterSpacing: -.8, fontWeight: '700' },
  actions: { gap: 12 },
  progress: { alignItems: 'center', marginTop: 18, gap: 16 },
  detail: { textAlign: 'center', fontSize: 16 },
  trail: { width: 120, height: 3, borderRadius: 2, overflow: 'hidden' },
  light: { width: 38, height: 3, borderRadius: 2 },
});
