import { production } from '../auth/deployment.ts';
import { requireOptionalNativeModule } from 'expo';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Access } from '../auth/Account';
import { rating } from '../rating/rating';
import type { AppData } from '../settings/contract';
import { createPushController } from './pushController';
import { pushConsent } from './pushConsent';
import { sessionRequest, workspaceOptions } from '../settings/workspace';
import { approvalGrants, type GrantStore } from './approvalGrant';
import { createBadge } from './badge';

const native = requireOptionalNativeModule<GrantStore & {
  capabilities?: string[];
  setBadge?(count: number): void;
  addListener?(event: 'tokenChanged', fn: () => void): { remove(): void };
  registerAsync(): Promise<{ platform: 'ios' | 'android'; token: string }>;
  statusAsync(): Promise<string>;
  unregisterAsync(): Promise<void>;
}>('ReviewResponse');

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
const preference = key + '.opt-in';
const controller = createPushController({
  consent: pushConsent({
    digest: value => digestStringAsync(CryptoDigestAlgorithm.SHA256, value),
    get: () => SecureStore.getItemAsync(preference),
    set: value => SecureStore.setItemAsync(preference, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY }),
    remove: () => SecureStore.deleteItemAsync(preference),
  }),
  native: (production || direct || managed) && native?.registerAsync ? native : null,
  uuid: randomUUID,
  async read() { return SecureStore.getItemAsync(key); },
  async save(value) {
    if (!value) return SecureStore.deleteItemAsync(key);
    await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  },
});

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
    });
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void controller.refresh();
    });
    const rotated = Platform.OS !== 'android' ? undefined : native?.addListener?.('tokenChanged', () => {
      if (AppState.currentState === 'active') void controller.refresh();
    });
    return () => { sub.remove(); rotated?.remove(); stop(); grants.revoke(); leave(); };
  }, [request, userId, workspaceId, others]);
  useEffect(() => { if (fresh) badge.show(fresh); }, [fresh]);
}

export function usePushPreference() {
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot);
  const enable = () => controller.enable().then(() => {
    if (controller.snapshot() === 'denied') rating.hold();
  });
  return { state, enable, disable: controller.disable };
}

export const pushSessionEnded = controller.sessionEnded;

export function disconnectPush(...args: Parameters<typeof controller.signOut>) {
  grants.revoke();
  badge.clear();
  return controller.signOut(...args);
}
