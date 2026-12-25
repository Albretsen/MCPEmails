import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useUnsaved } from '../approval/unsaved';
import { usePlace } from '../navigation/place';
import { useAccount } from '../auth/Account';
import { createDrafts, type DraftStore, type Kept, type Request } from './store.ts';

type Shared = { store: DraftStore; verifyDecisions: boolean };
const Saved = createContext<Shared | null>(null);

/** The answer to a request made in the background is thrown away. */
const ready = () => new Promise<void>(resolve => {
  if (AppState.currentState !== 'background') return resolve();
  const listener = AppState.addEventListener('change', state => {
    if (state !== 'active') return;
    listener.remove();
    resolve();
  });
});

/** Holds the drafts of one signed-in account and workspace. The list and the
 * text of its first page are read when the app opens, so that a tap shows a
 * draft at once. The server contacts only mailboxes that have drafts. */
export function DraftsProvider({ userId, workspaceId, verifyDecisions, sample, children }: {
  userId: string; workspaceId: string; verifyDecisions: boolean;
  /** The test account has no mailbox. Development builds show sample drafts instead. */
  sample?: boolean; children: ReactNode;
}) {
  const { request } = useAccount();
  const latest = useRef<Request>(request);
  latest.current = request;
  const unsaved = useUnsaved();
  const place = usePlace();
  const kept = useMemo(() => {
    const value = unsaved?.get<Kept>('sends') ?? { sends: new Map(), doubts: new Map(), notices: [] };
    unsaved?.set('sends', value);
    return value;
  }, [unsaved]);
  // A renewed token gives a new request function, not a new account.
  const store = useMemo(() => createDrafts(
    __DEV__ && sample ? (require('./sample') as typeof import('./sample')).sampleRequest(workspaceId)
      : (path, options) => latest.current(path, options), workspaceId, undefined, { kept, ready, query: place?.get<string>('drafts-search') }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [userId, workspaceId, sample, kept]);
  return <DraftsStore store={store} verifyDecisions={verifyDecisions}>{children}</DraftsStore>;
}

export function DraftsStore({ store, verifyDecisions, children }: Shared & { children: ReactNode }) {
  useEffect(() => { store.start(); return store.stop; }, [store]);
  useEffect(() => {
    // After what the first screen itself asks for.
    const timer = setTimeout(() => { if (AppState.currentState === 'active') store.preload(); }, 800);
    const listener = AppState.addEventListener('change', status => { if (status === 'active') store.preload(); });
    return () => { clearTimeout(timer); listener.remove(); };
  }, [store]);
  const shared = useMemo(() => ({ store, verifyDecisions }), [store, verifyDecisions]);
  return <Saved.Provider value={shared}>{children}</Saved.Provider>;
}

export function useDrafts() {
  const shared = useContext(Saved);
  if (!shared) throw new Error('DraftsProvider is required.');
  return { ...shared, state: useSyncExternalStore(shared.store.subscribe, shared.store.get, shared.store.get) };
}
