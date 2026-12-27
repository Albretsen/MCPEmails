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
 * WHICH MAILBOXES. Hosts that refuse at a low per-account cap or stall under
 * parallel load ({@link connectionCapFor}). Everything else dials exactly as it did
 * before the queue existed, with no database round trip: measured on
 * 2026-12-06, queueing a host that accepts 30+ connections (Migadu) made a
 * 30-call burst take 8 s instead of 1.4 s and added ~100 ms to every call, and
 * bought nothing. Five days of `connection limit reached` errors came from
 * AOL, Yahoo and Amazon WorkMail, with a handful from elsewhere.
 *
 * A REFUSAL INSIDE THE CAP. The account's own phone and desktop clients count
 * against the same cap, so a host can refuse us while we hold fewer than our
 * limit. The caller then reports it ({@link ImapLease.refused}): its slot is
 * given back at once, instead of being held through the old 5 s + 10 s
 * back-off (on 2026-12-06 such calls held a WorkMail slot ~16 s each and
 * starved the queue), and the mailbox's cap drops to the connections we still
 * hold for a few seconds ({@link REFUSAL_CAP_SECONDS}), so the queue stops
 * sending logins the host will refuse.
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
  /** Drop the lease AND cap the mailbox at the leases still live, for a while. */
  refused(id: string): Promise<void>;
}

/**
 * Connections we hold open on one mailbox at the same time.
 *
 * Three leaves room under Yahoo's 5 for the customer's own phone and desktop
 * clients, which count against the same cap. Calls past three queue; a typical
 * IMAP tool call holds its connection for well under two seconds.
 */
export const MAX_CONNECTIONS_PER_MAILBOX = 3;

/**
 * Hosts that refuse past a low per-account connection cap, by domain suffix.
 * Yahoo documents 5 per account, AOL and AT&T mail run on Yahoo's servers, and
 * Amazon WorkMail (`imap.mail.<region>.awsapps.com`) refused at LOGIN with
 * ten parallel calls. Add a host here only with evidence from the logs:
 * every host on this list pays a database round trip per connection.
 */
const LOW_CAP_HOST_SUFFIXES = ["yahoo.com", "aol.com", "att.net", "awsapps.com"];

// Concurrent searches can stall after authentication on Exmail.
// Queue that endpoint only, leaving other QQ endpoints unchanged.
// Operators can opt in private hosts without publishing their identities.
const EXMAIL_HOST = "imap.exmail.qq.com";
// NetEase business mail refused 103 logins in four minutes on two mailboxes
// whose password was right, under up to 96 calls a minute (2026-12-26).
const NETEASE_BUSINESS_HOST = "imaphz.qiye.163.com";
let queuedHosts = new Set<string>();

function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, "");
}

/**
 * How many connections to allow on one mailbox of `host` at once, or null for
 * "no queue": dial exactly as before, with no lease and no database call.
 */
export function connectionCapFor(host: string): number | null {
  const h = normalizeHost(host);
  if (h === EXMAIL_HOST || h === NETEASE_BUSINESS_HOST || queuedHosts.has(h)) return MAX_CONNECTIONS_PER_MAILBOX;
  for (const suffix of LOW_CAP_HOST_SUFFIXES) {
    if (h === suffix || h.endsWith(`.${suffix}`)) return MAX_CONNECTIONS_PER_MAILBOX;
  }
  return null;
}

/**
 * Longest a call waits for a slot before giving up, across all its login
 * attempts. Above the 15 s first tried: a refused connect used to cost a
 * caller ~23 s, so 20 s still fails sooner, and gives a busy mailbox's queue
 * time to drain.
 */
export const LEASE_WAIT_MS = 20_000;

/**
 * How long a refusal inside our cap keeps the mailbox's cap lowered (migration
 * 20261206150000). Short on purpose: the account's own clients come and go, and
 * a long override keeps us below a cap that has already risen again. In a
 * simulated host whose cap stepped from 1 to 3, 90 s held success at ~45% and
 * 5 s reached 84%; with no override at all every waiter retried its login and
 * the host saw 2-8x more refused logins. 5 s costs at most one refused login
 * per mailbox per 5 s.
 */
export const REFUSAL_CAP_SECONDS = 5;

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
  /**
   * The host refused the connection this lease was for. Gives the slot back
   * and lowers the mailbox's cap for a while. Idempotent with release().
   */
  refused(): void;
  /** True when the lease is real; false when we dialled without one (fail-open). */
  held: boolean;
  /** Milliseconds spent waiting in the queue. */
  waitedMs: number;
}

let store: ImapLeaseStore | null = null;

export function configureImapLeaseStore(next: ImapLeaseStore | null, extraHosts = ""): void {
  store = next;
  queuedHosts = new Set(extraHosts.split(",").map(normalizeHost).filter(Boolean));
}

/** Test seams. */
export const leaseClock = {
  now: () => Date.now(),
  sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  random: () => Math.random(),
};

const NO_LEASE: ImapLease = { release: () => {}, refused: () => {}, held: false, waitedMs: 0 };

/** SHA-256 of host + username, so the table never holds an address. */
export async function mailboxKey(host: string, username: string): Promise<string> {
  const text = `${normalizeHost(host)}\n${username.trim().toLowerCase()}`;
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

export interface AcquireOptions {
  /** Connections allowed at once; defaults to {@link MAX_CONNECTIONS_PER_MAILBOX}. */
  max?: number;
  /** Optional second search connection. Never queue or dial without a lease. */
  immediate?: boolean;
  /** Absolute leaseClock time to give up at; defaults to now + {@link LEASE_WAIT_MS}. */
  deadlineMs?: number;
}

// Only a busy mailbox needs a local queue. The database still governs
// the actual connections across workers. Keep the first wave parallel.
const pollTails = new Map<string, Promise<void>>();

/**
 * Wait for a connection slot on this mailbox.
 *
 * Resolves with a lease (or a no-op one when the store is missing or failing);
 * rejects with {@link ImapMailboxBusyError} only when the mailbox stayed full
 * until the deadline.
 */
export async function acquireImapLease(
  host: string,
  username: string,
  options: AcquireOptions = {},
): Promise<ImapLease> {
  const source = store;
  if (!source) return NO_LEASE;

  const max = Math.max(1, options.max ?? MAX_CONNECTIONS_PER_MAILBOX);
  const startedMs = leaseClock.now();
  const deadlineMs = options.deadlineMs ?? startedMs + LEASE_WAIT_MS;
  let key: string;
  try {
    key = await mailboxKey(host, username);
  } catch {
    return NO_LEASE;
  }

  // Only the head polls while the shared store is full. A waiter that
  // expires must not open a hole in the queue for later arrivals.
  let turn: ReturnType<typeof Promise.withResolvers<void>> | undefined;
  let queued: Promise<void> | undefined;
  const busy = () => {
    const waited = leaseClock.now() - startedMs;
    console.warn("[mcp-server] imap_lease: mailbox busy, gave up", { waited_ms: waited });
    return new ImapMailboxBusyError(
      `IMAP connection limit reached for ${host}: other requests ` +
        `were already using this mailbox for ${Math.round(waited / 1000)} seconds. ` +
        "Run fewer calls on this inbox at the same time, or try again shortly.",
    );
  };
  const enqueue = async () => {
    const previous = pollTails.get(key);
    turn = Promise.withResolvers<void>();
    const own = turn.promise;
    const tail = queued = previous ? previous.then(() => own) : own;
    pollTails.set(key, tail);
    void tail.then(() => {
      if (pollTails.get(key) === tail) pollTails.delete(key);
    });
    if (!previous) return false;
    try {
      await withTimeout(previous, Math.max(0, deadlineMs - leaseClock.now()));
    } catch {
      throw busy();
    }
    return true;
  };
  try {
    let pause = POLL_MIN_MS;
    let attempts = 0;
    for (;;) {
      if (options.immediate && pollTails.has(key)) return NO_LEASE;
      if (!turn && pollTails.has(key)) await enqueue();
      if (queued && leaseClock.now() >= deadlineMs) throw busy();
      attempts += 1;
      let id: string | null;
      const request = Promise.resolve().then(() => source.acquire(key, max, LEASE_TTL_SECONDS));
      try {
        id = await withTimeout(request, LEASE_RPC_TIMEOUT_MS);
      } catch (err) {
        // An RPC may finish after its caller timed out. Give any late slot back.
        if (err instanceof LeaseTimeout) {
          keepAlive(request.then((late) => late ? source.release(late) : undefined).catch(() => {}));
        }
        if (options.immediate) return NO_LEASE;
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
        const settle = (how: "release" | "refused") => {
          if (released) return;
          released = true;
          const task = (how === "refused" ? source.refused(leaseId) : source.release(leaseId)).catch((err) => {
            console.warn(`[mcp-server] imap_lease: ${how} failed (expires on its own)`, {
              error: err instanceof Error ? err.message : String(err),
            });
          });
          keepAlive(task);
        };
        return {
          held: true,
          waitedMs,
          release: () => settle("release"),
          refused: () => settle("refused"),
        };
      }

      if (options.immediate) return NO_LEASE;
      if (!turn && await enqueue()) continue;
      if (leaseClock.now() + pause > deadlineMs) throw busy();
      // Jitter so a burst of waiters does not ask again in lockstep.
      await leaseClock.sleep(pause * (0.75 + leaseClock.random() * 0.5));
      // Older cross-worker contenders poll a little sooner in the final
      // quarter of their existing budget so new arrivals have less advantage.
      pause = Math.min(deadlineMs - leaseClock.now() < LEASE_WAIT_MS / 4 ? 500 : POLL_MAX_MS, pause * 2);
    }
  } finally {
    if (turn) {
      turn.resolve();
    }
  }
}

/**
 * What a tool call says when the mail server refused the connection for being
 * over the account's connection cap, or the queue for it gave up. It makes no
 * claim about earlier steps of the call: a batch or a send can reconnect after
 * part of its work went through.
 */
export function connectionLimitToolText(): string {
  return "No connection slot was available for this mailbox. Other requests may be using all slots, " +
    "or the mail server may have refused the connection because of its own limit. " +
    "Run fewer calls on this inbox at once. Wait a few seconds and try again.";
}
