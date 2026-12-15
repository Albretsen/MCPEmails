'use client';

import { useSyncExternalStore } from 'react';

function subscribe(update) {
  const observer = new window.MutationObserver(update);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
}

// The head script restores the saved theme before paint. Never persist a
// default from server rendering over that preference during hydration.
export function usePageTheme() {
  const dark = useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === 'dark', () => false);
  function chooseTheme(enabled) {
    const theme = enabled ? 'dark' : 'light';
    document.documentElement.dataset.theme = theme;
    try { window.localStorage.setItem('mcpe-theme', theme); } catch { /* Session only. */ }
  }
  return [dark, chooseTheme];
}
