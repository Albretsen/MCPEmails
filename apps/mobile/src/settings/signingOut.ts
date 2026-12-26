import { t } from '../i18n/index.ts';
import type { Undo } from '../ui/undo.ts';

/** What signing out means, said before it happens. `unsaved`: somebody typed something that is nowhere else yet. */
export function leavingWords(unsaved: boolean) {
  const words = t('Requests wait until someone signs in again, and notifications stop on this phone.');
  return unsaved ? words + ' ' + t('Changes that are only on this phone will be lost.') : words;
}

/** What was done a moment ago reaches the server before its account or workspace is left. False when some of it
 * didn't work: a card says so, and it has to be seen first. A server that doesn't answer holds nobody back. */
export async function settle(undo: Pick<Undo, 'flush' | 'get'>, patience = 8000) {
  const failed = () => { const card = undo.get(); return card?.phase === 'failed' ? card.id : undefined; };
  const known = failed();
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([undo.flush(), new Promise<void>(resolve => { timer = setTimeout(resolve, patience); })]);
  clearTimeout(timer);
  const now = failed();
  return now === undefined || now === known;
}
