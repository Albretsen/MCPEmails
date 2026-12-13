// ---------------------------------------------------------------------------
// How much one scheduled-send dispatcher tick may do (2026-12-13).
//
// ── The kill this exists for ────────────────────────────────────────────────
// 2026-12-03 15:47 UTC: a fan-out hold lifted and 22 of one workspace's rows
// were due at once. One /dispatch request sent them back to back on one worker
// (15:47:03 to 15:47:25, about one a second), handed the 23rd to Outlook at
// 15:47:25 and was killed for CPU at 15:47:26 (worker f35defc3, CPUTime). That
// row sat in 'sending' until the stale reclaim failed it as "dispatch
// interrupted" 16 minutes later, and nobody could say whether it went out.
//
// The edge runtime kills a worker once its CPU, summed over EVERY request it
// has served, passes about 2 s (byte-budget.ts, WORKER_CPU_MODEL). /dispatch
// does not get a worker of its own: it shares one with the other per-minute
// crons, mostly /triage-dispatch (automations, which read mail). On
// 2026-12-07 the workers that served /dispatch had already used 1.2 to 1.9 s
// of CPU when they shut down normally, after about ten cron requests each. So
// a tick that starts with the worker at 1.5 s has room for a handful of sends,
// not twenty. The runtime reports no CPU figure to user code (byte-budget.ts),
// so the cap is on the work itself.
//
// ── What the budget does ───────────────────────────────────────────────────
// Checked before a row is CLAIMED, never during one: a row is either finished
// by this tick or never touched by it. The rows left over stay 'pending',
// untouched, and the next tick (one minute later) takes them first, since the
// queue is ordered by send_at. Nothing is skipped and nothing is sent twice.
//
//   handoffs  rows handed to a mail provider (or an approved operation re-run).
//             The expensive part: TLS, MIME, the provider round trip.
//   rows      rows started at all, held and deferred ones included: each costs
//             a decrypt, the gates and several database round trips.
//   wallMs    so one tick finishes inside its minute and the next one does not
//             start on top of it.
//
// At 8 sends a minute the queue still drains 480 sends an hour, far above the
// fan-out brake's 25 recipients an hour per message, and the 12-03 burst would
// have taken three ticks instead of killing one.
// ---------------------------------------------------------------------------

export interface DispatchTickLimits {
  /** Provider hand-offs per tick. */
  handoffs: number;
  /** Rows started per tick, whatever their outcome. */
  rows: number;
  /** Wall-clock time after which no new row is started. */
  wallMs: number;
}

export const DISPATCH_TICK_LIMITS: DispatchTickLimits = {
  handoffs: 8,
  rows: 25,
  wallMs: 25_000,
};

export type DispatchStopReason = "handoffs" | "rows" | "wall";

export class DispatchTickBudget {
  private readonly startedMs: number;
  private rowsStarted = 0;
  private handoffsDone = 0;
  /** Why the tick stopped starting rows, once it has. */
  stopReason: DispatchStopReason | null = null;

  constructor(
    private readonly limits: DispatchTickLimits = DISPATCH_TICK_LIMITS,
    private readonly now: () => number = Date.now,
  ) {
    this.startedMs = now();
  }

  /**
   * Whether another row may be started. Once false it stays false for the
   * tick, so the rows after it are left alone rather than some of them picked.
   */
  canStart(): boolean {
    if (this.stopReason) return false;
    if (this.handoffsDone >= this.limits.handoffs) this.stopReason = "handoffs";
    else if (this.rowsStarted >= this.limits.rows) this.stopReason = "rows";
    else if (this.now() - this.startedMs >= this.limits.wallMs) this.stopReason = "wall";
    return this.stopReason === null;
  }

  noteRowStarted(): void {
    this.rowsStarted++;
  }

  noteHandoff(): void {
    this.handoffsDone++;
  }

  summary(): { rows_started: number; handoffs: number; elapsed_ms: number; stop: DispatchStopReason | null } {
    return {
      rows_started: this.rowsStarted,
      handoffs: this.handoffsDone,
      elapsed_ms: this.now() - this.startedMs,
      stop: this.stopReason,
    };
  }
}

// ---------------------------------------------------------------------------
// A row a dead tick left in 'sending'
//
// Before 2026-12-13 every such row was failed ("dispatch interrupted"), because
// nobody could tell whether the provider had it. The 12-03 rows show most of
// them never reached the provider: a worker dies wherever its CPU runs out,
// and a row spends most of its time in the lookups, the decrypt and the gates.
// `handed_off_at` is written right BEFORE the provider is called, so:
//
//   handed_off_at null   provably not sent. Back to 'pending' and sent by a
//                        later tick, within REQUEUE_WINDOW_MS of its due time
//                        (a row that kills its worker every time must still
//                        end, visibly).
//   handed_off_at set    may have been sent. Failed, as before: a double send
//                        is worse than a missing one the person can see.
// ---------------------------------------------------------------------------

/** How long after its due time an interrupted, never-handed-off row is still retried. */
export const REQUEUE_WINDOW_MS = 6 * 60 * 60 * 1000;

export const INTERRUPTED_MAY_HAVE_SENT_DETAIL = "dispatch interrupted; marked failed to avoid double-send";

export const INTERRUPTED_REQUEUED_DETAIL =
  "deferred, nothing was sent: the dispatcher stopped before handing this message to the mail server; retrying";

export const INTERRUPTED_GAVE_UP_DETAIL =
  "dispatch interrupted before this message reached the mail server, too many times; nothing was sent";

export type StaleSendingVerdict = "requeue" | "fail_may_have_sent" | "fail_not_sent";

/** What to do with a row found stuck in 'sending'. Pure. */
export function staleSendingVerdict(
  row: { handed_off_at?: unknown; send_at?: unknown },
  nowMs: number,
): StaleSendingVerdict {
  if (row.handed_off_at !== null && row.handed_off_at !== undefined) return "fail_may_have_sent";
  const dueMs = typeof row.send_at === "string" ? Date.parse(row.send_at) : Number.NaN;
  if (Number.isFinite(dueMs) && nowMs - dueMs < REQUEUE_WINDOW_MS) return "requeue";
  return "fail_not_sent";
}
