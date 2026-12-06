/**
 * Per-mailbox IMAP connection leases: a queue shared by every isolate.
 *
 * WHY. Mail hosts cap the IMAP connections one account may hold (Yahoo 5,
 * Amazon WorkMail and others similar). A client that fires ten tool calls at
 * one mailbox at once used to open ten connections; the host refused most of
 * them at LOGIN ("[UNAVAILABLE] Temporary authentication failure"), each
 * refused call spent ~23 s in the connect retry loop, and the next wave of
 * calls met the same wall. On 2026-12-06 one WorkMail workspace produced 790
 * `provider_error` results in 37 minutes that way.
 *
 * WHY NOT AN IN-MEMORY QUEUE. Supabase runs nearly every call in its own
 * isolate (the MCP pool removed in PR #116 measured 5.8% reuse), so a Map here
 * would see one call at a time. The count lives in Postgres instead
 * (migration 20261206120000): `acquire_imap_connection_lease` admits at most
 * {@link MAX_CONNECTIONS_PER_MAILBOX} live leases per mailbox, and a caller
 * that is refused waits and asks again, up to {@link LEASE_WAIT_MS}.
 *
 * FAILURE MODES, ALL TOWARDS TODAY'S BEHAVIOUR. No store configured (tests,
 * client-api, introspection), a store that throws, or one slower than
 * {@link LEASE_RPC_TIMEOUT_MS}: the caller dials without a lease, exactly as
 * before. A lease whose release never runs (worker killed) expires after
 * {@link LEASE_TTL_SECONDS}. Only a mailbox that stays full for the whole wait
 * is refused, with {@link ImapMailboxBusyError}, which costs the caller 15 s
 * instead of the 23 s a refused connect used to cost, and opens no connection.
 */

/** What the edge function plugs in (index.ts); see the migration. */
export interface ImapLeaseStore {
  /** A lease id, or null when the mailbox already has `max` live leases. */
  acquire(key: string, max: number, ttlSeconds: number): Promise<string | null>;
  release(id: string): Promise<void>;
}

/**
 * Connections we hold open on one mailbox at the same time.
 *
 * Three leaves room under Yahoo's 5 for the customer's own phone and desktop
 * clients, which count against the same cap. Calls past three queue; a typical
 * IMAP tool call holds its connection for well under two seconds.
 */
export const MAX_CONNECTIONS_PER_MAILBOX = 3;

/** Longest a call waits in the queue before giving up. */
export const LEASE_WAIT_MS = 15_000;

/**
 * Lease lifetime. Longer than nearly every tool call; a call that runs past it
 * simply lets one more connection in, which is the old behaviour.
 */
export const LEASE_TTL_SECONDS = 120;

/** Ceiling on one acquire round trip. A slow database must not slow mail. */
export const LEASE_RPC_TIMEOUT_MS = 1_500;

/** First and longest pause between acquire attempts. */
const POLL_MIN_MS = 150;
const POLL_MAX_MS = 1_000;

/** Thrown when the mailbox stayed at its connection limit for the whole wait. */
export class ImapMailboxBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImapMailboxBusyError";
  }
}

/** A held lease. `release` is idempotent and never throws. */
export interface ImapLease {
  release(): void;
  /** True when the lease is real; false when we dialled without one (fail-open). */
  held: boolean;
  /** Milliseconds spent waiting in the queue. */
  waitedMs: number;
}

let store: ImapLeaseStore | null = null;

export function configureImapLeaseStore(next: ImapLeaseStore | null): void {
  store = next;
}

/** Test seams. */
export const leaseClock = {
  now: () => Date.now(),
  sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  random: () => Math.random(),
};

const NO_LEASE: ImapLease = { release: () => {}, held: false, waitedMs: 0 };

/** SHA-256 of host + username, so the table never holds an address. */
export async function mailboxKey(host: string, username: string): Promise<string> {
  const text = `${host.trim().toLowerCase()}\n${username.trim().toLowerCase()}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

class LeaseTimeout extends Error {}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new LeaseTimeout()), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function keepAlive(task: Promise<unknown>): void {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (runtime && typeof runtime.waitUntil === "function") runtime.waitUntil(task);
}

/**
 * Wait for a connection slot on this mailbox.
 *
 * Resolves with a lease (or a no-op one when the store is missing or failing);
 * rejects with {@link ImapMailboxBusyError} only when the mailbox stayed full
 * for {@link LEASE_WAIT_MS}.
 */
export async function acquireImapLease(host: string, username: string): Promise<ImapLease> {
  const source = store;
  if (!source) return NO_LEASE;

  const startedMs = leaseClock.now();
  let key: string;
  try {
    key = await mailboxKey(host, username);
  } catch {
    return NO_LEASE;
  }

  let pause = POLL_MIN_MS;
  let attempts = 0;
  for (;;) {
    attempts += 1;
    let id: string | null;
    try {
      id = await withTimeout(
        source.acquire(key, MAX_CONNECTIONS_PER_MAILBOX, LEASE_TTL_SECONDS),
        LEASE_RPC_TIMEOUT_MS,
      );
    } catch (err) {
      console.warn("[mcp-server] imap_lease: acquire failed, dialling without a lease", {
        error: err instanceof LeaseTimeout ? "timeout" : err instanceof Error ? err.message : String(err),
      });
      return NO_LEASE;
    }

    const waitedMs = leaseClock.now() - startedMs;
    if (id) {
      if (attempts > 1) {
        console.log("[mcp-server] imap_lease: queued", { waited_ms: waitedMs, attempts });
      }
      let released = false;
      const leaseId = id;
      return {
        held: true,
        waitedMs,
        release: () => {
          if (released) return;
          released = true;
          const task = source.release(leaseId).catch((err) => {
            console.warn("[mcp-server] imap_lease: release failed (expires on its own)", {
              error: err instanceof Error ? err.message : String(err),
            });
          });
          keepAlive(task);
        },
      };
    }

    if (waitedMs + pause > LEASE_WAIT_MS) {
      console.warn("[mcp-server] imap_lease: mailbox busy, gave up", { waited_ms: waitedMs, attempts });
      throw new ImapMailboxBusyError(
        `IMAP connection limit reached for ${host}: ${MAX_CONNECTIONS_PER_MAILBOX} other requests ` +
          `were already using this mailbox for ${Math.round(waitedMs / 1000)} seconds. ` +
          `Run fewer calls on this inbox at the same time, or try again shortly.`,
      );
    }
    // Jitter so a burst of waiters does not ask again in lockstep.
    await leaseClock.sleep(pause * (0.75 + leaseClock.random() * 0.5));
    pause = Math.min(POLL_MAX_MS, pause * 2);
  }
}
