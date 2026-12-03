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
 *  - A failed refresh keeps the cached copy on screen. For 'settled' data the
 *    error only shows when there is no copy at all. For 'live' data a failed
 *    refresh also reports `error` (the copy is unverified, and its actions
 *    stay off), so the panel's own error line and retry button show above it.
 *  - `isFresh` expires when the tab has been hidden for a minute or more; the
 *    focus refresh that follows makes it fresh again.
 *
 * Not for: actions (checkout, portal, test sends), secrets, anything POSTed.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import useSWR, { SWRConfig, useSWRConfig, unstable_serialize } from 'swr';

/** How often 'live' data refreshes while the page is visible. */
export const LIVE_REFRESH_MS = 30_000;
/** Two mounts of the same key inside this window share one request. */
const DEDUPE_MS = 2_000;
/** A tab hidden this long comes back with every copy marked not fresh. */
const HIDDEN_STALE_MS = 60_000;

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
  // When this dashboard mounted (not when the bundle loaded: leaving the
  // dashboard and coming back starts a new visit).
  const [loadedAt] = useState(() => Date.now());
  // Copies fetched before this time are not fresh: set when the tab comes
  // back after being hidden for HIDDEN_STALE_MS or more.
  const [staleBefore, setStaleBefore] = useState(0);
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : null;
    const onChange = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
      } else if (hiddenAt !== null) {
        if (Date.now() - hiddenAt >= HIDDEN_STALE_MS) setStaleBefore(Date.now());
        hiddenAt = null;
      }
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  const value = useMemo(() => ({ workspaceId, fetchedAt, loadedAt, staleBefore }), [workspaceId, fetchedAt, loadedAt, staleBefore]);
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
  const isFresh = swr.data !== undefined && stamp >= Math.max(mountedAt - DEDUPE_MS, ctx.staleBefore);
  // Settled: a failed refresh is silent while there is a copy. Live: it is
  // reported, because the copy is unverified and its actions stay disabled;
  // the panel's error line gives the user a retry instead of dead buttons.
  const showError = swr.error !== undefined
    && (swr.data === undefined || (tier === 'live' && !isFresh));
  return {
    data: swr.data,
    error: showError ? swr.error : undefined,
    isLoading: swr.data === undefined && !swr.error && key !== null,
    isRefreshing,
    isFresh,
    mutate: swr.mutate,
  };
}

/** When this dashboard visit started (per mount of DashboardDataProvider). */
export function useDashboardLoadedAt() {
  const ctx = useContext(Ctx);
  // Outside a provider (a standalone test render), fall back to mount time.
  const [fallback] = useState(() => Date.now());
  return ctx?.loadedAt ?? fallback;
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
 * Fill the cache for every page the user may open next, right after the
 * dashboard's first paint, so a sidebar click almost always finds its data
 * already here. Bandwidth is not the concern: a page that renders at once is.
 * Only fills keys with no copy and nothing in flight; never overwrites or
 * races a page's own request. Failures are ignored (the page fetches on open
 * as usual). Live data prefetched here still refreshes when its page opens,
 * and its actions wait for that refresh.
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
        const serialized = unstable_serialize(key);
        // Skip what is cached or already being fetched (a panel the user
        // opened directly): a mutate would discard that panel's own request.
        const busy = (state) => state?.data !== undefined || state?.isValidating === true;
        if (busy(cache.get(serialized))) continue;
        fetchDashboardJson(path).then((data) => {
          // Fill only a still-empty, idle slot; never overwrite or race.
          if (busy(cache.get(serialized))) return;
          ctx.fetchedAt.set(JSON.stringify(key), Date.now());
          mutate(key, data, { revalidate: false });
        }).catch(() => {});
      }
    };
    // After the first paint, without waiting for the browser to go idle (a
    // busy page might never be idle before the first click).
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const id = window.requestIdleCallback(run, { timeout: 300 });
      return () => window.cancelIdleCallback?.(id);
    }
    const id = setTimeout(run, 50);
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

// ---------------------------------------------------------------------------
// Layout memory: a loading region keeps the height it last had.
//
// A placeholder that guesses the final height is wrong whenever the guess is
// (an approvals queue that turns out empty, three runs instead of one), and
// the page jumps. StableBlock remembers, per workspace and region, the height
// the loaded content last rendered at, and reserves exactly that while it
// loads. Only a number is stored (localStorage), never content.
// ---------------------------------------------------------------------------

const HEIGHT_PREFIX = 'mcpe.h.';
const noopSubscribe = () => () => {};

function readHeight(storeKey) {
  try {
    const raw = window.localStorage.getItem(storeKey);
    if (raw === null) return null;
    const n = Number(raw);
    // 0 is a real memory: the block loaded empty last time, so reserve nothing.
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

function writeHeight(storeKey, height) {
  try {
    if (height >= 0) window.localStorage.setItem(storeKey, String(Math.round(height)));
  } catch { /* storage full or blocked: the next load falls back to the skeleton */ }
}

/**
 * Wrap a region whose content depends on fetched data.
 *
 *   <StableBlock id="approvals-queue" loading={isLoading} skeleton={<Rows/>}>
 *     ...loaded content...
 *   </StableBlock>
 *
 * While `loading`, renders `skeleton` inside a box of the remembered height
 * (clipped, so a taller skeleton never pushes the page), or at the skeleton's
 * own height on the very first load ever. Once loaded, it records the height
 * the content renders at, for next time. Keep everything that does not
 * depend on the data (card, title, table head) OUTSIDE the block.
 */
export function StableBlock({ id, loading, skeleton = null, children, className, style }) {
  const ctx = useContext(Ctx);
  const storeKey = `${HEIGHT_PREFIX}${ctx?.workspaceId ?? 'none'}.${id}`;
  // Server render and hydration use no memory (the server has none); the
  // client then re-renders with it before paint of any later navigation.
  const remembered = useSyncExternalStore(noopSubscribe, () => readHeight(storeKey), () => null);
  const ref = useRef(null);

  useEffect(() => {
    if (loading) return undefined;
    const el = ref.current;
    if (!el) return undefined;
    writeHeight(storeKey, el.getBoundingClientRect().height);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => writeHeight(storeKey, el.getBoundingClientRect().height));
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading, storeKey]);

  if (loading) {
    return (
      <div
        className={className}
        aria-busy="true"
        data-stable-block={id}
        style={{ ...style, ...(remembered !== null ? { height: remembered, overflow: 'hidden' } : null) }}
      >
        {skeleton}
      </div>
    );
  }
  return <div ref={ref} className={className} style={style} data-stable-block={id}>{children}</div>;
}

/** Shimmer lines for a skeleton: `widths` in % or px, one bar per line. */
export function SkeletonLines({ widths = ['60%', '40%'], height = 12, gap = 10, padding = 0 }) {
  return (
    <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap, padding }}>
      {widths.map((w, i) => <span key={i} className="sk" style={{ width: w, height }} />)}
    </div>
  );
}

/**
 * Skeleton body rows for a table whose <thead> stays rendered: `columns`
 * widths per cell, `rows` count. Same cell padding as `.tbl` / `.data-table`.
 */
export function SkeletonTableRows({ columns, rows = 3, cellHeight = 14 }) {
  return (
    <tbody aria-hidden="true">
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r}>
          {columns.map((w, c) => (
            <td key={c}>{w ? <span className="sk" style={{ width: w, height: cellHeight }} /> : null}</td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}
