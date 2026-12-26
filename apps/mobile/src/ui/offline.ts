import { webOrigin } from '../auth/deployment.ts';

type Ask = (url: string, options: { method: string; signal: AbortSignal }) => Promise<unknown>;

// The page is served by another company than the account, so when neither
// answers it is the phone that has no connection.
async function look(ask: Ask, wait: number): Promise<'online' | 'offline' | 'slow'> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<'slow'>(done => { timer = setTimeout(() => { done('slow'); controller.abort(); }, wait); });
  try {
    return await Promise.race([ask(webOrigin + '/robots.txt', { method: 'HEAD', signal: controller.signal }).then(() => 'online' as const), slow]);
  } catch {
    return 'offline';
  } finally {
    clearTimeout(timer);
  }
}

/** Asked only after a page could not load. Slow is not offline: only a clear answer counts. */
export const isOffline = async (ask: Ask = fetch, wait = 4000) => await look(ask, wait) === 'offline';
/** For somebody who is looking at a spinner. To them, no answer in time is the same as none. */
export const isOutOfReach = async (ask: Ask = fetch, wait = 2500) => await look(ask, wait) !== 'online';
