// Graph's limit is per application and mailbox. An unordered batch can
// consume all four concurrent operations. Share one cross-worker lease
// among the active requests in this worker, and never hold it over backoff.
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
type Lane = { used: number; waiting: Waiter[]; lease: Promise<Lease> };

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
      lane = { used: 0, waiting: [], lease };
      this.lanes.set(key, lane);
    }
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
    const lease = await lane.lease;
    const waited = Math.round(performance.now() - start);
    const t = currentByteTicket();
    if (t) {
      t.graphWaitMs += waited;
      t.graphPeakSlots = Math.max(t.graphPeakSlots, lane.used);
    }
    try {
      if (waited > 250 || !lease.held) {
        console.info("[mcp-server] graph_queue", {
          wait_ms: waited,
          slots,
          used: lane.used,
          leased: lease.held,
        });
      }
      return await work();
    } finally {
      lane.used -= slots;
      this.drain(lane);
      if (lane.used === 0) {
        this.lanes.delete(key);
        lease.release();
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
