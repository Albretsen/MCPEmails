import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useAccount } from '../auth/Account';
import type { useAuth } from '../auth/useAuth';
import { production } from '../auth/deployment';
import { useBrowserLifetime } from '../onboarding/useBrowserLifetime';
import { openSetupPage } from '../onboarding/services';
import { createAutomations, needsFix, type AutomationStore, type State } from './store.ts';

type Shared = { store: AutomationStore; workspaceId: string; auth?: ReturnType<typeof useAuth> };
const Automated = createContext<Shared | null>(null);

/** Holds the automations of one signed-in account and workspace. Mount it above
 * the tabs, so the badge and every automation screen read the same rows. */
export function AutomationsProvider({ auth, userId, workspaceId, children }: {
  auth?: ReturnType<typeof useAuth>; userId: string; workspaceId: string; children: ReactNode;
}) {
  const { request } = useAccount();
  const latest = useRef(request);
  latest.current = request;
  // A renewed token gives a new request function, not a new account.
  const store = useMemo(() => createAutomations((path, options) => latest.current(path, options), workspaceId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userId, workspaceId]);
  useEffect(() => {
    store.start();
    void store.refresh();
    const listener = AppState.addEventListener('change', status => { if (status === 'active') void store.refresh(); });
    return () => { listener.remove(); store.stop(); };
  }, [store]);
  const shared = useMemo(() => ({ store, workspaceId, auth }), [store, workspaceId, auth]);
  return <Automated.Provider value={shared}>{children}</Automated.Provider>;
}

const empty: State = { canManage: false, refreshing: false, stale: false, opened: {}, pending: {} };
const quiet = () => () => {};
const none = () => empty;

export function useAutomations() {
  const shared = useContext(Automated);
  if (!shared) throw new Error('AutomationsProvider is required.');
  return { ...shared, state: useSyncExternalStore(shared.store.subscribe, shared.store.get, shared.store.get) };
}

/** How many automations need a fix, for the tab badge. 0 while unknown. */
export function useStoppedAutomations(): number {
  const store = useContext(Automated)?.store;
  const { automations } = useSyncExternalStore(store?.subscribe ?? quiet, store?.get ?? none, store?.get ?? none);
  return automations?.filter(needsFix).length ?? 0;
}

/** Reads again when the screen comes into view and when the app returns to it. */
export function useFresh(read: () => void) {
  useFocusEffect(useCallback(() => {
    read();
    const listener = AppState.addEventListener('change', status => { if (status === 'active') read(); });
    return () => listener.remove();
  }, [read]));
}

/** Creating and editing stay on the web. */
export function useWeb(refresh: () => void) {
  const { auth, workspaceId } = useAutomations();
  const signal = useBrowserLifetime(auth, workspaceId);
  const navigation = useNavigation();
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  async function open(mailboxId?: string) {
    const lifetime = signal();
    if (busy.current || lifetime?.aborted || !navigation.isFocused()) return;
    busy.current = true;
    setOpening(true);
    setFailed(false);
    let dismissed = false;
    const current = () => !lifetime?.aborted && navigation.isFocused();
    const accepted = await openSetupPage(auth ?? null, mailboxId ? 'mailbox' : 'automations', undefined, {
      signal: lifetime, workspaceId, mailboxId, external: production, current,
      onDismiss: () => { dismissed = true; }, onRetry: () => { if (current()) void open(mailboxId); },
    });
    busy.current = false;
    if (lifetime?.aborted) return;
    setOpening(false);
    setFailed(!accepted && !dismissed);
    if (current()) refresh();
  }
  return { open, opening, failed };
}
