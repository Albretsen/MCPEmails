'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { startVisiblePoll } from '@/lib/polling/visible-poll';

/**
 * The live OnboardingStatus (src/lib/onboarding/status.ts) for the /onboarding
 * panels. One instance lives in OnboardingApp and is handed to every step as
 * `status`, `refreshStatus` and `setPolling`.
 *
 *   refreshStatus(options) fetch GET /api/onboarding/status now; resolves to
 *                          the new status (or the old one on failure). For
 *                          guarded reads, reject stale results before writing
 *                          shared state and return null on rejection or error.
 *   setPolling(cadence)    start polling; `cadence(elapsedMs)` returns the
 *                          delay before the next poll in ms, or null to stop.
 *                          setPolling(null) stops. Polls only while the tab is
 *                          visible (visible-poll.ts), and at once when the
 *                          window gets focus back (a desktop app in front
 *                          leaves the tab visible). `adaptiveCadence` is the
 *                          default: 1.5 s for 3 min, 5 s to 10 min, then 15 s,
 *                          stop after 60 min.
 *
 * The wait step (WP-F) owns when to poll; nothing polls by default.
 */

/** Fast while someone is most likely watching, then slower, listening for an hour. */
export function adaptiveCadence(elapsedMs) {
  if (elapsedMs < 3 * 60 * 1000) return 1500;
  if (elapsedMs < 10 * 60 * 1000) return 5000;
  if (elapsedMs < 60 * 60 * 1000) return 15000;
  return null;
}

export async function fetchOnboardingStatus({ inboxReturn = false } = {}) {
  const res = await fetch('/api/onboarding/status', {
    cache: 'no-store', credentials: 'same-origin',
    ...(inboxReturn ? { headers: { 'x-mcpemails-inbox-return': '1' } } : {}),
  });
  if (!res.ok) throw new Error(`status ${res.status}`);
  return res.json();
}

export function useOnboardingStatus(initialStatus) {
  const [status, setStatus] = useState(initialStatus ?? null);
  const statusRef = useRef(status);
  const pollRef = useRef(null);

  const refreshStatus = useCallback(async ({ accept, inboxReturn } = {}) => {
    try {
      const next = await fetchOnboardingStatus({ inboxReturn });
      // The active account or workspace may have changed in a different tab.
      const previous = statusRef.current;
      if (previous?.workspaceId && previous.workspaceId !== next.workspaceId) return null;
      if (previous?.viewerId && previous.viewerId !== next.viewerId) return null;
      if (accept && !accept(next)) return null;
      statusRef.current = next;
      setStatus(next);
      return next;
    } catch {
      return accept ? null : statusRef.current;
    }
  }, []);

  const setPolling = useCallback((cadence) => {
    pollRef.current?.stop();
    pollRef.current = null;
    if (typeof cadence !== 'function') return;
    const startedAt = Date.now();
    let stopped = false;
    const poll = startVisiblePoll({
      immediate: true,
      poll: async () => {
        await refreshStatus();
        if (cadence(Date.now() - startedAt) === null) {
          stopped = true;
          poll.stop();
        }
      },
      // Read after each poll; an elapsed time past the cadence's end stops in poll().
      intervalMs: () => (stopped ? 60_000 : cadence(Date.now() - startedAt) ?? 60_000),
    });
    pollRef.current = poll;
  }, [refreshStatus]);

  useEffect(() => {
    const onFocus = () => pollRef.current?.now();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      pollRef.current?.stop();
    };
  }, []);

  return { status, refreshStatus, setPolling };
}
