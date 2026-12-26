import { randomUUID } from 'expo-crypto';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { createLoader, type Disk } from './loader.ts';
import { storedName } from './names.ts';
import { native } from './native';

// Every file of an email that is on the phone is in here, each in a folder of its
// own so that it can keep its name. The native side opens and shares nothing else.
const home = () => new Directory(Paths.cache, 'Attachments');
/** Where the system's pickers put their copies. They are moved from there, or left when the app was closed in between. */
const pickers = ['DocumentPicker', 'ImagePicker', 'ImageManipulator', 'Camera'];

function remove(place: Directory) {
  try { if (place.exists) place.delete(); } catch { /* The system may be emptying it too. */ }
}
function clear() {
  for (const name of ['Attachments', ...pickers]) remove(new Directory(Paths.cache, name));
}

let begun = false;
/** What an earlier run left goes before this one adds anything. */
function begin() {
  if (begun) return;
  begun = true;
  clear();
}
// Also when no file is opened. After the first screen, which is waiting for other things.
setTimeout(begin, 4000);

function newPlace() {
  begin();
  const folder = home();
  if (!folder.exists) {
    folder.create({ intermediates: true, idempotent: true });
    native?.keepPrivate?.(folder.uri);
  }
  const place = new Directory(folder, randomUUID());
  place.create();
  return place;
}

/** The folder a file is alone in, or nothing when it isn't one of ours. */
function placeOf(uri: string) {
  const place = new File(uri).parentDirectory;
  return place.parentDirectory.uri === home().uri ? place : undefined;
}

const disk: Disk = {
  create(name) {
    const file = new File(newPlace(), storedName(name));
    file.create();
    native?.keepPrivate?.(file.uri);
    const handle = file.open(FileMode.WriteOnly);
    return {
      // The other kind of write doesn't promise to keep the pieces in order.
      write: piece => handle.writeBytesSync(piece),
      keep() { handle.close(); return file.uri; },
      drop() {
        try { handle.close(); } catch { /* It was closed. */ }
        remove(file.parentDirectory);
      },
    };
  },
  has: uri => new File(uri).exists,
  remove: uri => { const place = placeOf(uri); if (place) remove(place); },
  clear,
};

/** Every file somebody opened, for the whole app. */
export const loader = createLoader(disk);
/** Nothing of an email stays on the phone when its session ends. */
export const wipeFiles = loader.wipe;

/** Takes over a file from a picker or the camera. The app's own copy is moved, anything else copied. */
export async function takeFile(uri: string, name: string) {
  const file = new File(newPlace(), name);
  const from = new File(uri);
  if (uri.startsWith(Paths.cache.uri)) await from.move(file);
  else await from.copy(file);
  native?.keepPrivate?.(file.uri);
  // `from` follows the file it moved, so a new one looks at the result.
  const taken = new File(file.uri);
  return { uri: taken.uri, bytes: taken.size };
}
export const dropFile = disk.remove;

/** Another copy beside a file, for the viewer. It goes when the file goes. */
export async function besideFile(uri: string, name: string, bytes: Uint8Array) {
  const place = new Directory(new File(uri).parentDirectory, 'view');
  place.create({ idempotent: true });
  const copy = new File(place, name);
  if (!copy.exists || copy.size !== bytes.length) {
    copy.create({ overwrite: true });
    native?.keepPrivate?.(copy.uri);
    await copy.write(bytes);
  }
  return copy.uri;
}
