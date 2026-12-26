import { t } from '../i18n/index.ts';
import { isHosted } from './deployment.ts';
import { wipeFiles } from '../files/folder';
import { bindApprovalSession, disconnectPush, pushSessionEnded } from '../notifications/useApprovalPush';
import { forgetWebsites } from '../onboarding/browser';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, NativeModules, Platform } from 'react-native';
import * as Apple from 'expo-apple-authentication';
import * as SecureStore from 'expo-secure-store';
import * as Local from 'expo-local-authentication';
import { fetch as nativeFetch } from 'expo/fetch';
import { hosted, prepareAccount } from './accountTransport';
import type { Options } from './fixtureClient';
import { createSession, type Provider } from './session';
import { attentionReader, environment, apple, signInMethods, oauth, staging, storageKey as key } from './providers';
import { kept, known, passing } from '../storage/kept';

const developmentTools: typeof import('./development') | null = __DEV__ ? require('./development') : null;
const regular = createSession(developmentTools && environment === 'fixture' ? developmentTools.localAuth : staging, {
  async load() {
    if (environment === 'unconfigured') throw new Error('Authentication requires a configured build');
    const value = await SecureStore.getItemAsync(key);
    if (value === null) {
      // Also at a start without an account. The app may have been closed right after signing out, and versions before
      // 0.3.0 left the websites signed in.
      forgetWebsites();
      return null;
    }
    const saved = JSON.parse(value);
    if (typeof saved.id !== 'string' || typeof saved.refresh !== 'string' || typeof saved.lock !== 'boolean') {
      throw new Error('Invalid local session');
    }
    return saved;
  },
  save: saved => SecureStore.setItemAsync(key, JSON.stringify(saved), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  }),
  // Every end of a session comes through here, whoever ended it.
  async remove() {
    const cleaned = pushSessionEnded();
    wipeFiles();
    forgetWebsites();
    await SecureStore.deleteItemAsync(key);
    await cleaned;
  },
  verify,
  known: id => known(environment, id),
}, attentionReader);

async function verify() {
  try {
    const result = await Local.authenticateAsync({
      promptMessage: t('Unlock MCPEmails'),
      disableDeviceFallback: false,
      biometricsSecurityLevel: 'strong',
    });
    return result.success;
  } catch {
    return false;
  }
}

const loopback = !!developmentTools?.loopbackBundle(NativeModules.SourceCode?.getConstants?.().scriptURL ?? NativeModules.SourceCode?.scriptURL);
export const developmentAvailable = __DEV__ && !!developmentTools?.canUseFixture(__DEV__, process.env.EXPO_PUBLIC_AUTH_ENV, Platform.OS)
  && process.env.EXPO_PUBLIC_STAGING_PROJECT_REF === 'eustaging'
  && process.env.EXPO_PUBLIC_SUPABASE_URL === 'https://staging.mcpemails.com'
  && (loopback || process.env.EXPO_PUBLIC_PAIRED_FIXTURE === 'enabled');
export const automaticOnLaunch = developmentAvailable && loopback;
if (developmentAvailable && !loopback && process.env.EXPO_PUBLIC_TEST_SIGN_IN !== "disabled") developmentTools?.prepareDevice(nativeFetch);
const development = developmentAvailable && developmentTools
  ? developmentTools.developmentLogin(nativeFetch, verify, process.env.EXPO_PUBLIC_PAIRED_FIXTURE === 'enabled' ? developmentTools.pairedLogin : undefined) : null;

function regularRequest<T>(path: string, options?: Options) {
  return regular.account((id, token, current) => hosted<T>(nativeFetch, id, token, current, path, options,
    () => { void regular.signOut(undefined, () => disconnectPush(null)); }), options?.decidedBy);
}

type Biometric = 'Face ID' | 'Touch ID' | 'Biometrics' | null;
async function detect(): Promise<Biometric> {
  if (await Local.getEnrolledLevelAsync() < Local.SecurityLevel.BIOMETRIC_STRONG) return null;
  if (Platform.OS !== 'ios') return 'Biometrics';
  const types = await Local.supportedAuthenticationTypesAsync();
  return types.includes(Local.AuthenticationType.FACIAL_RECOGNITION) ? 'Face ID' : 'Touch ID';
}

export function useAuth(mode: 'automatic' | 'buttons' | 'regular' = 'regular') {
  const local = mode === 'regular' ? null : development;
  const session = local?.controller ?? regular;
  const { signIn, signUp, retry, unlock, signOut, setLockEnabled, clearError } = session;
  const endSession = useCallback(() => local || !isHosted(environment) ? signOut() : signOut((userId, access) =>
      disconnectPush(userId, (path, options) => {
        if (path !== '/devices' || options?.method !== 'DELETE') throw Error('Invalid cleanup request');
        return hosted(nativeFetch, userId, access, () => true, path, options);
      }), () => disconnectPush(null)), [local, signOut]);
  useEffect(() => {
    if (local || Platform.OS !== 'ios' || !isHosted(environment)) return;
    const subscription = Apple.addRevokeListener(() => {
      void session.appleRevoked(endSession);
    });
    return () => subscription.remove();
  }, [session, local, endSession]);
  const state = useSyncExternalStore(session.subscribe, session.snapshot);
  useEffect(() => bindApprovalSession(session, local?.request ?? regularRequest,
    local?.publishApproval ?? regular.publishApproval), [session, local]);
  const [biometric, setBiometric] = useState<Biometric>(null);
  useEffect(() => {
    const check = () => { void detect().then(setBiometric, () => setBiometric(null)); };
    check();
    let mounted = false;
    // iOS may also start the app for a push that only carries the count, with nobody looking and often on a locked
    // phone. The sign-in can't be read then, and must not be renewed: the app can be stopped halfway.
    const mount = () => {
      if (mounted || Platform.OS === 'ios' && AppState.currentState === 'background') return;
      mounted = true;
      // Button mode waits for interactive authentication, never an implicit restore.
      void session.mount(Date.now(), AppState.currentState === 'active', mode !== 'buttons', performance.now());
    };
    const sub = AppState.addEventListener('change', next => {
      if (next === 'background') session.background(Date.now(), performance.now());
      if (next === 'active') {
        check();
        void session.foreground(Date.now(), performance.now());
      }
      mount();
    });
    mount();
    const timer = setInterval(() => void session.checkExpiry(Date.now()), 30_000);
    return () => {
      sub.remove();
      clearInterval(timer);
    };
  }, [session, mode]);
  const [methods, setMethods] = useState<Awaited<ReturnType<typeof signInMethods>> | null>();
  const [attempt, retryMethods] = useState(0);
  useEffect(() => {
    if (!local && isHosted(environment) && ['restoring', 'submitting', 'unlocking'].includes(state.status))
      void prepareAccount(nativeFetch);
  }, [local, state.status]);
  const needsMethods = state.status === 'signedOut' || state.status === 'signingOut';
  useEffect(() => {
    if (local || !needsMethods || !isHosted(environment)) return;
    // Do not present methods remembered from the previous login while this
    // public, credential-free capability request is still in flight.
    if (session.snapshot().status === 'signingOut') setMethods(undefined);
    let generation = 0;
    function refresh() {
      const ticket = ++generation;
      const current = () => ticket === generation && ['signedOut', 'signingOut'].includes(session.snapshot().status);
      void signInMethods().then(
        available => { if (current()) setMethods(available); },
        () => { if (current()) setMethods(null); },
      );
    }
    const subscription = AppState.addEventListener('change', next => {
      if (next === 'active') refresh();
    });
    // iOS can still report inactive while the system auth sheet dismisses.
    refresh();
    return () => { generation++; subscription.remove(); };
  }, [needsMethods, local, session, attempt]);

  async function providerLogin(provider: Provider) {
    if (!isHosted(environment) || !methods?.[provider]) return;
    await session.signInWithProvider(provider, provider === 'apple' ? apple : () => oauth(provider));
  }
  return {
    ...state, error: state.error ? t(state.error) : state.error, environment, automatic: !!local,
    setVerifyDecisions: session.setVerifyDecisions,
    /** What this person has on the phone. */
    kept: local ? passing : kept,
    request: local?.request ?? regularRequest, methods, biometric: biometric === 'Biometrics' ? t('fingerprint or face') : biometric,
    retryMethods() { setMethods(undefined); retryMethods(n => n + 1); },
    signedOut: () => session.snapshot().status === 'signedOut',
    signInDevelopment: local?.controller.signInDevelopment,
    consumeFreshSignIn: session.consumeFreshSignIn,
    attention: session.attention,
    lockForPreview: session.lockForPreview,
    returned: () => void session.foreground(Date.now(), performance.now()),
    signInWithGoogle: () => providerLogin('google'),
    signInWithGitHub: () => providerLogin('github'),
    signInWithApple: () => providerLogin('apple'),
    signIn, signUp, retry, unlock, setLockEnabled, clearError,
    signOut: endSession,
  } as const;
}
