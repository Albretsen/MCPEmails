import { t } from '../i18n/index.ts';
import { useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { showAlert } from '../ui/alert';
import type { useAuth } from '../auth/useAuth';
import { decisionForeground } from '../approval/foreground';
import { useBrowserLifetime } from './useBrowserLifetime';
import { AssistantCache } from './useAssistantStatus';
import type { AssistantResult } from './assistantStatus';
import { verifyInboxAttempt } from './inboxAttempt';
import { verifyAssistantAttempt } from './assistantAttempt';
import { openSetupPage } from './services';

export type BrowserStep = 'inbox' | 'assistant';

// One presentation across all entry points. A return is a cue to read the
// server, never confirmation that a mailbox or assistant was connected.
export function useSetupBrowser(auth: ReturnType<typeof useAuth>, workspaceId: string | undefined, refresh: () => void) {
  const signalForAccount = useBrowserLifetime(auth, workspaceId);
  const session = useContext(AssistantCache);
  const cache = session?.userId === auth.userId && session?.environment === auth.environment ? session : null;
  const [pending, setPending] = useState<BrowserStep>();
  const presenting = useRef(false);
  const [attempt, setAttempt] = useState<string>();
  const owner = auth.userId + '/' + workspaceId;
  const returning = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') {
        const run = returning.current;
        returning.current = undefined;
        run?.();
      }
    });
    return () => { returning.current = undefined; listener.remove(); };
  }, [owner]);

  function start(target: BrowserStep, focused: () => boolean, externalAssistant = false, assistantClient?: string) {
    const signal = signalForAccount();
    const current = () => !!signal && !signal.aborted && focused();
    async function present() {
      if (!workspaceId || !current() || presenting.current) return;
      presenting.current = true;
      setPending(target);
      const assistant = target === 'assistant';
      let dismissed = false;
      let verified = false;
      let receipt: AssistantResult | undefined;
      if (assistant) cache?.beginSetup(workspaceId);
      const opened = await openSetupPage(auth, target, undefined, {
        signal, workspaceId, current, externalAssistant, assistantClient,
        verifyInbox: !assistant ? (abort, until, attempt, once) => verifyInboxAttempt(auth, workspaceId, abort, until, attempt, once) : undefined,
        onRetry: () => void present(),
        onDismiss: () => { dismissed = true; },
        onAssistantAttempt: id => cache?.expectSetup(workspaceId, id),
        verifyAssistant: (id, cancel, until) => verifyAssistantAttempt(auth, workspaceId, id, cancel,
          () => decisionForeground(() => !cancel.aborted && current()).catch(() => false), until, undefined, result => { receipt = result; }),
        onVerified: () => { verified = true; },
      });
      presenting.current = false;
      setPending(undefined);
      if (signal?.aborted) return;
      if (assistant) {
        cache?.endSetup(workspaceId, verified ? receipt : undefined);
        setAttempt(verified ? undefined : owner);
      }
      const update = () => {
        if (signal?.aborted) return;
        if (assistant) void cache?.refresh(workspaceId, true);
        refresh();
      };
      // The external browser returns immediately on launch. Wait for the
      // foreground event before reading either authenticated endpoint.
      if (opened || dismissed || verified) {
        if ((externalAssistant && opened) || AppState.currentState !== 'active') returning.current = update;
        else update();
      }
      if (!current() || dismissed) return;
      if (!opened) showAlert(t('Couldn’t open setup'), t('Check your connection and try again.'), [
        { text: t('Cancel'), style: 'cancel' }, { text: t('Try again'), onPress: () => void present() },
        ...(assistant && !externalAssistant ? [{ text: t('Open in external browser'), onPress: () => { if (current()) start('assistant', focused, true, assistantClient); } }] : []),
      ]);
    }
    void present();
  }
  return { start, pending, attemptedAssistant: attempt === owner };
}
