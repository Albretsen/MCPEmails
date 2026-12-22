import * as SecureStore from 'expo-secure-store';
import { limits, testLimits } from './policy';
import { createRating } from './session';

const key = 'mcpemails.rating.v1';

// Development only. Takes the real path to the system popup after a single
// approval, on the staging account too.
export const testing = __DEV__ && process.env.EXPO_PUBLIC_RATING_TEST === 'enabled';

// Loaded on use: a development build made before this module has no native part.
const store = () => import('expo-store-review');

export const rating = createRating({
  read: () => SecureStore.getItemAsync(key),
  save: value => SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  }),
  available: async () => (await store()).isAvailableAsync(),
  request: async () => (await store()).requestReview(),
}, testing ? testLimits : limits);
