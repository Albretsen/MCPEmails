'use client';

/*
 * One client cache for the dashboard's own reads (SWR).
 *
 * Why: the sidebar switches pages on the client, but each panel used to fetch
 * on mount and keep nothing, so every visit started empty and filled in a
 * moment later. Now a panel shows the last copy at once and refreshes it in
 * the background.
 *
 * The rules every panel follows:
 *
 *  - Always refresh. Every mount revalidates, and so does coming back to the
 *    tab (from Stripe, another tab, the mail client). A cached copy is only
 *    ever a head start, never the answer.
 *  - Two kinds of data:
 *      'settled'  changes only when this user changes it (settings, recipient
 *                 lists, webhooks, automations, referral facts). Cached copy
 *                 shows at once.
 *      'live'     changes without this user (approvals queue, sign-in
 *                 sessions, workflow runs, onboarding progress, audit log).
 *                 Cached copy shows at once, also polls while the page is
 *                 visible, and `isFresh` is false until this visit has fetched
 *                 it. Anything a user can act on in live data (approve, sign
 *                 out a session, cancel a run) waits for `isFresh`.
 *  - No jumps. Before the first copy arrives a panel shows a placeholder of
 *    about the same height, never its empty-state copy ("No webhooks yet")
 *    that the real data then replaces. A refresh that returns the same data
 *    does not re-render (SWR compares by value).
 *  - Saves write through: after a change, `mutate(next)` with the server's
 *    answer so going back never shows the old value.
 *  - Memory only. Nothing goes to localStorage or sessionStorage, and keys
 *    carry the workspace id, so one workspace never sees another's rows.
 *  - A failed refresh keeps the cached copy on screen; the error only shows
 *    when there is no copy at all.
 *
 * Not for: actions (checkout, portal, test sends), secrets, anything POSTed.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import useSWR, { SWRConfig, useSWRConfig, unstable_serialize } from 'swr';

/** How often 'live' data refreshes while the page is visible. */
export const LIVE_REFRESH_MS = 30_000;
/** Two mounts of the same key inside this window share one request. */
const DEDUPE_MS = 2_000;

export class DashboardFetchError extends Error {
  constructor(status, body) {
    super(`GET failed with ${status}`);
    this.status = status;
    this.body = body;
  }
}

/** GET a dashboard API route as JSON. Throws DashboardFetchError on a non-2xx. */
export async function fetchDashboardJson(path) {
  const res = await fetch(path, { cache: 'no-store' });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new DashboardFetchError(res.status, body);
  return body;
}

const Ctx = createContext(null);

function keyFor(workspaceId, path) {
  return path ? [path, workspaceId ?? 'none'] : null;
}

/**
 * Wraps the dashboard. One cache per mount of the dashboard (so tests and a
 * full reload start clean); keys carry the workspace id.
 */
export function DashboardDataProvider({ workspaceId = null, children }) {
  const [cache] = useState(() => new Map());
  // When each key last arrived from the server, for `isFresh`.
  const [fetchedAt] = useState(() => new Map());
  const value = useMemo(() => ({ workspaceId, fetchedAt }), [workspaceId, fetchedAt]);
  const config = useMemo(() => ({
    provider: () => cache,
    fetcher: async (key) => {
      const data = await fetchDashboardJson(key[0]);
      fetchedAt.set(JSON.stringify(key), Date.now());
      return data;
    },
    revalidateOnMount: true,
    revalidateIfStale: true,
    revalidateOnFocus: true,
    revalidateOnReconnect: true,
    dedupingInterval: DEDUPE_MS,
    focusThrottleInterval: 5_000,
    keepPreviousData: false,
    errorRetryCount: 2,
    onErrorRetry: (error, _key, _config, revalidate, { retryCount }) => {
      // A 4xx will not fix itself by asking again.
      if (error?.status && error.status >= 400 && error.status < 500) return;
      if (retryCount >= 2) return;
      setTimeout(() => revalidate({ retryCount }), 2_000 * (retryCount + 1));
    },
  }), [cache, fetchedAt]);
  return (
    <Ctx.Provider value={value}>
      <SWRConfig value={config}>{children}</SWRConfig>
    </Ctx.Provider>
  );
}

/**
 * Read a dashboard GET route through the shared cache.
 *
 * @param {string|null} path  API path incl. query string; null skips the fetch.
 * @param {{ tier?: 'settled'|'live', refreshMs?: number }} [options]
 * @returns {{
 *   data: any,            // last known copy (cached or fresh), undefined before the first
 *   error: any,           // only set when there is no data to show
 *   isLoading: boolean,   // no copy yet: show a same-height placeholder
 *   isRefreshing: boolean,// a background refresh is running
 *   isFresh: boolean,     // data was fetched during this visit (gate actions on live data)
 *   mutate: Function,     // mutate(next, { revalidate }) writes through the cache
 * }}
 */
export function useDashboardData(path, { tier = 'settled', refreshMs } = {}) {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useDashboardData needs <DashboardDataProvider> (DashboardApp has one; standalone tests must wrap it).');
  const key = keyFor(ctx.workspaceId, path);
  const [mountedAt] = useState(() => Date.now());
  const swr = useSWR(key, {
    refreshInterval: tier === 'live' ? (refreshMs ?? LIVE_REFRESH_MS) : 0,
    refreshWhenHidden: false,
  });
  // Reading isValidating subscribes this hook to it, so `isFresh` updates even
  // when the refresh returns identical data.
  const isRefreshing = swr.isValidating;
  const stamp = key ? ctx.fetchedAt.get(JSON.stringify(key)) ?? 0 : 0;
  const isFresh = swr.data !== undefined && stamp >= mountedAt - DEDUPE_MS;
  return {
    data: swr.data,
    error: swr.data === undefined ? swr.error : undefined,
    isLoading: swr.data === undefined && !swr.error && key !== null,
    isRefreshing,
    isFresh,
    mutate: swr.mutate,
  };
}

/**
 * Mutate another panel's cached read (e.g. after a save that changes it).
 * `refreshDashboardData(path)` revalidates; pass data to set it.
 */
export function useDashboardMutate() {
  const ctx = useContext(Ctx);
  const { mutate } = useSWRConfig();
  return useCallback((path, ...args) => mutate(keyFor(ctx?.workspaceId, path), ...args), [ctx?.workspaceId, mutate]);
}

/**
 * Warm the cache for pages the user has not opened yet, once the browser is
 * idle after the dashboard loads. Only fills keys that have no copy; never
 * overwrites. Failures are ignored (the page fetches on open as usual).
 */
export function usePrefetchDashboardData(paths) {
  const ctx = useContext(Ctx);
  const { cache, mutate } = useSWRConfig();
  const done = useRef(false);
  const list = paths.filter(Boolean).join('\n');
  useEffect(() => {
    if (done.current || !ctx || !list) return undefined;
    const run = () => {
      done.current = true;
      for (const path of list.split('\n')) {
        const key = keyFor(ctx.workspaceId, path);
        if (cache.get(unstable_serialize(key))?.data !== undefined) continue;
        mutate(key, (async () => {
          const data = await fetchDashboardJson(path);
          ctx.fetchedAt.set(JSON.stringify(key), Date.now());
          return data;
        })(), { revalidate: false, populateCache: true }).catch(() => {});
      }
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const id = window.requestIdleCallback(run, { timeout: 3_000 });
      return () => window.cancelIdleCallback?.(id);
    }
    const id = setTimeout(run, 1_500);
    return () => clearTimeout(id);
  }, [ctx, cache, mutate, list]);
}

/** A neutral block of about the panel's final height, for the first load. */
export function DataPlaceholder({ height = 64, testId }) {
  return (
    <div
      data-testid={testId}
      aria-busy="true"
      style={{ height, borderRadius: 10, background: 'var(--bg-sunken)', opacity: 0.6 }}
    />
  );
}
