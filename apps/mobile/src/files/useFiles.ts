import { type ComponentRef, useContext, useLayoutEffect, useRef, useState } from 'react';
import { AppState, findNodeHandle, Platform, type View } from 'react-native';
import { useAttention } from '../attention/theme';
import { Account } from '../auth/Account';
import { t } from '../i18n/index.ts';
import { showAlert } from '../ui/alert';
import { useCover } from '../ui/covered';
import { haptic } from '../ui/haptics';
import { Overlaid } from '../ui/Modal';
import { useOnTop } from '../ui/onTop.ts';
import { loader } from './folder';
import { mimeOf, refusal, showsElsewhere, showsInside } from './kind.ts';
import type { FileItem } from './loader.ts';
import { native } from './native';
import { fileSize } from './size.ts';
import { createTaps } from './taps.ts';
import { openViewer } from './viewer';

type Row = ComponentRef<typeof View>;
/** One for all lists: the viewer lies over the whole app, and a tap can bring up another list of the same files. */
const taps = createTaps();

/** Opens the files of one email: in the viewer, where swiping goes from one to the next, or in another app.
 * `changed`: the email isn't the one on screen any more. */
export function useFiles(files: FileItem[], changed?: () => void) {
  const air = useAttention();
  const latest = useRef({ files, changed, air });
  useLayoutEffect(() => { latest.current = { files, changed, air }; });
  const rows = useRef(new Map<string, Row>());
  const tag = ({ key }: FileItem) => findNodeHandle(rows.current.get(key) ?? null) ?? null;
  const [viewing, setViewing] = useState(false);
  useCover(viewing);
  // The viewer and the share sheet lie above the app lock. With one they are closed as soon as the app is left.
  const stays = useContext(Account)?.locks === false;

  const onTop = useOnTop();
  const overlaid = useContext(Overlaid);
  const here = onTop && !overlaid;
  const page = useRef(new AbortController());
  // Leaving the page stops what is being fetched and closes the viewer. The viewer lies
  // over the whole app, also over its lock, so it has to go before anything else shows.
  useLayoutEffect(() => {
    if (!here) return;
    const controller = page.current = new AbortController();
    return () => controller.abort();
  }, [here]);

  /** It is here, but the app has nothing to show it with. */
  function offer(file: FileItem) {
    const { signal } = page.current;
    showAlert(t('This file can’t be shown here'), [file.name, fileSize(file.bytes)].filter(Boolean).join(' · '), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Open in…'), onPress: async () => {
        const uri = await loader.load(file, signal);
        if (signal.aborted) return;
        if (uri) void native?.shareFile?.(uri, mimeOf(file.name), stays, tag(file)).catch(() => {});
        else failed(file);
      } },
    ]);
  }
  function failed(file: FileItem) {
    const phase = loader.phase(file.key);
    if (phase?.state !== 'failed') return offer(file);
    haptic.error();
    if (phase.why === 'changed') latest.current.changed?.();
  }

  async function open(file: FileItem) {
    const { name, key } = file;
    if (!taps.tap(key)) return;
    haptic.select();
    const why = refusal(name);
    if (why) return showAlert(t('This file can’t be opened here'), why === 'program' ? t('Programs and installers can harm your phone, so they stay closed.')
      : t('Its name hides what kind of file it is, so it stays closed.'));
    const inside = showsInside(name, Platform.OS);
    if (!inside && !(Platform.OS === 'android' && showsElsewhere(name))) return offer(file);
    const { signal } = page.current;
    const uri = await loader.load(file, signal);
    // Left, or another file was tapped since.
    if (signal.aborted || AppState.currentState === 'background' || !taps.take(key)) return;
    if (!uri) { taps.free(); return failed(file); }
    if (!inside) {
      if (await native?.openElsewhere?.(uri, mimeOf(name)).catch(() => false)) return taps.left();
      taps.free();
      return offer(file);
    }
    const { files, air } = latest.current;
    const all = files.filter(item => showsInside(item.name, Platform.OS) && (item.uri || item.load));
    const closed = () => { taps.free(); setViewing(false); };
    setViewing(true);
    const shown = await openViewer(all, Math.max(0, all.findIndex(item => item.key === key)), uri, {
      colors: air, stays, load: loader.load, tag, failed, closed, signal,
    });
    if (shown) return;
    closed();
    offer(file);
  }
  /** Goes on what the file opens out of. */
  const from = ({ key }: FileItem) => (view: Row | null) => {
    if (view) rows.current.set(key, view);
    else rows.current.delete(key);
  };
  return { open, from };
}
