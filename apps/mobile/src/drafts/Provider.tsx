import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { useAccount } from '../auth/Account';
import { createDrafts, type DraftStore, type Request } from './store.ts';

type Shared = { store: DraftStore; verifyDecisions: boolean };
const Saved = createContext<Shared | null>(null);

/** Holds the drafts of one signed-in account and workspace. Nothing is read
 * until the tab is opened: a mailbox is only asked when somebody looks. */
export function DraftsProvider({ userId, workspaceId, verifyDecisions, sample, children }: {
  userId: string; workspaceId: string; verifyDecisions: boolean;
  /** The test account has no mailbox. Development builds show sample drafts instead. */
  sample?: boolean; children: ReactNode;
}) {
  const { request } = useAccount();
  const latest = useRef<Request>(request);
  latest.current = request;
  // A renewed token gives a new request function, not a new account.
  const store = useMemo(() => createDrafts(
    __DEV__ && sample ? (require('./sample') as typeof import('./sample')).sampleRequest(workspaceId)
      : (path, options) => latest.current(path, options), workspaceId),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [userId, workspaceId, sample]);
  return <DraftsStore store={store} verifyDecisions={verifyDecisions}>{children}</DraftsStore>;
}

export function DraftsStore({ store, verifyDecisions, children }: Shared & { children: ReactNode }) {
  useEffect(() => { store.start(); return store.stop; }, [store]);
  const shared = useMemo(() => ({ store, verifyDecisions }), [store, verifyDecisions]);
  return <Saved.Provider value={shared}>{children}</Saved.Provider>;
}

export function useDrafts() {
  const shared = useContext(Saved);
  if (!shared) throw new Error('DraftsProvider is required.');
  return { ...shared, state: useSyncExternalStore(shared.store.subscribe, shared.store.get, shared.store.get) };
}
