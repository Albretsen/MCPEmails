'use client';

import { useSyncExternalStore } from 'react';
import { browserLocale, localeFromPath, storedLocale } from '@/i18n/visitor-locale.mjs';

const noopSubscribe = () => () => {};

/**
 * The language of a page with no locale provider around it (the 404 and error
 * pages): the one in the address (/zh/...), else the one the visitor chose,
 * else their browser's, else English.
 *
 * Only the address is known before the browser runs, so the server render is in
 * that language or in English, and React takes over from the same text before
 * it switches. No hydration mismatch, and nothing to wait for.
 *
 * `pathname` is for a page that knows its address on the server too (the 404,
 * through usePathname).
 */
export function useErrorPageLocale(pathname = null) {
  const known = localeFromPath(pathname);
  return useSyncExternalStore(
    noopSubscribe,
    () => known ?? localeFromPath(window.location.pathname) ?? storedLocale() ?? browserLocale() ?? 'en',
    () => known ?? 'en',
  );
}
