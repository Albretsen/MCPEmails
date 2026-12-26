import type { AppData } from '../settings/contract.ts';
import type { DecisionQueue } from '../settings/decisionQueue.ts';

type Known = {
  request: Parameters<DecisionQueue['kept']>[0];
  /** The account as the server has it. */
  data: AppData;
  /** The same with everything that was saved on this phone. */
  view: (data: AppData) => AppData;
};
/** `waiting` is what counts and can be named. `open` is what a notification can still be about, by the server's numbers. */
export type Outside = { waiting: AppData; open: AppData };

/**
 * What the phone says while the app is closed: the number on the icon and in its menu, the widget and the notifications.
 *
 * The app can be stopped at any moment, and then nobody corrects them. So a request counts until the server is asked to
 * approve or reject it, and again as long as that has no answer or once it was refused. A notification can't be put
 * back, so it stays until the server has agreed. None of this is in a screen: behind the app lock there are none, and
 * the answer about a decision often comes after somebody has left.
 */
export function createOutside(queue: Pick<DecisionQueue, 'kept' | 'unasked' | 'subscribe'>) {
  let known: Known | undefined;
  /** Read by the app in front, and not questioned since. After it is left a push knows better. */
  let fresh = false;
  const listeners = new Set<(now: Outside) => void>();
  function say() {
    if (!known) return;
    const { request, data, view } = known;
    const now = { waiting: view(queue.unasked(request, data)!), open: queue.kept(request, data)! };
    listeners.forEach(show => show(now));
  }
  queue.subscribe(latest => {
    // An answer also has what happened since the app was left. In front it reads the account again by itself.
    if (!fresh && known && latest?.user.id === known.data.user.id && latest.workspaceId === known.data.workspaceId) known = { ...known, data: latest };
    say();
  });
  return {
    /** What the app has just read. Nothing: that may be out of date now. */
    know(next?: Known) {
      fresh = !!next;
      if (!next) return;
      known = next;
      say();
    },
    /** Once more, because something else changed about how it is shown. */
    again() { if (fresh) say(); },
    /** Nobody is signed in. */
    clear() { known = undefined; fresh = false; },
    subscribe(show: (now: Outside) => void) { listeners.add(show); },
  };
}
