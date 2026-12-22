/**
 * On a stale hit Next returns the old section immediately. Keep its loader
 * attached to the request lifetime even after the response has gone out.
 * Only register work on a cache miss or revalidation, never on a fresh hit.
 */
export function trackGrowthLoad<T>(
  section: string,
  load: () => Promise<T>,
  after: (task: Promise<void>) => void,
): Promise<T> {
  const started = Date.now();
  const pending = load();
  try {
    // Next still owns the result, including errors. Register a separate
    // completion signal so a rejection isn't reported twice by after().
    after(pending.then(
      () => {},
      () => {
        // Log the section alone. Cache arguments can contain account details.
        console.warn('[growth] load failed', { section, elapsedMs: Date.now() - started });
      },
    ));
  } catch {
    // No request scope (e.g. scripts). The caller can still await the read.
  }
  return pending;
}

/**
 * Which cache window a growth read belongs to. Part of every cache key.
 *
 * `revalidate` alone does not bound how old an answer is: the first read after
 * expiry gets the OLD payload, whatever its age, and refreshes it behind the
 * response. That was invisible while the wall kiosk re-read everything around
 * the clock. Now that nothing reads until somebody looks (2026-12-22), the
 * first look of the day would have shown last night's numbers. A new window is
 * a new key, so that read waits for current numbers instead.
 */
export function freshnessWindow(nowMs: number, seconds: number): string {
  return String(Math.floor(nowMs / (seconds * 1000)));
}
