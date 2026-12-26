import { t } from '../i18n/index.ts';
import { production, scheme } from '../auth/deployment.ts';
import { requireOptionalNativeModule } from 'expo';
import type { SettingsSafari } from './services';
import { forget } from './websites.ts';
import { AppState, Linking, Platform } from 'react-native';
import { showAlert } from '../ui/alert';
import * as Browser from 'expo-web-browser';
import * as Crypto from 'expo-crypto';
import { fromByteArray } from 'base64-js';

// undefined keeps Android on its existing system auth flow. If the native
// delegate is unavailable, use a normal browser with account verification.
const native = Platform.OS === 'ios' ? requireOptionalNativeModule<SettingsSafari>('AirPreview') : null;
export const safari = Platform.OS !== 'ios' ? undefined :
  (production || process.env.EXPO_PUBLIC_STAGING_PROJECT_REF === 'wwsstwvvkjfqmuuasecu') && native?.openSettingsAsync ? native : null;

// Keep native imports static. Importing the whole React Native namespace
// dynamically can evaluate unrelated TurboModule getters on first tap.
export async function nonce() {
  return fromByteArray(await Crypto.getRandomBytesAsync(32))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Wait until the system auth sheet has dismissed and the app is interactive
// before presenting a second view controller or issuing a session request.
async function foreground() {
  const deadline = Date.now() + 3000;
  do {
    await new Promise(resolve => setTimeout(resolve, 100));
    if (AppState.currentState === 'active') return;
  } while (Date.now() < deadline);
  throw Error('Browser unavailable');
}

export async function present(url: string, kind: 'pair' | 'paired' | 'browser' | 'external') {
  await foreground();
  if (kind === 'external') {
    await Linking.openURL(url);
    return;
  }
  if (kind === 'browser') {
    const result = await Browser.openBrowserAsync(url, { showTitle: true });
    if (result.type === 'locked') throw Error('Browser unavailable');
    return;
  }
  const result = await Browser.openAuthSessionAsync(url,
    kind === 'pair' ? scheme + '://browser/paired' : scheme + '://browser/complete',
    { preferEphemeralSession: false, showTitle: true });
  if (result.type !== 'success') return;
  await foreground();
  return result.url;
}

function inFront() {
  if (AppState.currentState === 'active') return Promise.resolve();
  return new Promise<void>(resolve => {
    const subscription = AppState.addEventListener('change', next => {
      if (next !== 'active') return;
      subscription.remove();
      resolve();
    });
  });
}

/** Pages shown in the app have cookies of their own, apart from Safari. Whoever signs in next would be in this person's
 * account on every website they used here. On Android it is the person's own browser, and nothing to clear. */
export function forgetWebsites() {
  if (!native?.forgetWebsitesAsync) return;
  void forget({ front: inFront, close: Browser.dismissBrowser, clear: () => native.forgetWebsitesAsync!() });
}

// A return link has no authority to open a task on its own. It may only
// offer a fresh, independently authenticated launch to the current screen.
export function watchRecovery(matches: (url: string) => boolean, signal: AbortSignal,
  current: () => boolean, retry: () => void, close?: () => void) {
  let handled = false;
  const subscription = Linking.addEventListener('url', event => receive(event.url));
  const timeout = setTimeout(dispose, 10 * 60_000);
  signal.addEventListener('abort', dispose);
  function dispose() {
    clearTimeout(timeout);
    signal.removeEventListener('abort', dispose);
    subscription.remove();
  }
  function receive(url: string) {
    if (handled || !matches(url) || !current()) return;
    handled = true;
    dispose();
    close?.();
    // Wait for the browser to finish dismissing before presenting an alert.
    setTimeout(() => {
      void foreground().then(() => {
        if (!current()) return;
        showAlert(t('Open a fresh link?'), t('Use the same MCPEmails account and workspace in your browser and the app.'), [
          { text: t('Cancel'), style: 'cancel' },
          { text: t('Try again'), onPress: () => { if (current()) retry(); } },
        ]);
      }).catch(() => {});
    }, 500);
  }
  return { dispose, receive };
}
