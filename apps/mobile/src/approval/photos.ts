import { randomUUID } from 'expo-crypto';
import { getDocumentAsync, type DocumentPickerAsset } from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import {
  getCameraPermissionsAsync, launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync, UIImagePickerPresentationStyle,
  UIImagePickerPreferredAssetRepresentationMode, type ImagePickerOptions, type ImagePickerResult,
} from 'expo-image-picker';
import { rating } from '../rating/rating';
import { createAdding } from './arrivals.ts';
import { photoName, preparePhoto, type Look, type Photo } from './photoUtils.ts';

function remove(uri: string) {
  try { new File(uri).delete(); } catch { /* The phone may have cleared its cache. */ }
}

function empty(folder: string) {
  try { new Directory(Paths.cache, folder).list().forEach(({ uri }) => remove(uri)); } catch { /* Nothing was ever there. */ }
}
// Where the system's photo screens and the drawing leave their files. An original says where it was taken, so none stays.
let busy = 0;
function clear() { empty('ImagePicker'); empty('ImageManipulator'); }

async function draw(uri: string, { type, side, quality }: Look) {
  const context = ImageManipulator.manipulate(uri, side ? { maxWidth: side, maxHeight: side } : undefined);
  try {
    const picture = await context.renderAsync();
    try {
      const { uri } = await picture.saveAsync({ format: type === 'png' ? SaveFormat.PNG : SaveFormat.JPEG, compress: quality });
      return { uri, size: new File(uri).size };
    } finally { picture.release(); }
  } finally { context.release(); }
}

const mime = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif' };
const adding = createAdding<DocumentPickerAsset>({
  remove,
  async prepare(photo, room) {
    const { uri, size, type } = await preparePhoto(photo, room, { draw, remove, read: uri => new File(uri).bytes() });
    // Beside the copies of other files. The form takes them all from there, to where the viewer reads.
    const folder = new Directory(Paths.cache, 'DocumentPicker');
    folder.create({ idempotent: true, intermediates: true });
    const copy = new File(folder, randomUUID() + '.' + type);
    await new File(uri).move(copy);
    return { name: photoName(new Date()) + '.' + type, mimeType: mime[type], uri: copy.uri, size, lastModified: Date.now() };
  },
});
export const { get: addingTo, subscribe: onAdding, take: takeReady, leaveOut, end: endAdding } = adding;

/** On sign-out: the copies of what this account wanted to send go with its text, and what a closed app left behind. */
export function forgetFiles() { adding.clear(); clear(); empty('DocumentPicker'); }

async function add(form: string, room: number, choose: Parameters<typeof adding.add>[2]) {
  if (!busy++) clear();
  try { await adding.add(form, room, choose); } finally { if (!--busy) clear(); }
}

const options: ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
const photosOf = ({ assets }: ImagePickerResult) => ({
  photos: (assets ?? []).map(({ uri, width, height, mimeType }): Photo => ({ uri, width, height, mimeType })),
});

/** The system's own screen for photos. The app sees the chosen ones only, so it asks for nothing. */
export const addPhotos = (form: string, room: number, count: number) => add(form, room, async () => photosOf(await launchImageLibraryAsync({
  ...options, allowsMultipleSelection: true, orderedSelection: true, selectionLimit: count,
  // As they are. They are drawn anew here, and once is enough.
  preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Current,
})));

export const addFiles = (form: string, room: number) => add(form, room, async () => {
  const { assets } = await getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
  return { files: assets ?? [] };
});

/** False when the camera was turned off earlier. Then the phone no longer asks, and only its settings turn it on. */
export async function takePhoto(form: string, room: number) {
  const allowed = await getCameraPermissionsAsync();
  if (!allowed.granted && !allowed.canAskAgain) return false;
  await add(form, room, async () => {
    if (!allowed.granted && !(await requestCameraPermissionsAsync()).granted) {
      rating.hold();
      return {};
    }
    return photosOf(await launchCameraAsync({ ...options, presentationStyle: UIImagePickerPresentationStyle.FULL_SCREEN }));
  });
  return true;
}
