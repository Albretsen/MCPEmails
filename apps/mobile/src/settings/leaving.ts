import { t } from '../i18n/index.ts';
import type { memory } from '../approval/memory.ts';
import type { Undo } from '../ui/undo.ts';

// What screens keep while somebody types: a request, a draft, the name an inbox sends with.
const texts = ['request/', 'draft/', 'sender/'];

/** What signing out means, said before it happens. */
export function leavingWords(typed: Pick<ReturnType<typeof memory>, 'holds'>) {
  const words = t('Requests wait until someone signs in again, and notifications stop on this phone.');
  return texts.some(typed.holds) ? words + ' ' + t('Text you haven’t saved will be lost.') : words;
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
