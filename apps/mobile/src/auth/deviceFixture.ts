import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { deviceGrant, pairing, type Pairing } from './deviceGrant';
import { isAppData } from '../settings/contract';
import type { FixtureAccess } from './fixtureClient';

const key = 'mcpemails.dev.paired.v1';
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const save = (value: Pairing) => SecureStore.setItemAsync(key, JSON.stringify(value), options);

export async function openDeviceFixture(transport: typeof fetch, ended: () => void): Promise<FixtureAccess> {
  if (!__DEV__ || !['ios', 'android'].includes(Platform.OS) || process.env.EXPO_PUBLIC_AUTH_ENV !== 'staging' ||
      process.env.EXPO_PUBLIC_PAIRED_FIXTURE !== 'enabled') throw new Error('Unavailable');
  const file = new File(Paths.cache, 'fixture-bootstrap.json');
  if (file.exists) {
    await save(pairing(await file.text()));
    file.delete();
  }
  const raw = await SecureStore.getItemAsync(key, options);
  if (!raw) throw new Error('Pair this device again.');
  return deviceGrant(transport, pairing(raw), save, ended);
}

// Import the one-off device pairing immediately, before the cache can be purged.
// Keep the first grant warm for the normal sign-in button.
let prepared: Promise<FixtureAccess | null> | undefined;
export function prepareDevice(transport: typeof fetch) {
  if (!__DEV__ || !['ios', 'android'].includes(Platform.OS) || process.env.EXPO_PUBLIC_AUTH_ENV !== 'staging' ||
      process.env.EXPO_PUBLIC_PAIRED_FIXTURE !== 'enabled' || prepared) return;
  prepared = openDeviceFixture(transport, () => {}).then(async grant => {
    const snapshot = await grant.request('/settings');
    if (!isAppData(snapshot) || !snapshot.canWrite || !snapshot.noDelivery) throw new Error('Unavailable');
    try {
      new File(Paths.cache, 'fixture-hosted-ready.txt').write(String(Date.now()));
    } catch { /* Cache availability never blocks sign-in. */ }
    return grant;
  }).catch(() => null);
}

export async function pairedLogin(transport: typeof fetch, ended: () => void) {
  const grant = await prepared;
  prepared = undefined;
  if (grant && grant.expiresAt > Date.now() + 60000) return grant;
  return openDeviceFixture(transport, ended);
}
