import { directBackendUrl } from '../deploy/direct-staging.ts';
/**
 * The fetch every server-side Supabase client in apps/web uses: the platform
 * fetch with a hard deadline.
 *
 * WHY (2026-12-09). The production database hung from 12:19 to 12:52 Oslo.
 * supabase-js has no timeout of its own, so each call waited for Cloudflare to
 * give up (a 522 after about 100 s). /api/oauth/token makes several calls in a
 * row and ran into Vercel's 300 s limit: 61 timed-out invocations and an 8.8x
 * jump in function duration in 25 minutes. With a deadline, a hung database
 * costs each request at most SUPABASE_FETCH_TIMEOUT_MS per call, and the caller
 * gets an ordinary `{ error }` back instead of a function that never returns.
 *
 * WHY 20 s. The slowest real calls from 2026-12-11 to 2026-12-13 were the
 * /admin/growth kiosk RPCs (growth_usage_volume and friends, up to 10.7 s),
 * with at most 4 calls a day over 10 s and none over 11 s. Normal API traffic
 * answers in under 0.5 s at p99. 20 s leaves about twice the slowest legitimate
 * call. Raise it here, with the measurement, if a slower job is added.
 *
 * The caller's own AbortSignal still works: whichever fires first aborts.
 * Passed to supabase-js as `global.fetch`, it covers PostgREST, RPC, Auth and
 * Storage calls of that client. fetch-timeout.test.ts fails if a server-side
 * client is created without it.
 */

export const SUPABASE_FETCH_TIMEOUT_MS = 20_000;

/**
 * WHY THE DEADLINE REJECTS AS `AbortError`. postgrest-js (2.118) retries a GET
 * whose fetch rejects, 3 times with 1, 2 and 4 s waits, unless the rejection is
 * an AbortError or the caller's own signal aborted. A plain `TimeoutError` from
 * our deadline would be retried, so a hung database would cost about
 * 4 x 20 s + 7 s per read instead of 20 s. A timeout means the database is not
 * answering, and asking again at once does not help. Fast network failures
 * still reject as before and are still retried.
 */
export function createTimeoutFetch(timeoutMs: number): typeof fetch {
  return async (input, init) => {
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
    try {
      if (process.env.EU_DIRECT_STAGING === '1') {
        const target = directBackendUrl(input instanceof Request ? input.url : input);
        return await fetch(input instanceof Request ? new Request(target, input) : target,
          { ...init, signal, redirect: 'error' });
      }
      if (process.env.EU_SELF_HOSTED === '1') {
        // Keep the SDK's public origin (including its cookie namespace) the
        // same as the browser's. Only server transport uses the private gateway.
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.origin !== process.env.NEXT_PUBLIC_SUPABASE_URL ||
            url.origin !== process.env.NEXT_PUBLIC_APP_URL ||
            !/^\/(auth|rest|storage)\/v1\//.test(url.pathname) ||
            process.env.APP_ENV !== 'staging' || process.env.VERCEL) {
          throw new Error('Unexpected isolated Supabase request');
        }
        const target = 'http://gateway' + url.pathname + url.search;
        return await fetch(input instanceof Request ? new Request(target, input) : target,
          { ...init, signal, redirect: 'error' });
      }
      return await fetch(input, { ...init, signal });
    } catch (err) {
      if (deadline.aborted && !init?.signal?.aborted) {
        throw new DOMException(`Supabase request timed out after ${timeoutMs} ms`, 'AbortError');
      }
      throw err;
    }
  };
}

export const supabaseFetch: typeof fetch = createTimeoutFetch(SUPABASE_FETCH_TIMEOUT_MS);
