/**
 * Stale-while-revalidate cache for the inbox settings panel's own GETs:
 * folders, Send As aliases, AI instructions and the workspace-instructions
 * opt-in. Keyed by URL, so per inbox.
 *
 * The panel prefetches these the moment it opens, so a tab shows its data at
 * once instead of a loading row. An editor that mounts with a cached value
 * shows it and refreshes in the background; its own saves write back here, so
 * reopening the panel never shows a value older than the last save.
 *
 * Only the panel opts in (`cache` prop). The legacy modal loads as it always
 * did. The cache lives for the page's life and holds nothing a reload would
 * not fetch again.
 */

const entries = new Map();
const inflight = new Map();

/** The cached body for `url`, or undefined. */
export function peekSettings(url) {
  return entries.has(url) ? entries.get(url) : undefined;
}

/** Record what an editor now holds (after a load or a save). */
export function storeSettings(url, data) {
  if (data === undefined || data === null) return;
  entries.set(url, data);
}

/**
 * GET `url` once, however many callers ask at the same time. Resolves with the
 * JSON body and caches it; rejects with Error(body.error || 'load'), the shape
 * the editors already map to their messages.
 */
export function loadSettings(url) {
  if (inflight.has(url)) return inflight.get(url);
  const request = fetch(url)
    .then(async (res) => {
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof body.error === 'string' ? body.error : 'load');
      entries.set(url, body);
      return body;
    })
    .finally(() => inflight.delete(url));
  inflight.set(url, request);
  return request;
}

/** Fire-and-forget warm-up. A failure is left for the editor to show. */
export function prefetchSettings(url) {
  loadSettings(url).catch(() => {});
}

/** Tests only. */
export function clearSettingsCache() {
  entries.clear();
  inflight.clear();
}

export const inboxSettingsUrls = (inboxId) => {
  const base = `/api/inboxes/${encodeURIComponent(inboxId)}`;
  return {
    folders: `${base}/folders`,
    sendAs: `${base}/send-as`,
    instructions: `${base}/instructions`,
    visibility: `${base}/visibility`,
  };
};
