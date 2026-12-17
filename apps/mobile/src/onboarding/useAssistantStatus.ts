import { useIsFocused } from '@react-navigation/native';
import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { decisionForeground } from '../approval/foreground';
import type { useAuth } from '../auth/useAuth';
import { assistantView, type createAssistantCache } from './assistantCache';

export const AssistantCache = createContext<ReturnType<typeof createAssistantCache> | null>(null);
const empty = () => undefined;
const subscribe = () => empty;

export function useAssistantStatus(auth: ReturnType<typeof useAuth> | null | undefined,
  workspaceId: string | undefined, screen: 'home' | 'guide' | 'settings') {
  const focused = useIsFocused();
  const session = useContext(AssistantCache);
  const cache = auth?.status === 'signedIn' && auth.userId && workspaceId &&
    session?.userId === auth.userId && session.environment === auth.environment ? session : null;
  const snapshot = useSyncExternalStore(cache?.subscribe ?? subscribe, cache?.snapshot ?? empty);
  const view = assistantView(snapshot, workspaceId);

  const fast = screen === 'guide' || view.completed === false;
  useEffect(() => {
    if (!focused || !cache || !workspaceId) return;
    let current = true;
    async function check(force: boolean) {
      if (await decisionForeground(() => current).catch(() => false) && current)
        void cache?.refresh(workspaceId, force);
    }
    void check(false);
    const timer = setInterval(() => void check(false), fast ? 7000 : 45000);
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void check(true);
    });
    return () => { current = false; clearInterval(timer); listener.remove(); };
  }, [cache, workspaceId, focused, fast, view.mismatch]);
  return { ...view, retry: () => { void cache?.refresh(workspaceId, true); } };
}
