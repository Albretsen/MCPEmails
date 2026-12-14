/** Next inlines the public environment at build time. */
export function posthogKey(value: string | undefined = process.env.NEXT_PUBLIC_POSTHOG_KEY): string | null {
  if (process.env.NEXT_PUBLIC_APP_ENV === 'staging' || process.env.APP_ENV === 'staging') return null;
  return value?.trim() || null;
}

type Start = () => () => void;

/**
 * Wait for load and idle before fetching optional analytics. Wait for idle
 * again after the chunks arrive, since the user may be busy by then. Never
 * force an idle deadline. Older browsers get a delayed task after load.
 */
export function schedulePostHog(
  browser: Window,
  key: string | null,
  load: (key: string) => Promise<Start>,
): (() => void) | undefined {
  if (!key) return;

  let cancelled = false;
  let cancelPending: (() => void) | undefined;
  let unsubscribe: (() => void) | undefined;

  // Swallow only failures within this optional analytics lifecycle.
  function quietly(task: () => void) {
    try { task(); } catch { /* No logging, retries or user-visible errors. */ }
  }

  function idle(task: () => void) {
    if (cancelled) return;
    const run = () => {
      cancelPending = undefined;
      if (!cancelled) quietly(task);
    };
    if (typeof browser.requestIdleCallback === 'function') {
      const id = browser.requestIdleCallback(run);
      cancelPending = () => browser.cancelIdleCallback(id);
    } else {
      const id = browser.setTimeout(run, 1000);
      cancelPending = () => browser.clearTimeout(id);
    }
  }

  const afterLoad = () => quietly(() => idle(() => {
    void load(key).then(start => {
      idle(() => { unsubscribe = start(); });
    }).catch(() => { /* Optional chunk unavailable. */ });
  }));

  try {
    const nav = browser.navigator as Navigator & { connection?: { saveData?: boolean }; globalPrivacyControl?: boolean };
    if (nav.connection?.saveData || nav.globalPrivacyControl || nav.doNotTrack === '1') return;
    if (browser.document.readyState === 'complete') afterLoad();
    else browser.addEventListener('load', afterLoad, { once: true });
  } catch { return; }

  return () => {
    cancelled = true;
    quietly(() => browser.removeEventListener('load', afterLoad));
    quietly(() => cancelPending?.());
    quietly(() => unsubscribe?.());
  };
}
