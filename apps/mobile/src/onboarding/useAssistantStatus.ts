import { useIsFocused } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { decisionForeground } from '../approval/foreground';
import type { useAuth } from '../auth/useAuth';
import { readAssistant, type AssistantStatus } from './assistantStatus';

export function useAssistantStatus(auth: ReturnType<typeof useAuth> | null | undefined,
  workspaceId: string | undefined, screen: 'home' | 'guide') {
  const focused = useIsFocused();
  const [revision, bump] = useState(0);
  const [snapshot, set] = useState<{ owner: string; status?: AssistantStatus }>();
  const owner = auth?.status === 'signedIn' && auth.userId && workspaceId ? auth.userId + '/' + workspaceId : '';
  useEffect(() => {
    if (!owner || !focused || !auth || !workspaceId) { set(undefined); return; }
    const account = auth;
    const workspace = workspaceId;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: AbortController | undefined;
    function stop() {
      clearTimeout(timer);
      current?.abort();
      current = undefined;
    }
    async function check() {
      stop();
      const attempt = new AbortController();
      current = attempt;
      // After device verification the JS state can remain inactive even
      // when UIKit is active. Recheck on screen focus and after the sheet.
      const active = await decisionForeground(() => current === attempt).catch(() => false);
      if (current !== attempt) return;
      if (!active) { set(previous => previous?.owner === owner ? previous : { owner }); return; }
      const timeout = setTimeout(() => attempt.abort(), 10000);
      try {
        const status = await readAssistant(account, workspace, attempt.signal);
        if (current === attempt && !attempt.signal.aborted) set({ owner, status });
      } catch {
        if (current === attempt) set({ owner });
      } finally { clearTimeout(timeout); }
      if (current === attempt) timer = setTimeout(check, screen === 'guide' ? 7000 : 45000);
    }
    void check();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void check();
      else {
        stop();
        // Keep the last checked layout through the system sheet. Opening
        // the browser proves nothing about the connection.
        if (state === 'inactive') void check();
      }
    });
    return () => { stop(); listener.remove(); };
  }, [auth?.request, owner, workspaceId, focused, screen, revision]);
  const result = focused && snapshot?.owner === owner ? snapshot : undefined;
  return { status: result?.status, unavailable: !!result && !result.status, retry: () => bump(n => n + 1) };
}
