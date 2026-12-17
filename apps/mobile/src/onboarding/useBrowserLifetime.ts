import { useLayoutEffect, useRef } from 'react';

// Each mounted screen owns its pending presentation. Changing account,
// lock state or workspace also invalidates a callback already in flight.
export function useBrowserLifetime(auth?: { userId: string | null; status: string } | null, workspaceId?: string) {
  const current = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    current.current = controller;
    return () => controller.abort();
  }, [auth?.userId, auth?.status, workspaceId]);
  return () => current.current?.signal;
}
