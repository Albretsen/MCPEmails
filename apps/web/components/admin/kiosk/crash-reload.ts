/**
 * How long the kiosk error page waits before reload number `count` (1-based).
 *
 * 30 s, doubling per crash in a row, capped at 10 minutes, so a board that
 * crashes on every load retries a few times quickly and then settles into one
 * reload every 10 minutes instead of hammering production.
 */
export const FIRST_RELOAD_DELAY_MS = 30_000;
export const MAX_RELOAD_DELAY_MS = 10 * 60_000;
/** A crash more than this long after the previous one starts a new run. */
export const CRASH_RUN_RESET_MS = 30 * 60_000;

export function reloadDelayMs(count: number): number {
  const steps = Math.min(Math.max(0, Math.floor(count) - 1), 10);
  return Math.min(FIRST_RELOAD_DELAY_MS * 2 ** steps, MAX_RELOAD_DELAY_MS);
}

/** This crash's place in the current run, given the stored previous crash. */
export function nextCrashCount(previous: { count: number; at: number } | null, now: number): number {
  if (!previous || !Number.isFinite(previous.count) || !Number.isFinite(previous.at)) return 1;
  return now - previous.at < CRASH_RUN_RESET_MS ? previous.count + 1 : 1;
}
