import { t } from '../i18n/index.ts';
import { SymbolView } from './Symbol';
import { dimmed, Touch } from './Touch';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import { type ComponentRef, useContext, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { useAuth } from '../auth/useAuth';
import { openSignupPage } from '../onboarding/services';
import { providerAction, testSignInAction } from './registration';
import { recordStep } from '../journey/events';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FlightArt } from './FlightArt';
import { DepartingSky } from './CloudSky';
import { SkyBackdrop } from './SkyBackdrop';
import { Action, buttonShape, ErrorText, rounded, useAir } from './Air';
import { haptic } from './haptics';
import { Policies } from './Policies';
import { Sentence } from './Words';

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
  openExamples?: () => void;
  openHelp?: () => void;
  back?: () => void;
  openRegistration?: () => void;
  onSignIn?: () => void;
  onNativeRegistration?: () => void;
  onBrowserRegistration?: (startedAt: number) => void;
  backToTest?: () => void;
  onPreviewRegistration?: () => void;
};

export function ProviderSignIn({
  auth, openExamples, openHelp, back, onTestSignIn, backToTest, openPassword, openPreview, registration, openRegistration, onSignIn, onNativeRegistration, onBrowserRegistration, onPreviewRegistration,
}: Props) {
  const air = useAir();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const navigation = useNavigation();
  const focused = useIsFocused();
  const departure = useContext(DepartingSky);
  const flight = useRef<ComponentRef<typeof View>>(null);
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const testLogin = auth?.signInDevelopment ?? (__DEV__ ? testSignInAction(require('./testMode').testMode, auth, onTestSignIn) : null);
  const busy = opening || auth?.status === 'submitting';
  const canRegister = !!testLogin || auth?.methods?.signup === true;
  const closed = registration && auth?.methods && !canRegister;
  const visible = testLogin ? providers : providers.filter(({ id }) => !closed && auth?.methods?.[id]);
  const loading = !testLogin && auth?.methods === undefined;
  const unavailable = !testLogin && auth && !loading && !closed && !visible.length && !auth.methods?.email;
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

  const other = registration ? onSignIn : canRegister && openRegistration;
  const email = testLogin || (auth?.methods?.email && (registration ? canRegister : openPassword));
  const emailTitle = registration ? t('Sign up with email') : t('Sign in with password');
  const padding = Math.max(insets.left, insets.right, Math.round(width * .068), (width - 430) / 2);
  const compact = height - insets.top - insets.bottom < 610 || fontScale > 1.4;
  const skyInk = air.dark ? '#eff5ff' : '#112847';
  const overlap = 56;
  return <ScrollView style={{ backgroundColor: air.paper }} contentInsetAdjustmentBehavior="never"
    contentContainerStyle={{ flexGrow: 1 }} alwaysBounceVertical={false}>
    <View style={{ flexGrow: 1, paddingTop: insets.top, paddingBottom: overlap, overflow: 'hidden' }}>
      <SkyBackdrop />
      <View style={[styles.nav, { paddingLeft: back ? insets.left + 8 : padding, paddingRight: insets.right + 13 }]}>
        {back && <Touch testID="account-back" accessibilityRole="button" accessibilityLabel={t('Back')}
          style={styles.icon} disabled={busy} onPress={back}>
          <SymbolView name={{ ios: 'chevron.left', android: 'arrow_back' }} size={23} tintColor={skyInk} />
        </Touch>}
        {openExamples && <Touch accessibilityRole="button" accessibilityLabel={t('Explore examples')} testID="explore-examples"
          disabled={busy} style={[styles.inline, busy && dimmed]} onPress={openExamples}>
          <SymbolView name={{ ios: 'play.circle', android: 'play_circle' }} size={19} tintColor={skyInk} />
          <Text style={[styles.link, { color: skyInk, fontSize: 14 }]}>{t('Examples')}</Text>
        </Touch>}
        {openHelp && <Touch accessibilityRole="button" accessibilityLabel={t('Help and settings')} testID="sign-in-help"
          disabled={busy} style={[styles.icon, { marginLeft: 'auto' }, busy && dimmed]} onPress={openHelp}>
          <SymbolView name={{ ios: 'questionmark.circle', android: 'help' }} size={22} tintColor={skyInk} />
        </Touch>}
      </View>
      <View style={{ flexGrow: 1, justifyContent: 'center', paddingTop: compact ? 6 : 16, paddingBottom: compact ? 12 : 34 }}>
        <FlightArt flightRef={flight} width={Math.min(width, compact ? 255 : 490)} compact={compact} registration={registration} />
        {!testLogin && auth?.environment !== 'production' && <Text style={[styles.note, { color: skyInk }]}>
          {!auth ? t('Preview only · No account changes') : auth.environment === 'unconfigured'
            ? t('You can’t sign in with this version of the app.') : t('MCPEmails · Staging')}
        </Text>}
      </View>
    </View>
    <View style={[styles.panel, { backgroundColor: air.paper, paddingHorizontal: padding, marginTop: -overlap,
      paddingBottom: insets.bottom + (compact ? 16 : 26), shadowOpacity: air.dark ? .26 : .1 }]}>
      <View style={styles.heading}>
        <Text accessibilityRole="header" style={[styles.title, { color: air.ink, fontSize: Math.max(24, Math.min(width * .076, 28)) }]}>
          {registration ? t('Create account') : t('Sign in')}</Text>
        {other && <Touch accessibilityRole="button" testID={registration ? 'register-sign-in' : 'sign-in-register'}
          disabled={busy} style={[styles.inline, busy && dimmed]} onPress={() => { auth?.clearError(); other(); }}>
          <Text style={[styles.link, { fontSize: 14, color: air.blue }]}>{registration ? t('Sign in') : t('Create account')}</Text>
        </Touch>}
      </View>
      {!auth && !testLogin ? <>
        <Sentence style={[styles.note, { color: air.body }]}>{t('This preview uses sample data.')}</Sentence>
        {onPreviewRegistration && <Action label={t('Try sample setup')} testID="register-preview" onPress={onPreviewRegistration} />}
      </> : <>
        {loading && <ActivityIndicator accessibilityLabel={t('Checking sign-in methods')} color={air.blue} />}
        {closed && <Sentence accessibilityLiveRegion="polite" style={[styles.note, { color: air.body }]}>
          {t('You can’t create an account right now. You can still sign in.')}</Sentence>}
        {unavailable && <>
          {focused && <ErrorText id="auth-notice" message={t('Couldn’t load the sign-in options. Check your connection and try again.')} />}
          <Action label={t('Try again')} testID="retry-provider-options" onPress={auth.retryMethods} />
        </>}
        {!!visible.length && <View style={styles.providers}>
          {visible.map(({ id, image, name }) => {
            const start = testLogin ?? providerAction(auth, id);
            const pending = auth?.submittingMethod === id;
            return <Touch key={id} accessibilityRole="button" testID={`${id}-sign-in`}
              accessibilityLabel={pending ? t('Continuing with {name}…', { name }) :
                registration ? t('Continue with {name}', { name }) : t('Sign in with {name}', { name })}
              accessibilityHint={t('Connecting an inbox is a separate step.')}
              accessibilityState={{ busy: pending, disabled: busy || !start }} disabled={busy || !start}
              style={styles.target} onPress={() => {
                // Capture the scrolled position before the provider sheet opens.
                if (departure && flight.current) {
                  const { x, y, width, height } = flight.current.getBoundingClientRect();
                  departure.current = width > 0 && height > 0
                    ? { height, inset: false, provider: { x, y, width, registration: !!registration } } : null;
                }
                if (registration && !testLogin) recordStep('register');
                setFailed(false);
                void start?.();
              }}>
              {pending ? <ActivityIndicator color="#2547e5" />
                : <Image accessible={false} source={image} resizeMode="contain" style={styles[id]} />}
            </Touch>;
          })}
        </View>}
        {focused && !unavailable && !busy && !loading && <ErrorText id="auth-notice"
          message={failed ? t('Couldn’t open your browser. Try again.') : auth?.error} />}
        {!!email && <Touch accessibilityRole="button" testID={registration ? 'register-email' : 'password-sign-in'}
          accessibilityLabel={emailTitle} accessibilityState={{ busy: opening, disabled: busy }}
          accessibilityHint={registration && !testLogin && !nativeEmail
            ? t('Create your account in the browser, confirm your email if asked, then sign in here.') : undefined}
          disabled={busy} style={[styles.password, { backgroundColor: air.ink }, busy && dimmed]}
          onPress={testLogin ?? (registration ? registerByEmail : () => { auth?.clearError(); openPassword?.(); })}>
          {opening ? <ActivityIndicator color={air.paper} /> :
            <SymbolView name={{ ios: 'envelope', android: 'mail' }} size={19} tintColor={air.paper} />}
          <Text style={[styles.email, { color: air.paper }]}>{emailTitle}</Text>
        </Touch>}
        {canRegister && !unavailable && (registration || !!visible.length) && <Policies compact disabled={busy} />}
        {!registration && backToTest && <Action label={t('Return to test account')} testID="return-test-account"
          secondary disabled={busy} onPress={backToTest} />}
        {!testLogin && !busy && openPreview && <Touch testID="preview-entry" accessibilityRole="button" onPress={openPreview} style={styles.inline}>
          <Text style={[styles.link, { color: air.blue }]}>{t('Preview with sample data')}</Text>
        </Touch>}
      </>}
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  nav: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 6 },
  icon: { alignItems: 'center', justifyContent: 'center', minWidth: 44, minHeight: 44 },
  inline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 44, flexShrink: 1 },
  link: { fontSize: 15, fontWeight: '600', flexShrink: 1, letterSpacing: -.2 },
  note: { fontSize: 14, textAlign: 'center', paddingBottom: 10, paddingHorizontal: 16 },
  panel: { ...rounded, borderRadius: 0, borderTopLeftRadius: 36, borderTopRightRadius: 36, paddingTop: 23,
    shadowColor: '#192140', shadowOffset: { width: 0, height: -8 }, shadowRadius: 30, gap: 16 },
  heading: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', columnGap: 10 },
  title: { fontWeight: '700', letterSpacing: -1 },
  providers: { flexDirection: 'row', gap: 12, marginTop: 3 },
  target: { ...rounded, borderRadius: 16, flex: 1, height: 56, justifyContent: 'center', alignItems: 'center',
    borderWidth: 1, borderColor: '#17234130', backgroundColor: '#fff',
    shadowColor: '#192140', shadowOffset: { width: 0, height: 3 }, shadowRadius: 8, shadowOpacity: .05 },
  apple: { width: 50, height: 50 },
  google: { width: 24, height: 24 },
  github: { width: 32, height: 32 },
  password: { ...buttonShape, ...rounded, borderRadius: 17, gap: 8 },
  email: { fontSize: 16, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
});
