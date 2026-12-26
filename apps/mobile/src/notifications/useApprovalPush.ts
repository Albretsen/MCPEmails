import { production } from '../auth/deployment.ts';
import { fromByteArray } from 'base64-js';
import { requireOptionalNativeModule } from 'expo';
import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytesAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { AppState, Linking, Platform } from 'react-native';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Access } from '../auth/Account';
import { rating } from '../rating/rating';
import type { AppData } from '../settings/contract';
import { createPushController } from './pushController';
import { stillOpen } from './delivered';
import { previewChoice } from './previewChoice';
import { pushConsent } from './pushConsent';
import { sessionRequest, workspaceOptions } from '../settings/workspace';
import { approvalGrants, type GrantStore } from './approvalGrant';
import { createBadge } from './badge';

const native = requireOptionalNativeModule<GrantStore & {
  capabilities?: string[];
  setBadge?(count: number): void;
  keepNotifications?(userId: string, workspaceId: string, open: string[]): void;
  addListener?(event: 'tokenChanged', fn: () => void): { remove(): void };
  registerAsync(): Promise<{ platform: 'ios' | 'android'; token: string }>;
  statusAsync(): Promise<string>;
  unregisterAsync(): Promise<void>;
}>('ReviewResponse');
const shared = requireOptionalNativeModule<{ setPreviewKey?(key: string | null): boolean }>('SharedState');

const direct = (__DEV__ || process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'staging-release')
  && process.env.EXPO_PUBLIC_AUTH_ENV === 'staging'
  && process.env.EXPO_PUBLIC_STAGING_PROJECT_REF === 'eustaging'
  && process.env.EXPO_PUBLIC_SUPABASE_URL === 'https://staging.mcpemails.com';
const managed = (__DEV__ || process.env.EXPO_PUBLIC_MOBILE_PROFILE === 'managed-staging-release')
  && process.env.EXPO_PUBLIC_AUTH_ENV === 'staging'
  && process.env.EXPO_PUBLIC_STAGING_PROJECT_REF === 'wwsstwvvkjfqmuuasecu'
  && process.env.EXPO_PUBLIC_SUPABASE_URL === 'https://wwsstwvvkjfqmuuasecu.supabase.co';
const grants = approvalGrants(
  (production || direct || managed) && Platform.OS === 'ios' ? native : null,
  () => AppState.currentState === 'active',
);
export const bindApprovalSession = grants.bind;
const badge = createBadge(native);

const key = production ? 'mcpemails.production.push.v1' : managed ? 'mcpemails.staging.managed.push.v1' : 'mcpemails.staging.push.v1';
const stored = (item: string) => ({
  digest: (value: string) => digestStringAsync(CryptoDigestAlgorithm.SHA256, value),
  get: () => SecureStore.getItemAsync(item),
  set: (value: string) => SecureStore.setItemAsync(item, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
  remove: () => SecureStore.deleteItemAsync(item),
});
// An older app can't open a sealed subject.
const opens = !!shared?.setPreviewKey && !!native?.capabilities?.includes('preview');
// Only for scripts/preview-push.mjs, which has to know the key. Not in a release.
const testKey = __DEV__ ? process.env.EXPO_PUBLIC_PREVIEW_KEY : undefined;
const controller = createPushController({
  consent: pushConsent(stored(key + '.opt-in')),
  preview: opens ? previewChoice({
    ...stored(key + '.preview'),
    share: value => shared!.setPreviewKey!(value),
    newKey: async () => testKey ||
      fromByteArray(await getRandomBytesAsync(32)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
    uuid: randomUUID,
  }) : undefined,
  native: (production || direct || managed) && native?.registerAsync ? native : null,
  uuid: randomUUID,
  async read() { return SecureStore.getItemAsync(key); },
  async save(value) {
    if (!value) return SecureStore.deleteItemAsync(key);
    await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  },
});

// Handled here, on the web or by someone else: its notification goes too. With notifications off there are none.
function tidy(data?: AppData) {
  if (!data || (controller.snapshot() !== 'on' && !controller.elsewhere())) return;
  try { native?.keepNotifications?.(data.user.id, data.workspaceId, stillOpen(data)); } catch { /* Never worth an error. */ }
}

// fresh is the verified snapshot while the app is in front, never a stale one.
export function useApprovalPush(request: Access['request'], data?: AppData, fresh?: AppData) {
  const latest = useRef(fresh);
  latest.current = fresh;
  const userId = data?.user.id;
  const workspaceId = data?.workspaceId;
  const others = data ? workspaceOptions(data).map(({ id }) => id).filter(id => id !== workspaceId).join() : '';
  useEffect(() => {
    if (!userId || !workspaceId) return;
    const leave = controller.attach(userId, workspaceId, request, others ? others.split(',') : []);
    const stop = controller.subscribe(() => {
      const state = controller.snapshot();
      // The extension checks each alert's own workspace with the server.
      if (state === 'on' || controller.elsewhere()) grants.registered(sessionRequest(request), userId, workspaceId);
      else grants.revoke();
      if (state === 'on') {
        badge.allow(userId, workspaceId);
        if (latest.current) badge.show(latest.current);
      } else {
        // A failed check keeps the last count. Only a settled "no" clears it.
        if (state === 'off' || state === 'denied' || state === 'unavailable') badge.clear();
      }
      tidy(latest.current);
    });
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void controller.refresh();
    });
    const rotated = Platform.OS !== 'android' ? undefined : native?.addListener?.('tokenChanged', () => {
      if (AppState.currentState === 'active') void controller.refresh();
    });
    return () => { sub.remove(); rotated?.remove(); stop(); grants.revoke(); leave(); };
  }, [request, userId, workspaceId, others]);
  useEffect(() => {
    if (!fresh) return;
    badge.show(fresh);
    tidy(fresh);
  }, [fresh]);
}

const enable = () => controller.enable().then(() => {
  if (controller.snapshot() === 'denied') rating.hold();
});
const usePush = <T>(get: () => T) => useSyncExternalStore(controller.subscribe, get);

export function usePushPreference() {
  const state = usePush(controller.snapshot);
  // Someone who goes to the phone's settings from here wants them on.
  const allowing = useRef(false);
  useEffect(() => {
    if (state !== 'off' || !allowing.current) return;
    allowing.current = false;
    void enable();
  }, [state]);
  const allow = () => { allowing.current = true; void Linking.openSettings(); };
  return { state, wants: usePush(controller.wants), elsewhere: usePush(controller.elsewhere), subject: usePush(controller.subject),
    enable, disable: controller.disable, allow, showSubject: controller.showSubject };
}

/** Every end of a session, whoever ended it. Nothing of the account stays on this phone. */
export function pushSessionEnded() {
  grants.revoke();
  badge.clear();
  return controller.sessionEnded();
}

export function disconnectPush(...args: Parameters<typeof controller.signOut>) {
  grants.revoke();
  badge.clear();
  return controller.signOut(...args);
}
