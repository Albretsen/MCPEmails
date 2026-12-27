'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * One POST at a time, to /api/newsletters/<id>/<action>. Keeps the newest view
 * and the next single-use token, both of which every answer carries.
 */
export function useAction({ view: firstView, preview: firstPreview, csrfToken }) {
  const [page, setPage] = useState({ view: firstView, preview: firstPreview, token: csrfToken });
  const [busy, setBusy] = useState(null);
  const lock = useRef(false);

  const run = async (action, id, body) => {
    if (lock.current) return null;
    if (!page.token) return { ok: false, code: 'network' };
    // The token is spent, and what happened is not known: only a reload tells.
    const lost = () => {
      setPage((now) => ({ ...now, token: null }));
      return { ok: false, code: 'network' };
    };
    lock.current = true;
    setBusy(action);
    try {
      const response = await fetch(`/api/newsletters/${id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, csrf_token: page.token }),
      });
      const answer = await response.json().catch(() => null);
      if (!answer) return lost();
      setPage((now) => ({
        view: answer.view ?? now.view,
        preview: answer.view ? (answer.preview ?? null) : now.preview,
        token: answer.csrf_token ?? now.token,
      }));
      return answer;
    } catch {
      return lost();
    } finally {
      lock.current = false;
      setBusy(null);
    }
  };

  return { ...page, busy, run };
}

/** Check only this request. Keep local edits and the token until a confirmed closure. */
export function useRequestClosed(requestId, enabled) {
  const [closedId, setClosedId] = useState(null);
  const closed = Boolean(requestId && closedId === requestId);
  useEffect(() => {
    if (!enabled || !requestId || closed) return;
    let pending;
    const check = async () => {
      if (document.visibilityState !== 'visible') {
        pending?.abort();
        pending = null;
        return;
      }
      if (pending) return;
      const controller = new AbortController();
      pending = controller;
      try {
        const response = await fetch(`/api/newsletters/${requestId}/status`, {
          cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) return;
        const result = await response.json();
        if (!controller.signal.aborted && result.closed === true) setClosedId(requestId);
      } catch {
        // A missed check says nothing about the request. Try again next time.
      } finally {
        if (pending === controller) pending = null;
      }
    };
    const timer = setInterval(check, 15_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      pending?.abort();
      clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [requestId, enabled, closed]);
  return closed;
}

/** The time, moved on every 15 seconds. The first render uses the server's. */
export function useClock(serverNow) {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 15_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, []);
  return now;
}

/** Moves focus to an element once it is on screen, so it is never lost with a button that went away. */
export function useFocus() {
  const nodes = useRef({});
  const [wanted, setWanted] = useState(null);
  useEffect(() => {
    if (wanted) nodes.current[wanted.key]?.focus();
  }, [wanted]);
  return {
    ref: (key) => (node) => { nodes.current[key] = node; },
    focus: (key) => setWanted({ key }),
  };
}
