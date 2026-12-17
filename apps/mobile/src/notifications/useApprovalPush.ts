import { production } from '../auth/deployment.ts';
import { requireOptionalNativeModule } from 'expo';
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';
import { useEffect, useSyncExternalStore } from 'react';
import type { Access } from '../auth/Account';
import type { AppData } from '../settings/contract';
import { createPushController } from './pushController';
import { approvalGrants, type GrantStore } from './approvalGrant';

const native = requireOptionalNativeModule<GrantStore & {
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

const key = production ? 'mcpemails.production.push.v1' : managed ? 'mcpemails.staging.managed.push.v1' : 'mcpemails.staging.push.v1';
const preference = key + '.opt-in';
const scope = (user: string, workspace: string) =>
  digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([user, workspace]));
const controller = createPushController({
  consent: {
    async matches(user, workspace) {
      const saved = await SecureStore.getItemAsync(preference);
      return !!saved && saved === await scope(user, workspace);
    },
    async remember(user, workspace) {
      await SecureStore.setItemAsync(preference, await scope(user, workspace),
        { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    },
    async clear() { await SecureStore.deleteItemAsync(preference); },
  },
  native: (production || direct || managed) && native?.registerAsync ? native : null,
  uuid: randomUUID,
  async read() { return SecureStore.getItemAsync(key); },
  async save(value) {
    if (!value) return SecureStore.deleteItemAsync(key);
    await SecureStore.setItemAsync(key, value, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  },
});

export function useApprovalPush(request: Access['request'], data?: AppData) {
  const userId = data?.user.id;
  const workspaceId = data?.workspaceId;
  useEffect(() => {
    if (!userId || !workspaceId) return;
    const leave = controller.attach(userId, workspaceId, request);
    const stop = controller.subscribe(() => {
      if (controller.snapshot() === 'on') grants.registered(request, userId, workspaceId);
      else grants.revoke();
    });
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') void controller.refresh();
    });
    const rotated = Platform.OS !== 'android' ? undefined : native?.addListener?.('tokenChanged', () => {
      if (AppState.currentState === 'active') void controller.refresh();
    });
    return () => { sub.remove(); rotated?.remove(); stop(); grants.revoke(); leave(); };
  }, [request, userId, workspaceId]);
}

export function usePushPreference() {
  const state = useSyncExternalStore(controller.subscribe, controller.snapshot);
  return { state, enable: controller.enable, disable: controller.disable };
}

export function disconnectPush(...args: Parameters<typeof controller.signOut>) {
  grants.revoke();
  return controller.signOut(...args);
}
