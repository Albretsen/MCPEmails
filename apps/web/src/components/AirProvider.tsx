'use client';

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { acquisitionFromLocation } from '@/lib/acquisition-context.mjs';
import { usePathname } from 'next/navigation';

const AirContext = createContext(false);
const SetupContext = createContext<((visible: boolean) => void) | null>(null);

// Setup is part of the journey even when it opens inside the dashboard.
export function useSetupExposure() {
  const setVisible = useContext(SetupContext);
  useEffect(() => {
    setVisible?.(true);
    return () => setVisible?.(false);
  }, [setVisible]);
}

export function useAir() {
  return useContext(AirContext);
}

export function AirProvider({ air, measure, children }: {
  air: boolean;
  measure: boolean;
  children: ReactNode;
}) {
  // One visible exposure per document, never on a Next.js prefetch.
  const pathname = usePathname();
  const sent = useRef(false);
  const [setup, setSetup] = useState(false);
  useEffect(() => {
    if (!measure || sent.current || (pathname.startsWith('/dashboard') && !setup) || /^\/(admin|lab|api|approvals|upload)(\/|$)/.test(pathname)) return;
    function record() {
      if (document.visibilityState !== 'visible' || sent.current) return;
      sent.current = true;
      document.removeEventListener('visibilitychange', record);
      const fields = new URLSearchParams();
      try {
        const url = new URL(window.location.href);
        const referrer = document.referrer ? new URL(document.referrer) : null;
        const { source, landingPath } = acquisitionFromLocation(url, referrer);
        fields.set('source', source);
        fields.set('landing', ['/signup', '/login', '/invoice-collection', '/trust', '/status'].includes(url.pathname)
          ? url.pathname : landingPath);
      } catch { /* Keep the exposure even without acquisition data. */ }
      const submit = () => fetch('/api/air-exposure?revision=2&arm=' + (air ? 'air' : 'control'), {
        method: 'POST', keepalive: true, body: fields, referrerPolicy: 'origin',
      });
      // The visit RPC is idempotent. Retry transient transport failures once.
      void submit().then(response => response.status >= 500, () => true).then(retry => {
        if (retry) setTimeout(() => { void submit().catch(() => {}); }, 750);
      });
    }
    document.addEventListener('visibilitychange', record);
    record();
    return () => document.removeEventListener('visibilitychange', record);
  }, [air, measure, pathname, setup]);
  return (
    <AirContext.Provider value={air}>
      <SetupContext.Provider value={measure ? setSetup : null}>{children}</SetupContext.Provider>
    </AirContext.Provider>
  );
}
