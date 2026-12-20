'use client';

import { useSyncExternalStore } from 'react';
import { connectorReturn } from '@/lib/auth/connector-return.mjs';

function subscribe(notify) {
  window.addEventListener('hashchange', notify);
  return () => window.removeEventListener('hashchange', notify);
}

function read() {
  return connectorReturn(new URLSearchParams(window.location.hash.slice(1)).get('resume'));
}

export function useConnectorReturn() {
  return useSyncExternalStore(subscribe, read, () => '');
}
