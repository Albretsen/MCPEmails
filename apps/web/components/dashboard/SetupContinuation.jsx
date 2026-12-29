'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ContinueInApp, useSetupAvailable } from '../phone/ContinueInApp';
import { supportsSetupAssistant } from '../phone/continue-setup.mjs';
import { fetchOnboardingStatus } from '../onboarding/useOnboardingStatus';

// Only the authenticated dashboard provides this. The same inbox component
// also runs inside OAuth consent and inside the app's own browser task.
export const SetupContinuation = createContext(null);

export function useSetupContinuation({ surface, assistant, enabled, setupStatus, inboxes, onConnected, refreshStatus }) {
  const context = useContext(SetupContinuation);
  const [started, setStarted] = useState(false);
  const pending = useRef(null);
  const inboxStep = !!onConnected;
  const eligible = useSetupAvailable() && enabled && context?.surface === surface &&
    (surface !== 'setup' || (setupStatus?.workspaceId === context.workspaceId && setupStatus.viewerId === context.userId)) &&
    (inboxStep ? context.canAddInbox : supportsSetupAssistant(assistant));
  const offered = eligible && !started;
  useEffect(() => () => { pending.current = null; }, [offered, context?.userId, context?.workspaceId]);

  if (!offered) return { eligible };
  const { userId, workspaceId, refresh } = context;
  // Once the user types, chooses a provider, copies a value or follows a
  // guide, leave them on that path even if they clear the field afterwards.
  const begin = event => {
    if (event.type === 'click' && !event.target.closest('button, a, summary')) return;
    pending.current = null;
    if (event.target.closest('[data-continue-in-app]')) return;
    setStarted(true);
  };

  const returned = async () => {
    // The setup dialog already polls the assistant handshake on focus.
    if (!inboxStep) {
      if (surface === 'guide') refresh();
      return;
    }
    // Switching apps alone proves nothing. A late response must not close a
    // form that the user has started editing or a newly opened dialog.
    const request = {};
    pending.current = request;
    const current = next => pending.current === request &&
      next?.workspaceId === workspaceId && next.viewerId === userId;
    const known = setupStatus?.inboxes?.items ?? inboxes;
    const count = setupStatus?.inboxes?.count ?? known.length;
    const added = next => {
      const box = next.newestActiveInbox;
      if (!box?.id || !(next.inboxes?.count > count) || known.some(item => item.id === box.id)) return false;
      // Both lists may be empty after a failed read. Setup also caps the
      // displayed items. Only trust a creation after the server snapshot.
      const readAt = surface === 'setup' ? setupStatus.serverTime : context.inboxesReadAt;
      return Date.parse(box.createdAt) > Date.parse(readAt);
    };
    let next;
    try {
      next = refreshStatus
        ? await refreshStatus({ inboxReturn: true, accept: result => current(result) && added(result) })
        : await fetchOnboardingStatus({ inboxReturn: true });
    } catch { return; }
    if (!current(next)) return;
    if (added(next)) onConnected(next);
    if (surface === 'connect') refresh();
  };

  return {
    eligible,
    // Input bubbles after the field receives its edit. Updating the parent
    // in capture can reset a controlled input before React handles the first key.
    webActions: { onInput: begin, onClickCapture: begin, onCopyCapture: begin },
    control: <ContinueInApp step={inboxStep ? 'inbox' : 'assistant'} assistant={assistant}
      userId={userId} workspaceId={workspaceId} onReturn={returned} />,
  };
}
