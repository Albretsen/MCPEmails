import { t } from '../i18n/index.ts';
import { SymbolView } from './Symbol';
import { Touch, space } from './Touch';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import { ActivityIndicator, Image, Platform, StyleSheet, Text, View } from 'react-native';
import type { useAuth } from '../auth/useAuth';
import { openSignupPage } from '../onboarding/services';
import { providerAction, testSignInAction } from './registration';
import { recordStep } from '../journey/events';
import { JourneyChoice } from '../journey/JourneyChoice';
import { isHosted } from '../auth/deployment';
import { Action, ErrorText, Page, rounded, useAir } from './Air';
import { haptic } from './haptics';
import { Policies } from './Policies';
import { SKY_PAGE } from './skyLayout.ts';
import { Sentence, Words } from './Words';

// Apple REST /appleid/button/logo (size=56, scale=3, color=white, border=false,
// border_radius=0), developers.google.com/static/identity/images/g-logo.png,
// and the official GitHub Invertocat Black Clearspace asset.
const apple = { id: 'apple', name: 'Apple', image: require('./apple.png') } as const;
const google = { id: 'google', name: 'Google', image: require('./google.png') } as const;
const github = { id: 'github', name: 'GitHub', image: require('./github.png') } as const;
const providers = Platform.OS === 'ios' ? [apple, google, github] : [google, github];

type Props = {
  auth: ReturnType<typeof useAuth> | null;
  openPreview?: () => void;
  onTestSignIn?: () => void;
  openPassword?: () => void;
  registration?: boolean;
  showWelcome?: () => void;
  openHelp?: () => void;
  openRegistration?: () => void;
  onSignIn?: () => void;
  onNativeRegistration?: () => void;
  onBrowserRegistration?: (startedAt: number) => void;
  backToTest?: () => void;
  onPreviewRegistration?: () => void;
};

export function ProviderSignIn({
  auth, showWelcome, openHelp, onTestSignIn, backToTest, openPassword, openPreview, registration, openRegistration, onSignIn, onNativeRegistration, onBrowserRegistration, onPreviewRegistration,
}: Props) {
  const air = useAir(true);
  const navigation = useNavigation();
  const focused = useIsFocused();
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const testLogin = auth?.signInDevelopment ?? (__DEV__ ? testSignInAction(require('./testMode').testMode, auth, onTestSignIn) : null);
  const busy = opening || auth?.status === 'submitting';
  const canRegister = !!testLogin || auth?.methods?.signup === true;
  const closed = registration && auth?.methods && !canRegister;
  const visible = testLogin ? providers : providers.filter(({ id }) => !closed && auth?.methods?.[id]);
  const loading = !testLogin && auth?.methods === undefined;
  const unavailable = !testLogin && auth && !loading && !closed && !visible.length && !auth.methods?.email;
  const names = visible.map(({ name }) => name);
  const choices = names.length > 1 ? t("{list} or {last}", { list: names.slice(0, -1).join(', '), last: names[names.length - 1] }) : names[0];
  const pendingProvider = visible.find(({ id }) => auth?.submittingMethod === id)?.name;
  const nativeEmail = !!onNativeRegistration && auth?.methods?.nativeSignup;

  async function registerByEmail() {
    if (busy || !auth || !registration || !canRegister || !auth.methods?.email) return;
    auth.clearError();
    setFailed(false);
    if (!testLogin) recordStep('register');
    if (nativeEmail) return onNativeRegistration?.();
    setOpening(true);
    const startedAt = Date.now();
    const opened = await openSignupPage(auth);
    setOpening(false);
    if (!navigation.isFocused()) return;
    if (opened) return (onBrowserRegistration ?? onSignIn)?.(startedAt);
    haptic.error();
    setFailed(true);
  }

  return (
    <Page openPreview={testLogin || busy ? undefined : openPreview}
      testLogin={!!testLogin} welcome registration={registration} environment={auth?.environment ?? 'sample'}>
      {registration ? (
        <Words beside={48} page={SKY_PAGE} accessibilityRole="header" style={[styles.title, { color: air.ink }]}>{t("Create your account")}</Words>
      ) : (
        <Sentence style={[styles.promise, { color: air.ink }]}>
          {t("Your assistant drafts the email.\nYou decide what gets sent.")}
        </Sentence>
      )}
      {!auth && !testLogin ? (
        <View style={styles.actions}>
          <Sentence style={[styles.promise, { color: air.body }]}>{t("This preview uses sample data.")}</Sentence>
          {onPreviewRegistration && <Action label={t("Try sample setup")} testID="register-preview" onPress={onPreviewRegistration} />}
        </View>
      ) : <View style={[styles.actions, registration ? styles.registration : styles.signIn]}>
        {loading && <ActivityIndicator accessibilityLabel={t("Checking sign-in methods")} color={air.blue} />}
        {closed && <Sentence accessibilityLiveRegion="polite" style={[styles.context, { color: air.body }]}>{t("New accounts are unavailable right now. You can still sign in with an existing account.")}</Sentence>}
        {unavailable && (
          <>
            {focused && <ErrorText id="auth-notice" message={t("Couldn’t load the sign-in options. Check your connection and try again.")} />}
            <Action label={t("Try again")} testID="retry-provider-options" onPress={auth.retryMethods} />
          </>
        )}
        {!registration && !!visible.length && (
          <Text accessibilityRole="header" style={[styles.cue, { color: air.ink }]}>
            {t("Sign in with")}</Text>
        )}
        {!!visible.length && <View style={styles.providers}>
          {visible.map(({ id, image, name }) => {
            const start = testLogin ?? providerAction(auth, id);
            const pending = auth?.submittingMethod === id;
            return (
              <Touch
                key={id}
                accessibilityRole="button"
                accessibilityLabel={registration ? t("Continue with {name}", { name }) : t("Sign in with {name}", { name })}
                accessibilityState={{ busy: pending, disabled: busy || !start }}
                disabled={busy || !start}
                onPress={() => {
                  if (registration && !testLogin) recordStep('register');
                  setFailed(false);
                  void start?.();
                }}
                style={styles.target}
                testID={`${id}-sign-in`}
              >
                {pending
                  ? <ActivityIndicator color="#133ba7" />
                  : <Image accessible={false} source={image} resizeMode="contain" style={styles[id]} />}
                <View pointerEvents="none" style={styles.outline} />
              </Touch>
            );
          })}
        </View>}
        {!testLogin && !!visible.length && (
          <View>
            {/* Keeps its room while a sign-in is on its way, so nothing below it moves. */}
            <Sentence style={[styles.context, { color: air.body, opacity: pendingProvider ? 0 : 1 }]}
              accessibilityElementsHidden={!!pendingProvider} importantForAccessibility={pendingProvider ? 'no' : 'auto'}>
              {registration
                ? t("Use {choices} to create your account. Connecting an inbox is a separate step.", { choices })
                : t("Connecting an inbox is a separate step.")}
            </Sentence>
            {pendingProvider && <Text style={[styles.context, StyleSheet.absoluteFill, { color: air.body }]} accessibilityLiveRegion="polite">
              {t("Continuing with {name}…", { name: pendingProvider })}</Text>}
          </View>
        )}
        {focused && !unavailable && !busy && !loading && <ErrorText id="auth-notice"
          message={failed ? t("Couldn’t open the sign-up page. Try again.") : auth?.error} />}
        {registration ? (
          <>
            {(testLogin || (canRegister && auth?.methods?.email)) && (
              <Action label={testLogin || nativeEmail ? t("Sign up with email") : t("Sign up with email in browser")}
                testID="register-email" secondary disabled={busy} busy={opening} onPress={testLogin ?? registerByEmail} />
            )}
            {!testLogin && !nativeEmail && canRegister && auth?.methods?.email && (
              <Sentence style={{ color: air.body, textAlign: 'center' }}>
                {t("Create your account in the browser, confirm your email if asked, then sign in here.")}</Sentence>
            )}
            {canRegister && !unavailable && <Policies disabled={busy} />}
            {onSignIn && (
              <Action label={t("Already have an account? Sign in")} testID="register-sign-in"
                disabled={busy} secondary onPress={() => { auth?.clearError(); onSignIn(); }} />
            )}
          </>
        ) : (
          <>
            {(testLogin || auth?.methods?.email) && (
              <Touch accessibilityRole="button" accessibilityLabel={t("Use password")} testID="password-sign-in"
                disabled={busy || (!testLogin && (!auth || !openPassword))}
                style={[styles.password, { backgroundColor: air.dark ? '#ffffff1c' : '#ffffffd9' }, busy && styles.disabled]}
                onPress={testLogin ?? (() => { auth?.clearError(); openPassword?.(); })}>
                <SymbolView name={{ ios: 'key', android: 'key' }} size={19} tintColor={air.blue} />
                <Words beside={124} page={SKY_PAGE} style={[styles.link, { color: air.blue }]}>{t("Use password")}</Words>
              </Touch>
            )}
            {canRegister && openRegistration && (
              <Touch accessibilityRole="button" accessibilityLabel={t("Create account")} testID="sign-in-register"
                disabled={busy} style={[styles.inline, busy && styles.disabled]} onPress={openRegistration}>
                <Text style={[styles.context, { color: air.body }]}>{t("New here?")}{' '}
                  <Text style={{ fontWeight: '600', color: air.blue }}>{t("Create account")}</Text>
                </Text>
              </Touch>
            )}
            {/* Somebody new who signs in with Apple, Google or GitHub gets an account here as well. */}
            {canRegister && !!visible.length && <Policies disabled={busy} />}
            {(showWelcome || openHelp) && (
              <View style={styles.examples}>
                {showWelcome && <Touch accessibilityRole="button" accessibilityLabel={t("Explore examples")} testID="explore-examples"
                  disabled={busy} style={[styles.inline, busy && styles.disabled]} onPress={showWelcome}>
                  <SymbolView name={{ ios: 'play.circle', android: 'play_circle' }} size={18} tintColor={air.blue} />
                  <Words beside={84} page={SKY_PAGE} style={[styles.link, { fontSize: 15, color: air.blue }]}>{t("Explore examples")}</Words>
                </Touch>}
                {openHelp && <Touch accessibilityRole="button" accessibilityLabel={t('Help')} testID="sign-in-help"
                  disabled={busy} style={[styles.inline, busy && styles.disabled]} onPress={openHelp}>
                  <SymbolView name={{ ios: 'questionmark.circle', android: 'help' }} size={18} tintColor={air.blue} />
                  <Words beside={84} page={SKY_PAGE} style={[styles.link, { fontSize: 15, color: air.blue }]}>{t('Help')}</Words>
                </Touch>}
              </View>
            )}
            {backToTest && <Action label={t("Return to test account")} testID="return-test-account"
              secondary disabled={busy} onPress={backToTest} />}
          </>
        )}
        {focused && !testLogin && auth?.status === 'signedOut' && isHosted(auth.environment) && <JourneyChoice />}
      </View>}
    </Page>
  );
}

const styles = StyleSheet.create({
  signIn: { flexGrow: 1 },
  password: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52,
    borderRadius: 32, paddingHorizontal: 18, paddingVertical: 12, marginTop: 6 },
  inline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 44 },
  link: { fontSize: 16, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  examples: { marginTop: 'auto', paddingTop: 12, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 24 },
  disabled: { opacity: .56 },
  promise: { fontSize: 17, lineHeight: 24, textAlign: 'center' },
  actions: { gap: space[12], paddingTop: space[32] },
  registration: { paddingTop: space[20], gap: space[12] },
  title: { marginTop: space[12], textAlign: 'center', fontSize: 28, letterSpacing: -.8, fontWeight: '700' },
  context: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  cue: { fontSize: 15, fontWeight: '500', textAlign: 'center' },
  providers: { flexDirection: 'row', justifyContent: 'center', gap: space[16], flexWrap: 'wrap' },
  target: {
    ...rounded, width: 56, height: 56, overflow: 'hidden', backgroundColor: '#fff',
    justifyContent: 'center', alignItems: 'center',
  },
  outline: { ...StyleSheet.absoluteFill, ...rounded, borderWidth: StyleSheet.hairlineWidth, borderColor: '#747775' },
  apple: { width: 56, height: 56 },
  google: { width: 25, height: 25 },
  github: { width: 35, height: 35 },
});
