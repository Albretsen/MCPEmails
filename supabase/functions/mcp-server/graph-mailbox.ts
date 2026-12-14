// Graph's limit is per application and mailbox. An unordered batch can
// consume all four concurrent operations. Share one cross-worker lease
// among the active requests in this worker, and never hold it over backoff.
import { AsyncLocalStorage } from "node:async_hooks";
import { isGraphBackground } from "./graph-cooldown.ts";
import { currentByteTicket } from "./byte-budget.ts";
import { acquireImapLease } from "./imap-connection-lease.ts";

type Lease = { release(): void; held: boolean };
type Acquire = (identity: string) => Promise<Lease>;
type Waiter = {
  slots: number;
  background: boolean;
  since: number;
  admit: () => void;
};
type Lane = {
  used: number;
  waiting: Waiter[];
  lease: Promise<Lease>;
  acquiredAt?: number;
  requests: number;
  cancelIdle?: () => void;
};

const reads = new AsyncLocalStorage<GraphReadSeries>();

// A serial body-only read often asks for the next message just after the
// previous response. Keep only the distributed lease through that short gap.
// Never prefetch a body or occupy a Graph slot while parsing its predecessor.
export class GraphReadSeries {
  idle?: () => void;

  run<T>(fn: () => Promise<T>): Promise<T> {
    return reads.run(this, fn);
  }

  close() {
    this.idle?.();
  }
}

export class GraphMailboxQueue {
  private lanes = new Map<string, Lane>();

  constructor(private acquire: Acquire) {}

  private drain(lane: Lane) {
    while (lane.waiting.length && lane.used + lane.waiting[0].slots <= 4) {
      const next = lane.waiting.shift()!;
      lane.used += next.slots;
      next.admit();
    }
  }

  async run<T>(
    identity: string,
    batch: boolean,
    work: () => Promise<T>,
    reuseAfter?: (value: T) => boolean,
  ): Promise<T> {
    const key = identity.trim().toLowerCase();
    const start = performance.now();
    let lane = this.lanes.get(key);
    if (!lane) {
      // A lease-store outage must not turn into a mailbox outage.
      const lease = this.acquire(key).catch(() => ({
        held: false,
        release() {},
      }));
      lane = { used: 0, waiting: [], lease, requests: 0 };
      this.lanes.set(key, lane);
    }
    const reused = lane.cancelIdle !== undefined;
    lane.cancelIdle?.();
    lane.requests++;
    const slots = batch ? 4 : 1;
    const current = lane;
    await new Promise<void>((admit) => {
      const waiter = {
        slots,
        admit,
        background: isGraphBackground(),
        since: start,
      };
      // Interactive requests pass fresh background work. Age out priority
      // after one second so a steady stream cannot starve a rule.
      const at = waiter.background
        ? -1
        : current.waiting.findIndex((w) =>
          w.background && start - w.since < 1000
        );
      if (at < 0) current.waiting.push(waiter);
      else current.waiting.splice(at, 0, waiter);
      this.drain(current);
    });
    const localWait = Math.round(performance.now() - start);
    const lease = await lane.lease;
    lane.acquiredAt ??= performance.now();
    const waited = Math.round(performance.now() - start);
    const t = currentByteTicket();
    if (t) {
      t.graphWaitMs += waited;
      t.graphLeaseWaitMs += waited - localWait;
      if (reused) t.graphReadLeaseReuses++;
      t.graphPeakSlots = Math.max(t.graphPeakSlots, lane.used);
    }
    let series: GraphReadSeries | undefined;
    try {
      if (waited > 250 || !lease.held) {
        console.info("[mcp-server] graph_queue", {
          wait_ms: waited,
          slots,
          used: lane.used,
          leased: lease.held,
        });
      }
      const result = await work();
      // Bound each turn so another worker can take the mailbox. A refusal,
      // thrown fetch or Retry-After must never wait for an idle timer.
      if (
        lease.held && !batch && !isGraphBackground() && lane.requests < 4 &&
        performance.now() - lane.acquiredAt < 750 && reuseAfter?.(result)
      ) {
        series = reads.getStore();
      }
      return result;
    } finally {
      lane.used -= slots;
      this.drain(lane);
      if (lane.used === 0) {
        const release = () => {
          this.lanes.delete(key);
          lease.release();
        };
        if (series) {
          const owner = series;
          owner.close();
          const finish = () => {
            if (owner.idle !== finish) return;
            current.cancelIdle?.();
            release();
          };
          const timer = setTimeout(finish, 25);
          current.cancelIdle = () => {
            clearTimeout(timer);
            owner.idle = undefined;
            current.cancelIdle = undefined;
          };
          owner.idle = finish;
        } else {
          release();
        }
      }
    }
  }
}

// The existing lease RPC hashes its namespace and identity before storage.
// A separate namespace prevents collisions with real IMAP connections.
export const graphQueue = new GraphMailboxQueue((identity) =>
  acquireImapLease("graph.microsoft.com/mail", identity, {
    max: 1,
    deadlineMs: Date.now() + 8000,
  })
);
