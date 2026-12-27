import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useUnsaved } from '../approval/unsaved';
import { usePlace } from '../navigation/place';
import { useAccount } from '../auth/Account';
import { loader } from '../files/folder';
import { lasting } from '../settings/workspace';
import type { Shelf } from '../storage/store.ts';
import { haptic } from '../ui/haptics';
import { disconnected } from '../ui/connection';
import { mailScope } from '../ui/receipt';
import { undo } from '../ui/undo.ts';
import type { Ref } from './contract.ts';
import { createOutbox, type Outbox } from './outbox.ts';
import { createDrafts, type DraftStore, type Request } from './store.ts';

type Shared = { store: DraftStore; outbox: Outbox; verifyDecisions: boolean };
const Saved = createContext<Shared | null>(null);

/** Everything that goes on after the screens are gone: an app lock takes them away in the middle of a send. */
type Living = Omit<Shared, 'verifyDecisions'> & {
  /** Of the visit that is open now. */
  link: { request: Request };
  /** There is no text for it, so the phone doesn't keep it. */
  toJSON: () => undefined;
};

/** Holds the drafts of one signed-in account and workspace. The list and the
 * text of its first page are read when the app opens, so that a tap shows a
 * draft at once. The server contacts only mailboxes that have drafts. */
export function DraftsProvider({ userId, workspaceId, shelf, sample, ...props }: Screens & {
  userId: string; workspaceId: string;
  /** What the phone keeps of them. */
  shelf?: Shelf;
  /** The test account has no mailbox. Development builds show sample drafts instead. */
  sample?: boolean;
}) {
  const { request } = useAccount();
  const unsaved = useUnsaved();
  const living = useMemo(() => {
    const before = unsaved?.get<Living>('sends');
    if (before) return before;
    const link = { request: request as Request };
    const samples = __DEV__ && sample && (require('./sample') as typeof import('./sample')).sampleRequest(workspaceId);
    // The visit ends with its screens. What a person did in it still has to arrive.
    const store = createDrafts(samples || ((path, options) => (options?.decidedBy
      ? lasting(link.request as typeof request, { userId, workspaceId }) : link.request)(path, options)), workspaceId, undefined, {
      person: userId, current: () => !unsaved || unsaved.get('sends') === made, kept: shelf, also: loader.also,
    });
    const made: Living = { store, outbox: createOutbox(store, undo, { kept: unsaved, scope: mailScope(userId, workspaceId), disconnected: samples ? undefined : disconnected }), link, toJSON: () => undefined };
    unsaved?.set('sends', made);
    return made;
  // A renewed token gives a new request function, not a new account.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, workspaceId, sample, unsaved]);
  living.link.request = request;
  return <DraftsStore store={living.store} outbox={living.outbox} {...props} />;
}

type Screens = {
  verifyDecisions: boolean;
  /** Shows a draft that needs somebody. */
  open: (ref: Ref) => void;
  /** Someone was asked to approve a send. */
  asked: () => void;
  children: ReactNode;
};

const feel = (worked: boolean) => { if (AppState.currentState === 'active') haptic[worked ? 'success' : 'error'](); };

export function DraftsStore({ store, outbox, verifyDecisions, open, asked, children }: Screens & Omit<Shared, 'verifyDecisions'>) {
  const place = usePlace();
  const latest = useRef({ open, asked });
  latest.current = { open, asked };
  // Before the page of a draft opens: it says itself what is wrong with that one.
  useLayoutEffect(() => {
    store.start(place?.get<string>('drafts-search'));
    outbox.start({ open: ref => latest.current.open(ref), asked: () => latest.current.asked(), feel });
    return () => { outbox.stop(); store.stop(); };
  }, [store, outbox, place]);
  useEffect(() => {
    // After what the first screen itself asks for.
    const timer = setTimeout(() => { if (AppState.currentState === 'active') store.preload(); }, 800);
    const listener = AppState.addEventListener('change', status => { if (status === 'active') store.preload(); });
    return () => { clearTimeout(timer); listener.remove(); };
  }, [store]);
  const shared = useMemo(() => ({ store, outbox, verifyDecisions }), [store, outbox, verifyDecisions]);
  return <Saved.Provider value={shared}>{children}</Saved.Provider>;
}

export function useDrafts() {
  const shared = useContext(Saved);
  if (!shared) throw new Error('DraftsProvider is required.');
  return shared;
}
/** The drafts as they are now. Whoever asks is drawn again at every change of any of them. */
export function useDraftState() {
  const { store } = useDrafts();
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
