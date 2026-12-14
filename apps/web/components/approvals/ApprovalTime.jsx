'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { useLocale } from 'next-intl';

const noopSubscribe = () => () => {};

// A reviewer can leave the dialog open past the requested time. At that
// point the dispatcher treats approval as an immediate send.
export function useScheduledSend(iso) {
  const at = Date.parse(iso);
  const subscribe = useCallback((notify) => {
    if (!(at > Date.now())) return () => {};
    let timer;
    const check = () => {
      const remaining = at - Date.now();
      if (remaining <= 0) notify();
      else timer = setTimeout(check, Math.min(remaining, 2147483647));
    };
    check();
    return () => clearTimeout(timer);
  }, [at]);
  return useSyncExternalStore(subscribe, () => at > Date.now(), () => Number.isFinite(at));
}

// Use an explicit UTC time until the browser's own timezone is available.
export function LocalTime({ iso, fallback }) {
  const locale = useLocale();
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  if (!iso) return <>{fallback}</>;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return <>{fallback}</>;
  return (
    <time dateTime={iso}>
      {isClient
        ? parsed.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'long' })
        : `${parsed.toISOString().slice(0, 16).replace('T', ' ')} UTC`}
    </time>
  );
}
