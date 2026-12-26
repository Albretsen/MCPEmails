import { t } from '../i18n/index.ts';
import type { Undo } from '../ui/undo.ts';
import { within } from './client.ts';

/** What signing out means, said before it happens. `unsaved`: somebody typed something that is nowhere else yet. */
export function leavingWords(unsaved: boolean) {
  const words = t('Requests wait until someone signs in again, and notifications stop on this phone.');
  return unsaved ? words + ' ' + t('Changes that are only on this phone will be lost.') : words;
}

/** Waits for something on the way out. A server that doesn't answer holds nobody back. */
export const patiently = (work: () => Promise<unknown>, patience = 8000) => within(patience, work).then(() => {}, () => {});

/** What was done a moment ago reaches the server before its account or workspace is left. False when some of it
 * didn't work: a card says so, and it has to be seen first. */
export async function settle(undo: Pick<Undo, 'flush' | 'failed' | 'first'>, patience?: number) {
  const known = undo.failed();
  await patiently(undo.flush, patience);
  const news = undo.failed().find(id => !known.includes(id));
  if (news === undefined) return true;
  // An older failure can be on screen, and this one stood behind it.
  undo.first(news);
  return false;
}
