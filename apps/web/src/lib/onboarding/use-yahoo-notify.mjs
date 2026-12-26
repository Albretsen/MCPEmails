'use client';

import { useState } from 'react';

/**
 * "Email me if Yahoo sign-in opens", shared by the onboarding inbox step and
 * the dashboard connect modal. status: idle | saving | done | error. 'done' only
 * after the server saved the request.
 */
export function useYahooNotify(provider) {
  const [status, setStatus] = useState('idle');
  const request = async () => {
    if (status === 'saving' || status === 'done') return;
    setStatus('saving');
    try {
      const res = await fetch('/api/onboarding/yahoo-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });
      setStatus(res.ok ? 'done' : 'error');
    } catch {
      setStatus('error');
    }
  };
  return { status, request };
}
