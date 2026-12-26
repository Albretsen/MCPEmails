import { requireOptionalNativeModule } from 'expo';

export type ViewerFile = { name: string; uri: string | null;
  /** Android draws a picture, a document and a page in three ways. iOS finds out itself. */
  type: 'picture' | 'pdf' | 'page';
  /** iOS: the view the file opens out of. */
  tag: number | null };
/** What the viewer says on Android. iOS has its own words. */
export type ViewerWords = { close: string; share: string; position: string; failed: string; bigger: string; smaller: string };

type Module = {
  /** iOS: the file can't be read while the phone is locked. */
  keepPrivate?(uri: string): void;
  canShow?(uri: string): Promise<boolean>;
  /** A file without an address shows as loading until `setViewerFile` gives it one. */
  openViewer?(files: ViewerFile[], index: number, words: ViewerWords, dark: boolean): Promise<boolean>;
  setViewerFile?(index: number, uri: string): Promise<void>;
  closeViewer?(): Promise<void>;
  /** The share sheet. `tag`: what it points at on an iPad. */
  shareFile?(uri: string, type: string, tag: number | null): Promise<boolean>;
  /** Android: an app that can show it. False when the phone has none. */
  openElsewhere?(uri: string, type: string): Promise<boolean>;
  addListener(name: 'onFilePage', listener: (event: { index: number }) => void): { remove(): void };
  addListener(name: 'onFilesClosed', listener: () => void): { remove(): void };
};
// Missing parts belong to a development client from before this viewer.
export const native = requireOptionalNativeModule<Module>('AirPreview');
