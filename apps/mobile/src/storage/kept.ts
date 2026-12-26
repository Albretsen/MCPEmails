import { requireOptionalNativeModule } from 'expo';
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync, CryptoDigestAlgorithm, digestStringAsync } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { AppState } from 'react-native';
import { workspaceChoice } from '../settings/workspace.ts';
import { startFrom } from './start.ts';
import { createStore, type Phone } from './store.ts';

const own = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const digest = (value: string) => digestStringAsync(CryptoDigestAlgorithm.SHA256, value);
const secret = 'mcpemails.kept.v1';
const folder = new Directory(Paths.document, 'kept');
const native = requireOptionalNativeModule<{ exclude(folder: string): void }>('KeptFolder');
let prepared = false;
function prepare() {
  if (prepared) return;
  folder.create({ intermediates: true, idempotent: true });
  // Not in iCloud and not in a backup of the phone. Android makes none of this app (allowBackup in app.json).
  native?.exclude(folder.uri);
  prepared = true;
}

const phone: Phone = {
  files: {
    async list() {
      if (!folder.exists) return [];
      return folder.list().flatMap(item => item instanceof File ? [{ name: item.name, size: item.size ?? 0 }] : []);
    },
    read: name => new File(folder, name).bytes(),
    async write(name, bytes) { prepare(); await new File(folder, name).write(bytes); },
    async remove(name) { new File(folder, name).delete(); },
  },
  secret: {
    get: () => SecureStore.getItemAsync(secret),
    set: value => SecureStore.setItemAsync(secret, value, own),
    remove: () => SecureStore.deleteItemAsync(secret),
  },
  cipher: {
    key: async () => (await AESEncryptionKey.generate()).encoded('base64'),
    lock: async (bytes, key) => (await aesEncryptAsync(bytes, await AESEncryptionKey.import(key, 'base64'))).combined(),
    open: async (bytes, key) => aesDecryptAsync(AESSealedData.fromCombined(bytes), await AESEncryptionKey.import(key, 'base64')),
    digest,
  },
};

/** What the signed-in person has on this phone. docs/mobile/storage.md says what that is and when it goes. */
export const kept = createStore(phone);
// The app can be closed at any moment after this one, without another word. Twice: a lock takes the screens away right
// now, and they keep what they still had while the first one is on its way.
AppState.addEventListener('change', state => { if (state !== 'active') void kept.flush().then(kept.flush); });

/** A test account leaves nothing on the phone. */
export const passing = createStore();
/** Whether signing out loses something that somebody wrote. */
export const unsaved = () => kept.unsaved() || passing.unsaved();

/** The workspace each account was in last. */
export const workspaces = workspaceChoice({
  digest,
  get: key => SecureStore.getItemAsync(key),
  set: (key, value) => SecureStore.setItemAsync(key, value, own),
  remove: key => SecureStore.deleteItemAsync(key),
});

/** Whether this person's screens can open before the server has answered. */
export async function known(environment: string, userId: string) {
  const workspace = await workspaces.load(environment, userId);
  if (!workspace) return false;
  const owner = environment + ':' + userId;
  const shelf = kept.shelf(owner, workspace);
  await Promise.all([kept.shelf(owner, '').ready, shelf.ready]);
  return !!startFrom(shelf, userId, workspace);
}
