'use client';

import { useEffect, useRef } from 'react';

export default function HomeExposure({ arm }: { arm: string }) {
  const sent = useRef('');
  useEffect(() => {
    function record() {
      if (document.visibilityState !== 'visible' || sent.current === arm) return;
      document.removeEventListener('visibilitychange', record);
      sent.current = arm;
      void fetch('/api/home-pilot/' + arm, { method: 'POST', keepalive: true }).catch(() => {});
    }
    if (sent.current !== arm) document.addEventListener('visibilitychange', record);
    record();
    return () => document.removeEventListener('visibilitychange', record);
  }, [arm]);
  return null;
}
