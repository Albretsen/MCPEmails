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
