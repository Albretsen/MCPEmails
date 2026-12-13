/**
 * A tiny counting gate: at most `limit` loads run at once, the rest wait in
 * arrival order.
 *
 * Why the growth board needs it (2026-12-13): a cold /admin/growth render
 * starts ~36 growth RPCs in the same second. Each takes 1-2.5 s alone, but on
 * the database's 2 cores they all queued for CPU together, ran for 8.6-8.9 s,
 * and Postgres cancelled six or seven of them at the 8 s statement_timeout the
 * PostgREST `authenticator` role carries (service_role inherits it). A
 * per-function `SET statement_timeout` cannot help: the timer is armed when
 * the statement starts, before the function's own settings apply. Running a
 * few at a time keeps every call near its solo time and stops the board from
 * taking the CPU away from customer traffic for those seconds.
 */
export function createGate(limit: number) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`gate limit must be a positive integer, got ${limit}`);
  let active = 0;
  const waiting: Array<() => void> = [];

  const release = () => {
    const next = waiting.shift();
    if (next) next();
    else active -= 1;
  };

  return async function run<T>(load: () => PromiseLike<T>): Promise<T> {
    if (active < limit) active += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await load();
    } finally {
      release();
    }
  };
}
