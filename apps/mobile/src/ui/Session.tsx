import { t } from '../i18n/index.ts';
import { StyleSheet } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import type { useAuth } from '../auth/useAuth';
import { Action, ErrorText, Page, useAir } from './Air';
import { LoadProblem } from './LoadProblem';
import { useReducedMotion } from './Motion';
import { SKY_PAGE } from './skyLayout.ts';
import { Words } from './Words';
import { useSignOut } from '../settings/SignOut';

type Auth = ReturnType<typeof useAuth>;

export function Session({ auth }: { auth: Auth }) {
  const air = useAir();
  const reduced = useReducedMotion();
  const unlocking = auth.status === 'unlocking';
  const offline = auth.status === 'offline';
  const { ask, question } = useSignOut(auth.signOut, true);
  return <Page testLogin={auth.automatic} environment={auth.environment} welcome>
    <Animated.View entering={reduced ? undefined : FadeIn.duration(220)} style={s.actions}>
      {offline ? <LoadProblem id="retry" title={t("Couldn’t open your account")} detail={auth.error ?? undefined} retry={auth.retry} /> : <>
        <Words beside={48} page={SKY_PAGE} accessibilityRole="header" style={[s.title, { color: air.ink }]}>{t("Welcome back")}</Words>
        <ErrorText id="auth-notice" message={auth.error} />
        <Action testID="unlock" label={auth.biometric ? t("Unlock with {method}", { method: auth.biometric }) : t("Unlock")}
          onPress={auth.unlock} disabled={unlocking} />
      </>}
      <Action label={t("Sign out")} testID="sign-out" secondary disabled={unlocking} onPress={ask} />
      {question}
    </Animated.View>
  </Page>;
}

const s = StyleSheet.create({
  title: { marginTop: 12, marginBottom: 20, textAlign: 'center', fontSize: 28, letterSpacing: -.8, fontWeight: '700' },
  actions: { gap: 12 },
});
