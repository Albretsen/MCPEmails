'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ContinueInApp, useSetupAvailable } from '../phone/ContinueInApp';
import { supportsSetupAssistant } from '../phone/continue-setup.mjs';
import { fetchOnboardingStatus } from '../onboarding/useOnboardingStatus';

// Only the authenticated dashboard provides this. The same inbox component
// also runs inside OAuth consent and inside the app's own browser task.
export const SetupContinuation = createContext(null);

export function useSetupContinuation({ surface, assistant, enabled, statusWorkspaceId, inboxes, onConnected, refreshStatus }) {
  const context = useContext(SetupContinuation);
  const [started, setStarted] = useState(false);
  const pending = useRef(null);
  const inboxStep = !!onConnected;
  const eligible = useSetupAvailable() && enabled && context?.surface === surface &&
    (surface !== 'setup' || statusWorkspaceId === context.workspaceId) &&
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
    const current = next => pending.current === request && next?.workspaceId === workspaceId;
    const added = next => next.inboxes?.items?.some(box =>
      box.status === 'active' && !inboxes.some(known => known.id === box.id));
    let next;
    try {
      next = refreshStatus
        ? await refreshStatus(result => current(result) && added(result))
        : await fetchOnboardingStatus();
    } catch { return; }
    if (!current(next)) return;
    if (added(next)) onConnected(next);
    if (surface === 'connect') refresh();
  };

  return {
    eligible,
    webActions: { onInputCapture: begin, onClickCapture: begin, onCopyCapture: begin },
    control: <ContinueInApp step={inboxStep ? 'inbox' : 'assistant'} assistant={assistant}
      userId={userId} workspaceId={workspaceId} onReturn={returned} />,
  };
}
