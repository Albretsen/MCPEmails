import { isHosted, production, productionProject } from './deployment.ts';
import { readerEnabled, readSummary, type ReadSummary } from '../attention/account';
import * as Apple from 'expo-apple-authentication';
import { Platform } from 'react-native';
import { appleSignIn } from './apple';
import * as Browser from 'expo-web-browser';
import * as Crypto from 'expo-crypto';
import { fetch as nativeFetch } from 'expo/fetch';
import { fromByteArray } from 'base64-js';
import { AuthError } from './api';
import { assertPinnedProject, callback, oauthUrl, stagingAuth } from './staging';

const mode = process.env.EXPO_PUBLIC_AUTH_ENV;
const project = process.env.EXPO_PUBLIC_STAGING_PROJECT_REF;
const origin = process.env.EXPO_PUBLIC_SUPABASE_URL;
// assertPinnedProject independently verifies the managed project hash before
// every network request and before opening any provider session.
const stagingRelease = process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'staging-release'
  ? project === 'eustaging' && origin === 'https://staging.mcpemails.com'
  : process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'managed-staging-release' && !!project && /^[a-z]{20}$/.test(project)
    && origin === 'https://' + project + '.supabase.co';
export const environment = production ? 'production' : productionProject ? 'unconfigured'
  : __DEV__ && mode === 'fixture' ? 'fixture'
  : mode === 'staging' && (__DEV__ || stagingRelease) ? 'staging' : 'unconfigured';
const config = isHosted(environment) ? {
  project: production ? productionProject : project,
  url: process.env.EXPO_PUBLIC_SUPABASE_URL,
  key: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
} : {};

export const storageKey = environment === 'fixture'
  ? 'mcpemails.local.session.v1'
  : production ? 'mcpemails.production.session.v1' : 'mcpemails.staging.' + (config.project ?? 'unconfigured') + '.session.v1';

function verifyProject() {
  return assertPinnedProject(config.project, value =>
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value));
}

// The staging reader probes route availability before using a session.
export const attentionReader: ReadSummary | undefined =
  readerEnabled(__DEV__, process.env.EXPO_PUBLIC_AUTH_ENV, process.env.EXPO_PUBLIC_MOBILE_ATTENTION)
    ? async (id, token, signal, isCurrent) => {
        await verifyProject();
        return readSummary(nativeFetch, id, token, signal, isCurrent);
      }
    : undefined;

export const staging = stagingAuth(config, async (url, options) => {
  await verifyProject();
  return nativeFetch(url, options);
});

function base64url(value: string) {
  return value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function random() {
  return base64url(fromByteArray(await Crypto.getRandomBytesAsync(32)));
}

export async function signInMethods() {
  await verifyProject();
  const methods = await staging.methods();
  return {
    ...methods,
    apple: methods.apple && Platform.OS === 'ios' && await Apple.isAvailableAsync().catch(() => false),
  };
}

export async function appleAvailable() {
  return isHosted(environment) && Platform.OS === 'ios' && await Apple.isAvailableAsync()
    && await staging.appleEnabled();
}

export function apple(exchanging: () => void) {
  return appleSignIn({
    enabled: appleAvailable,
    random,
    digest: nonce => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce, {
      encoding: Crypto.CryptoEncoding.HEX,
    }),
    authorize: options => Apple.signInAsync({
      ...options,
      requestedScopes: [Apple.AppleAuthenticationScope.EMAIL],
    }),
    exchange(token, nonce, subject) {
      exchanging();
      return staging.exchangeApple(token, nonce, subject);
    },
  });
}

export async function oauth(provider: 'google' | 'github', exchanging: () => void) {
  // One verifier per attempt. It never leaves memory except for the TLS code
  // exchange. A cold start or unsolicited deep link cannot resume an attempt.
  await verifyProject();
  const verifier = await random();
  const challenge = base64url(await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 },
  ));
  const result = await Browser.openAuthSessionAsync(oauthUrl(config, provider, challenge), callback, {
    preferEphemeralSession: true,
  });
  if (result.type === 'cancel' || result.type === 'dismiss') return null;
  if (result.type !== 'success') throw new AuthError('Couldn’t sign in. Try again.');
  exchanging();
  return staging.exchange(provider, result.url, verifier);
}
