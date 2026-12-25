import { webOrigin } from '../auth/deployment.ts';

// Asked only after a page could not load. The page is served by another company
// than the account, so when neither answers it is the phone that is offline.
// Slow is not offline: without a clear answer the app doesn't say so.
type Ask = (url: string, options: { method: string; signal: AbortSignal }) => Promise<unknown>;
export async function isOffline(ask: Ask = fetch, wait = 4000) {
  const controller = new AbortController();
  let late = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>(done => {
    timer = setTimeout(() => { late = true; controller.abort(); done(); }, wait);
  });
  try {
    await Promise.race([ask(webOrigin + '/robots.txt', { method: 'HEAD', signal: controller.signal }), timeout]);
    return false;
  } catch {
    return !late;
  } finally {
    clearTimeout(timer);
  }
}
