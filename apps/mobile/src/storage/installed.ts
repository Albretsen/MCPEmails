import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import type { Marker } from '../auth/record.ts';

const name = 'signed-in';

/** An empty file that goes when somebody removes the app. The phone never empties this folder, and a backup of it has the
 * file as well as the sign-in. On another phone it brings only the file, which means nothing by itself. Android needs
 * none: the sign-in goes with the app there. */
export const installed: Marker | undefined = Platform.OS !== 'ios' ? undefined : {
  // Asked for a single file, iOS says the same for one that isn't there and one it can't look for.
  there: () => Paths.document.list().some(item => item.name === name),
  make: () => new File(Paths.document, name).create(),
};
