import { requireOptionalNativeModule } from 'expo';

export type ViewerFile = { name: string; uri: string | null;
  /** Android draws a picture, a document and a page in three ways. iOS finds out itself. */
  type: 'picture' | 'pdf' | 'page';
  /** iOS: the view the file opens out of. */
  tag: number | null };
/** Colors and words for the viewer on Android. iOS lends the app its own. */
export type Look = Record<'dark' | 'ink' | 'muted' | 'page' | 'close' | 'share' | 'position' | 'failed' | 'bigger' | 'smaller', string>;

type Module = {
  /** iOS: the file can't be read while the phone is locked. */
  keepPrivate?(uri: string): void;
  canShow?(uri: string): Promise<boolean>;
  /** A file without an address shows as loading until `setViewerFile` gives it one.
   * `stays`: whether it is still open when somebody comes back to the app. */
  openViewer?(files: ViewerFile[], index: number, stays: boolean, look: Look): Promise<boolean>;
  setViewerFile?(index: number, uri: string): Promise<void>;
  closeViewer?(): Promise<void>;
  /** The share sheet. `tag`: what it points at on an iPad. */
  shareFile?(uri: string, type: string, stays: boolean, tag: number | null): Promise<boolean>;
  /** Android: an app that can show it. False when the phone has none. */
  openElsewhere?(uri: string, type: string): Promise<boolean>;
  addListener(name: 'onFilePage' | 'onFileShare', listener: (event: { index: number }) => void): { remove(): void };
  /** Somebody closed it, or left the app. Not after `closeViewer`. */
  addListener(name: 'onFilesClosed', listener: () => void): { remove(): void };
};
// Missing parts belong to a development client from before this viewer.
export const native = requireOptionalNativeModule<Module>('AirPreview');
