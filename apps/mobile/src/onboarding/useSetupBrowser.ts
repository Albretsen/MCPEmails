import { useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import type { useAuth } from '../auth/useAuth';
import { useBrowserLifetime } from './useBrowserLifetime';
import { openSetupPage } from './services';

export type BrowserStep = 'inbox' | 'assistant';

// One presentation across all entry points. A return is a cue to read the
// server, never confirmation that a mailbox or assistant was connected.
export function useSetupBrowser(auth: ReturnType<typeof useAuth>, workspaceId: string | undefined, refresh: () => void) {
  const signalForAccount = useBrowserLifetime(auth, workspaceId);
  const [pending, setPending] = useState<BrowserStep>();
  const presenting = useRef(false);
  const [attempt, setAttempt] = useState<string>();
  const owner = auth.userId + '/' + workspaceId;
  const returning = useRef(false);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active' && returning.current) {
        returning.current = false;
        setAttempt(owner);
      }
    });
    return () => { returning.current = false; listener.remove(); };
  }, [owner]);

  function start(target: BrowserStep, focused: () => boolean, sameBrowser = false) {
    const signal = signalForAccount();
    const current = () => !!signal && !signal.aborted && focused();
    async function present() {
      if (!workspaceId || !current() || presenting.current) return;
      presenting.current = true;
      setPending(target);
      let dismissed = false;
      const opened = await openSetupPage(auth, target, undefined, {
        signal, workspaceId, current, sameBrowser, onDismiss: () => { dismissed = true; },
      });
      presenting.current = false;
      setPending(undefined);
      if (!current() || dismissed) return;
      if (target === 'assistant') {
        if (opened && !sameBrowser) returning.current = true;
        else setAttempt(owner);
      }
      // The external browser refreshes through the foreground listeners
      // on return. Avoid an intermediate read as the phone switches apps.
      if (opened && (target === 'inbox' || sameBrowser)) refresh();
      if (!opened) Alert.alert('Couldn’t open setup', 'Check your connection and try again.', [
        { text: 'Cancel', style: 'cancel' }, { text: 'Try again', onPress: () => void present() },
      ]);
    }
    void present();
  }
  return { start, pending, attemptedAssistant: attempt === owner };
}
