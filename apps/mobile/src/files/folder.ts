import { randomUUID } from 'expo-crypto';
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import { createLoader, type Disk } from './loader.ts';
import { storedName } from './names.ts';
import { native } from './native';

// Every file of an email that is on the phone is in here, each in a folder of its
// own so that it can keep its name. The native side opens and shares nothing else.
const home = () => new Directory(Paths.cache, 'Attachments');
/** Where the system's pickers put their copies. They are moved from there, or left when the app was closed in between. */
const pickers = ['DocumentPicker', 'ImagePicker', 'ImageManipulator'];

function remove(place: Directory) {
  try { if (place.exists) place.delete(); } catch { /* The system may be emptying it too. */ }
}
function clear() {
  for (const name of ['Attachments', ...pickers]) remove(new Directory(Paths.cache, name));
}

const started = Date.now();
let begun = false;
/** What an earlier run left here goes before this one adds anything. A file that was added to a text waits with that
 * text, encrypted (settings/edits.ts), and is brought back from there. */
function begin() {
  if (begun) return;
  begun = true;
  const changed = (place: Directory) => place.info().modificationTime ?? 0;
  try {
    for (const name of pickers) {
      const place = new Directory(Paths.cache, name);
      // A file that was chosen just now is still on its way from there.
      if (place.exists && changed(place) < started) remove(place);
    }
    for (const place of home().list()) if (place instanceof Directory) remove(place);
  } catch { /* Nothing was ever there. */ }
}
// Also when no file is opened. After the first screen, which is waiting for other things.
setTimeout(begin, 4000);

function newPlace(name: string = randomUUID()) {
  begin();
  const folder = home();
  if (!folder.exists) {
    folder.create({ intermediates: true, idempotent: true });
    native?.keepPrivate?.(folder.uri);
  }
  const place = new Directory(folder, name);
  place.create({ idempotent: true });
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

/** Takes over a file somebody chose. A copy that a picker made for the app is moved, anything else is copied. */
export function takeFile(uri: string, name: string) {
  const file = new File(newPlace(), storedName(name));
  const from = new File(uri);
  if (uri.startsWith(Paths.cache.uri)) from.moveSync(file);
  else from.copySync(file);
  native?.keepPrivate?.(file.uri);
  return { uri: file.uri, size: new File(file.uri).size };
}
/** Where a file that was added earlier is now. An update of the app moves its folders, so only the end of the address counts. */
export function foundFile(uri: string) {
  // One that an earlier run left is about to go.
  begin();
  const before = new File(uri);
  const file = new File(home(), before.parentDirectory.name, before.name);
  return file.exists ? file.uri : undefined;
}
/** Makes such a file again, where `foundFile` looks for it. */
export async function bringFile(uri: string, bytes: Uint8Array) {
  const before = new File(uri);
  const file = new File(newPlace(before.parentDirectory.name), before.name);
  file.create({ overwrite: true });
  native?.keepPrivate?.(file.uri);
  await file.write(bytes);
}
/** A copy nobody needs any more: one from here, or one a picker left. */
export function dropFile(uri: string) {
  if (placeOf(uri)) return disk.remove(uri);
  try { if (uri.startsWith(Paths.cache.uri)) new File(uri).delete(); } catch { /* The system was first. */ }
}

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
