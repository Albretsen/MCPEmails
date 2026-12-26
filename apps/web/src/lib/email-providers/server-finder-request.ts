/** The server finder as the two lookup routes use it, for one request. */
import { checkRateLimit } from '@/lib/rate-limit';
import type { MxRecord } from './autodiscover.ts';
import type { FoundServers } from './server-finder.ts';
import { findServersWithin } from './server-finder-node.ts';

const FINDER_TIMEOUT_MS = 5000;

/**
 * `deadline` is when the route gives up. The search ends just before it, so a
 * hint found earlier in the lookup still reaches the form.
 *
 * Every search connects to machines the caller named, so it has a smaller limit
 * than the lookup it is part of, also when the limiter is down. Past it the form
 * asks for the servers, and `onSkip` tells the route that a miss says nothing
 * about the domain, so it is not remembered for everyone else.
 */
export function serverFinderFor(
  userId: string,
  deadline: number,
  onSkip: () => void,
  { limited = checkRateLimit, find = findServersWithin }: { limited?: typeof checkRateLimit; find?: typeof findServersWithin } = {},
) {
  return async (domain: string, mx: readonly MxRecord[]): Promise<FoundServers | null> => {
    const refused = await limited(`server-finder:${userId}`, 20, 10 * 60 * 1000, { onError: true });
    const left = deadline - 200 - Date.now();
    if (refused || left <= 0) { onSkip(); return null; }
    return find(Math.min(FINDER_TIMEOUT_MS, left), domain, mx);
  };
}
