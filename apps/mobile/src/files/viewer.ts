import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { locale, t } from '../i18n/index.ts';
import { pageCopy, textCopy, textPage } from './copy.ts';
import { besideFile } from './folder';
import { ending, kindOf, mimeOf } from './kind.ts';
import { beside, type FileItem } from './loader.ts';
import { storedName } from './names.ts';
import { native, type ViewerFile } from './native';
import { createTaps } from './taps.ts';

export type Colors = { ink: string; muted: string; page: string; dark: boolean };
/** A text or a page is read into memory once. Longer ones are for a real reader. */
const readable = 10 * 1024 * 1024;

/** What the viewer is given for a file: itself, or a copy that is safe and readable. Undefined: this phone can't show it. */
async function shown({ name }: FileItem, uri: string, { ink, page }: Colors): Promise<string | undefined> {
  const kind = kindOf(name);
  if (kind !== 'web' && kind !== 'text' && kind !== 'values') return Platform.OS === 'android' || await native?.canShow?.(uri) ? uri : undefined;
  const file = new File(uri);
  if (file.size > readable) return undefined;
  const bytes = await file.bytes();
  const stored = storedName(name);
  if (kind === 'web') return besideFile(uri, stored, pageCopy(bytes));
  if (Platform.OS === 'android') return besideFile(uri, stored + '.html', textPage(bytes, locale, { ink, page }));
  // Quick Look would draw these two like a page, with what they load.
  const plain = /^(xml|eml)$/.test(ending(name)) || !await native?.canShow?.(uri);
  const copy = textCopy(bytes);
  return plain || copy ? besideFile(uri, stored + (plain ? '.txt' : ''), copy ?? bytes) : uri;
}

type Reading = {
  colors: Colors;
  /** It may still be open when somebody comes back to the app. */
  stays: boolean;
  /** Where the file is on the phone, after fetching it. */
  load: (file: FileItem, signal: AbortSignal) => Promise<string | undefined>;
  /** The view a file opens out of. */
  tag: (file: FileItem) => number | null;
  /** The one somebody swiped to didn't come, or can't be shown. The viewer is closed by then. */
  failed: (file: FileItem) => void;
  /** Also when the page was left before the viewer came up. */
  closed: () => void;
  /** Closes the viewer. */
  signal: AbortSignal;
};

/** Shows `files`, starting at one that is on the phone already. `false`: it can't be shown. */
export async function openViewer(files: FileItem[], start: number, uri: string, { colors, stays, load, tag, failed, closed, signal }: Reading) {
  const first = await shown(files[start], uri, colors).catch(() => undefined);
  if (signal.aborted) { closed(); return true; }
  if (!first || !native?.openViewer) return false;
  let current = start;
  const shares = createTaps();
  const reading = new AbortController();
  const given = new Set([start]);
  const events = [
    native.addListener('onFilePage', ({ index }) => { void turn(index); }),
    native.addListener('onFileShare', ({ index }) => { void share(files[index]); }),
    native.addListener('onFilesClosed', end),
  ];
  function end() {
    if (reading.signal.aborted) return;
    reading.abort();
    signal.removeEventListener('abort', close);
    events.forEach(event => event.remove());
    closed();
  }
  function close() {
    void native?.closeViewer?.().catch(() => {});
    end();
  }
  /** The button of the viewer on Android. The file itself goes out, not the safe copy of it. */
  async function share(file: FileItem) {
    if (!shares.tap(file.key)) return;
    shares.left();
    const there = await load(file, reading.signal);
    if (there && !reading.signal.aborted) void native?.shareFile?.(there, mimeOf(file.name), stays, null).catch(() => {});
  }
  /** False when there is nothing to show for it. */
  async function give(index: number) {
    if (given.has(index)) return true;
    const there = await load(files[index], reading.signal);
    const view = there && await shown(files[index], there, colors).catch(() => undefined);
    if (!view) return false;
    if (reading.signal.aborted || given.has(index)) return true;
    given.add(index);
    void native?.setViewerFile?.(index, view).catch(() => {});
    return true;
  }
  async function turn(index: number) {
    const gone = () => reading.signal.aborted || current !== index;
    current = index;
    const there = await give(index);
    if (gone()) return;
    if (!there) {
      close();
      return failed(files[index]);
    }
    for (const next of beside(files, index)) {
      await give(next);
      if (gone()) return;
    }
  }
  signal.addEventListener('abort', close);
  const list = files.map((file, index): ViewerFile => {
    const kind = kindOf(file.name);
    return { name: file.name, uri: index === start ? first : null, tag: tag(file), type: kind === 'picture' || kind === 'pdf' ? kind : 'page' };
  });
  const { dark, ink, muted, page } = colors;
  const look = { dark: String(dark), ink, muted, page, close: t('Close'), share: t('Share'), position: t('{index} of {count}'),
    failed: t('This file can’t be shown here'), bigger: t('Zoom in'), smaller: t('Zoom out') };
  if (!await native.openViewer(list, start, stays, look).catch(() => false)) {
    end();
    return signal.aborted;
  }
  void turn(start);
  return true;
}
