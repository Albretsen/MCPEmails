import { t } from '../i18n/index.ts';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as SecureStore from 'expo-secure-store';
import { useEffect, useRef, useState } from 'react';
import { selectGoal, recordStep } from '../journey/events';
import type { useAuth } from '../auth/useAuth';
import type { Scenario } from '../firstRun/scenarios';
import { useReducedMotion } from '../ui/Motion';
import { Demo } from '../firstRun/Demo';
import { Welcome } from '../firstRun/Welcome';
import { UndoCard } from '../attention/DecisionToast';
import { useAttention } from '../attention/theme';
import { haptic } from '../ui/haptics';
import { Help } from '../help/Help';
import { useAir } from '../ui/Air';
import { Credentials } from '../ui/Credentials';
import { BarButton, pageLayout, pageOptions } from '../ui/Header';
import { ProviderSignIn } from '../ui/ProviderSignIn';
import { ResetPassword } from '../ui/ResetPassword';
import { bottomPage, createEntryStore, entryReady, firstScreen, signInTransition, type Entry, type Intent } from './entry';

type Routes = {
  Welcome: undefined;
  Demo: undefined;
  Example: { id: Scenario['id'] };
  Review: undefined;
  Result: { decision: 'approved' | 'rejected' };
  Register: undefined;
  SignIn: undefined;
  Help: { article: string } | undefined;
  Credentials: { registration: true; signupStartedAt?: never } | { registration?: never; signupStartedAt: number } | undefined;
  Reset: { email: string };
};
const Stack = createNativeStackNavigator<Routes>();
// Of any of the pages.
type Navigation = Omit<NativeStackNavigationProp<Routes>, 'setParams'>;

export const entryStore = createEntryStore({
  get: key => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  }),
});

type Props = {
  onReady?: () => void;
  realEntry?: Intent;
  backToTest?: () => void;
  onTestSignIn?: () => void;
} & (
  | { auth: ReturnType<typeof useAuth>; openPreview?: () => void;
      onExit?: never; onSample?: never }
  | { auth: null; onExit?: () => void; onSample: () => void;
      openPreview?: never });

export function FirstRun({ onReady, auth, openPreview, onExit, onSample, onTestSignIn, realEntry, backToTest }: Props) {
  const air = useAir();
  const { page, sky } = useAttention();
  const reduced = useReducedMotion();
  const theme = air.dark ? DarkTheme : DefaultTheme;
  const environment = auth?.environment;
  const staging = environment !== 'fixture';
  const busy = auth?.status === 'submitting';
  const realSession = auth && staging && !auth.automatic;
  const signup = !staging || !auth || auth.automatic || auth.methods?.signup === true;
  const [entry, setEntry] = useState<Entry | null>(auth && !realEntry ? null : 'Welcome');
  useEffect(() => {
    if (!environment || realEntry) return;
    let active = true;
    function start(value: Entry) {
      if (!active) return;
      active = false;
      setEntry(value);
    }
    const timeout = setTimeout(() => start('SignIn'), 1500);
    void entryStore.read(environment).then(value => { clearTimeout(timeout); start(value); });
    return () => { active = false; clearTimeout(timeout); };
  }, [environment, realEntry]);
  const [mounted, setMounted] = useState(false);
  const ready = entryReady(mounted, entry, realEntry, auth);
  useEffect(() => {
    if (ready) onReady?.();
  }, [ready, onReady]);
  // Felt once, whichever way it was tried. What went through is felt when the account opens.
  const failed = auth?.status === 'signedOut' && !!auth.error;
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current && failed) haptic.error();
    tried.current = busy;
  }, [busy, failed]);
  // The address a new password was asked for. Kept for the form, and never stored.
  const [resetFor, setResetFor] = useState<string>();
  if (!entry) return null;

  function signIn(navigation: NativeStackNavigationProp<Routes>) {
    if (!navigation.isFocused() || busy) return;
    auth?.clearError();
    const transition = signInTransition(navigation.getState().routes.map(route => route.name));
    if (transition === 'pop') navigation.popTo('SignIn');
    else if (transition === 'replace') navigation.replace('SignIn');
    else navigation.navigate('SignIn');
  }
  function register(navigation: Navigation) {
    if (!navigation.isFocused() || busy) return;
    auth?.clearError();
    if (navigation.getState().routes.some(route => route.name === 'Register')) navigation.popTo('Register');
    else navigation.navigate('Register');
  }

  function demo(navigation: NativeStackNavigationProp<Routes>) {
    return {
      onChoose: (id: Scenario['id']) => {
        if (realSession) selectGoal(id);
        navigation.navigate('Example', { id });
      },
      onReview: () => navigation.navigate('Review'),
      onDecision: (decision: Routes['Result']['decision']) => {
        if (!navigation.isFocused()) return;
        if (realSession) recordStep('sample');
        // Back from the receipt must not reopen a decided request. Undo does.
        navigation.reset({ index: 2, routes: [
          { name: 'Welcome' }, { name: 'Demo' }, { name: 'Result', params: { decision } },
        ] });
      },
      onAgain: () => navigation.reset({ index: 3, routes: [
        { name: 'Welcome' }, { name: 'Demo' }, { name: 'Example', params: { id: 'reply' } }, { name: 'Review' },
      ] }),
      onRegister: () => register(navigation),
      onSignIn: () => signIn(navigation),
    };
  }
  const example = (navigation: Navigation) => ({
    headerStyle: { backgroundColor: sky },
    headerRight: () => <BarButton id="demo-skip" label={t('Sign up')} hint={t('Go to account creation')} press={() => register(navigation)} />,
  });

  return (
    <NavigationContainer onReady={() => setMounted(true)} theme={{ ...theme, colors: { ...theme.colors, background: air.paper } }}>
      <Stack.Navigator initialRouteName={firstScreen(entry, realEntry)} screenLayout={pageLayout}
        screenOptions={{ ...pageOptions(air, reduced), gestureEnabled: !busy, headerBackVisible: !busy, title: '' }}>
        <Stack.Screen name="Welcome" options={{ headerShown: false }}>
          {({ navigation }) => <Welcome onExit={onExit} onRegister={() => register(navigation)} onStart={() => navigation.navigate('Demo')}
            onSignIn={() => signIn(navigation)} />}
        </Stack.Screen>
        <Stack.Screen name="Demo" options={({ navigation }) => example(navigation)}>
          {({ navigation }) => <Demo {...demo(navigation)} />}
        </Stack.Screen>
        <Stack.Screen name="Example" options={({ navigation }) => example(navigation)}
          listeners={({ route }) => ({
            focus: () => { if (realSession && route.params.id !== 'reply') recordStep('sample'); },
          })}>
          {({ navigation, route }) => <Demo {...demo(navigation)} choiceId={route.params.id} />}
        </Stack.Screen>
        <Stack.Screen name="Review" options={{ title: t('Practice'), headerStyle: { backgroundColor: page } }}>
          {({ navigation }) => <Demo {...demo(navigation)} review />}
        </Stack.Screen>
        <Stack.Screen name="Result" options={{ headerTransparent: true }}>
          {({ navigation, route }) => <>
            <Demo {...demo(navigation)} decision={route.params.decision} />
            <UndoCard />
          </>}
        </Stack.Screen>
        <Stack.Screen name="Register" options={{ headerTransparent: true }}
          listeners={{
            focus: () => { if (realSession) recordStep('register'); },
            beforeRemove: () => auth?.clearError(),
          }}>
          {({ navigation }) => staging ? (
            <ProviderSignIn auth={auth} onTestSignIn={onTestSignIn} registration
              onNativeRegistration={() => navigation.navigate('Credentials', { registration: true })}
              openPreview={realEntry ? openPreview : undefined} onSignIn={() => signIn(navigation)}
              onBrowserRegistration={signupStartedAt => { setResetFor(undefined); navigation.navigate('Credentials', { signupStartedAt }); }} onPreviewRegistration={onSample}
              openPassword={() => navigation.navigate('Credentials')} />
          ) : (
            <Credentials auth={auth} registration onSignIn={() => signIn(navigation)} />
          )}
        </Stack.Screen>
        <Stack.Screen name="SignIn" options={({ navigation, route }) => ({
          headerShown: !bottomPage(navigation.getState().routes, route.key), headerTransparent: true,
        })} listeners={{ beforeRemove: () => auth?.clearError() }}>
          {({ navigation, route }) => staging ? (
            <ProviderSignIn auth={auth} onTestSignIn={onTestSignIn} backToTest={backToTest} openHelp={() => navigation.navigate('Help')}
              showWelcome={realSession && bottomPage(navigation.getState().routes, route.key) ? () => navigation.replace('Welcome') : undefined}
              openPreview={openPreview} openRegistration={signup ? () => register(navigation) : undefined}
              openPassword={() => navigation.navigate('Credentials')} onPreviewRegistration={onSample} />
          ) : (
            <Credentials auth={auth} openPreview={openPreview} openRegistration={signup ? () => register(navigation) : undefined} />
          )}
        </Stack.Screen>
        <Stack.Screen name="Help" options={{ title: t('Help'), headerStyle: { backgroundColor: page } }}>
          {({ navigation, route }) => <Help signedOut article={route.params?.article}
            open={article => navigation.push('Help', { article })} />}
        </Stack.Screen>
        <Stack.Screen name="Credentials" options={({ route }) => ({
          title: route.params?.registration ? t('Create account') : t('Sign in with password'),
          headerStyle: { backgroundColor: air.dark ? '#13284e' : '#75c3ff' },
          // Leaving has to take a moment, so a password is out of its field before the page is gone.
          animation: reduced ? 'fade' : 'default',
        })} listeners={{ beforeRemove: () => auth?.clearError() }}>
          {({ navigation, route }) => <Credentials auth={auth} registration={route.params?.registration} signupStartedAt={route.params?.signupStartedAt}
            resetFor={route.params?.registration ? undefined : resetFor} openReset={email => navigation.navigate('Reset', { email })}
            onSignIn={() => signIn(navigation)} openRegistration={signup ? () => register(navigation) : undefined} />}
        </Stack.Screen>
        <Stack.Screen name="Reset" options={{ title: t('Reset password'), headerStyle: { backgroundColor: air.dark ? '#13284e' : '#75c3ff' } }}>
          {({ navigation, route }) => auth && <ResetPassword auth={auth} address={route.params.email} onOpen={setResetFor}
            onDone={() => { if (navigation.isFocused()) navigation.goBack(); }} />}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
}
