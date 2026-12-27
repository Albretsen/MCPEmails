'use client';

import { useCallback, useEffect, useState } from 'react';

/** How long the provider's page may take before the form is handed back. */
export const LEAVE_MS = 8000;

/** The provider a person left for, so a page that was rebuilt still knows. */
const LEFT_KEY = 'mcpe-social-sign-in';

const NAMES = { google: 'Google', microsoft: 'Microsoft', github: 'GitHub' };

function store(provider) {
  try {
    if (provider) window.sessionStorage.setItem(LEFT_KEY, provider);
    else window.sessionStorage.removeItem(LEFT_KEY);
  } catch {
    // No storage: only the note after a rebuilt page is lost.
  }
}

/** The provider this tab left for, when Back brought it here again. */
function cameBackFrom() {
  try {
    const provider = window.sessionStorage.getItem(LEFT_KEY);
    const [entry] = window.performance.getEntriesByType('navigation');
    return entry?.type === 'back_forward' && Object.hasOwn(NAMES, provider) ? provider : null;
  } catch {
    return null;
  }
}

/**
 * The Google, Microsoft and GitHub buttons on /signup and /login.
 *
 * A click disables the whole form while the browser leaves. Where the
 * provider's page does not load (Google in mainland China), the browser stays,
 * or the person comes back to a page the browser kept as it was, and the form
 * stayed disabled for good. So it is handed back when the page is shown again,
 * and after LEAVE_MS without leaving; `stalled` then holds the provider's name
 * for the line next to the buttons.
 *
 * @returns {{ loading: string | null, stalled: string | null, leave: (provider: string, url: string) => void }}
 */
export function useSocialSignIn() {
  const [loading, setLoading] = useState(null); // null | 'google' | 'microsoft' | 'github'
  const [stalled, setStalled] = useState(null);

  const giveBack = useCallback((provider) => {
    store(null);
    setLoading(null);
    setStalled(provider);
  }, []);

  useEffect(() => {
    const provider = cameBackFrom();
    store(null);
    // A browser-only read, once, after mount: the server can not know it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (provider) setStalled(provider);
  }, []);

  useEffect(() => {
    if (!loading) return undefined;
    const shown = (event) => { if (event.persisted) giveBack(loading); };
    const timer = setTimeout(() => giveBack(loading), LEAVE_MS);
    window.addEventListener('pageshow', shown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pageshow', shown);
    };
  }, [loading, giveBack]);

  // After the wait the browser is still trying to open the provider, and its
  // error page would replace the form. Going to a field ends the attempt; until
  // then a slow connection may still get there.
  useEffect(() => {
    if (!stalled) return undefined;
    const stay = (event) => {
      if (!event.target.matches?.('input')) return;
      window.stop();
      done();
    };
    const done = () => {
      document.removeEventListener('focusin', stay);
      document.removeEventListener('input', stay);
    };
    document.addEventListener('focusin', stay);
    document.addEventListener('input', stay);
    return done;
  }, [stalled]);

  const leave = useCallback((provider, url) => {
    setStalled(null);
    setLoading(provider);
    store(provider);
    window.location.href = url;
  }, []);

  return { loading, stalled: stalled && NAMES[stalled], leave };
}
