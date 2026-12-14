// ---------------------------------------------------------------------------
// byte-budget.ts - how many bytes of mail the isolate holds at once (MCPE-34).
//
// Replaces the count-based guard in index.ts that let one API key run at most
// two "byte-heavy" calls per isolate and refused the third outright with
// `concurrent_byte_heavy_limit`. In 60 days of production that refusal was
// 3,323 of about 4,890 download errors (1,108 in the week to 2026-11-30),
// nearly all from ChatGPT fanning out parallel downloads of SMALL files that
// together needed a few megabytes. Counting calls was the wrong unit: two
// 25 MB downloads are dangerous, sixteen 100 KB ones are not.
//
// What it does instead:
//
//  - Bytes, not calls. A call reserves its estimated PEAK memory at the moment
//    the size of what it is about to pull becomes known: the IMAP literal's
//    octet count, or a provider's Content-Length. Nothing is reserved before
//    that, so a call that never touches a big payload never waits.
//  - A short queue, not a refusal. A reservation that does not fit waits for
//    running calls to finish. A wait longer than `waitTimeoutMs` fails ONLY
//    for a call the old count guard would have refused too (a byte-heavy call
//    that found two more of its key's byte-heavy calls running when it
//    started); every other call is then admitted anyway, as the old code would
//    have run it. So nothing is refused that the old code let through.
//  - Small files have their own lane. A reservation at or under `smallBytes`
//    is admitted against `smallLaneBytes` of headroom ON TOP of the main
//    budget, so a run of large downloads can delay small ones only when the
//    small lane itself is full of small ones.
//  - Big reservations queue in arrival order (no overtaking among bigs), so a
//    stream of medium files cannot starve a large one.
//  - Progress is guaranteed. When no holder is running (every call that holds
//    bytes is itself waiting to grow), the oldest waiter is admitted whatever
//    its size. That is also what lets a single file larger than the whole
//    budget through when the isolate is otherwise idle; the per-path ceilings
//    in file-limits.ts are what bound that case.
//  - Per key as well as per isolate, so one client's fan-out cannot take the
//    whole isolate from the others it shares a worker with.
//
// Scope: one isolate. The memory limit is per isolate, so bounding each isolate
// is what keeps a worker alive; a cold isolate starts empty, and that is fine.
//
// The current call's ticket rides an AsyncLocalStorage (as imap-timing.ts
// does), so the IMAP client and the provider fetches thirty frames below the
// dispatcher can reserve without a parameter threaded through every reader.
// Outside a tools/call (tests, cron paths) there is no ticket and every
// reservation is a no-op.
// ---------------------------------------------------------------------------

import { AsyncLocalStorage } from "node:async_hooks";
import { NATIVE_BASE64 } from "./fast-base64.ts";

const MB = 1024 * 1024;

export interface ByteBudgetConfig {
  /** Main budget of estimated peak bytes in flight for the whole isolate. */
  isolateBytes: number;
  /** Most of the main budget one API key may hold. */
  perKeyBytes: number;
  /** A reservation at or under this many bytes is "small". */
  smallBytes: number;
  /** Extra headroom only small reservations may use. */
  smallLaneBytes: number;
  /** Longest a reservation waits before the call fails as busy. */
  waitTimeoutMs: number;
}

/**
 * Production values. Sized from the staging measurements in file-limits.ts:
 * the worker idles at about 30-40 MB of heap, and the edge runtime kills it at
 * 256 MB. The main budget plus the small lane stays under the difference with
 * room for the JSON response being serialised after the handler returns.
 */
export const DEFAULT_BYTE_BUDGET: ByteBudgetConfig = {
  isolateBytes: 150 * MB,
  perKeyBytes: 120 * MB,
  smallBytes: 12 * MB,
  smallLaneBytes: 36 * MB,
  waitTimeoutMs: 45_000,
};

/**
 * Estimated peak memory of handling `rawBytes` of mail, by what the call does
 * with it. `rawBytes` is what arrives off the wire (an IMAP literal, a Gmail
 * base64url JSON body, an Outlook $value body).
 *
 * Multipliers measured on staging (see file-limits.ts). A download holds the
 * raw message, the decoded file, its base64, and the JSON response that
 * carries the base64 twice (structuredContent and the text mirror); an .eml
 * holds the raw bytes, their base64 and the same two JSON copies; a forward
 * holds the original once or twice on its way out.
 */
export type ByteUse = "download" | "original" | "forward" | "read" | "send";

const PEAK_MULTIPLIER: Record<ByteUse, number> = {
  // Staging: a 35 MB attachment (50 MB raw message) peaked at about 182 MB of
  // heap+external including the ~30 MB the worker idles at, and 40 MB (57 MB
  // raw) died. 3.5x the raw message covers the raw bytes and their byte
  // string (briefly both), the base64 and its text mirror.
  download: 3.5,
  // Raw bytes, their base64 and the mirror: about 1 + 1.33 + 1.33.
  original: 4,
  forward: 3,
  read: 2.5,
  send: 5,
};

/** The old count guard's limit: byte-heavy calls one key could run per isolate. */
export const OLD_GUARD_MAX_HEAVY_PER_KEY = 2;

/**
 * The dispatches the old count guard counted (index.ts until MCPE-34). Kept so
 * that a queue timeout refuses exactly what that guard refused, and no more.
 */
export const OLD_GUARD_HEAVY_DISPATCHES: ReadonlySet<string> = new Set([
  "email_original",
  "email_attachment",
  "email_read_batch",
  "email_thread",
  "email_forward",
]);

/** Payloads smaller than this are not reserved at all. */
export const RESERVE_FLOOR_BYTES = 256 * 1024;

/** Fixed overhead per reservation, on top of the multiplier. */
const PEAK_OVERHEAD_BYTES = 1 * MB;

export function estimatePeakBytes(use: ByteUse, rawBytes: number): number {
  if (!Number.isFinite(rawBytes) || rawBytes <= 0) return 0;
  return Math.ceil(rawBytes * PEAK_MULTIPLIER[use]) + PEAK_OVERHEAD_BYTES;
}

/** Thrown into the reserving code when a wait times out. */
export class ByteBudgetBusyError extends Error {
  constructor(readonly waitedMs: number, readonly wantedBytes: number) {
    super("byte_budget_busy");
    this.name = "ByteBudgetBusyError";
  }
}

interface Waiter {
  ticket: ByteTicket;
  target: number;
  small: boolean;
  enqueuedAt: number;
  resolve: () => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

/** One tools/call's share of the isolate's byte budget. */
export class ByteTicket {
  /** Bytes currently held. Only ever grows until release. */
  bytes = 0;
  /** Held in the small lane (the reservation that admitted it was small). */
  inSmallLane = false;
  /** Total ms spent waiting across reservations. */
  waitedMs = 0;
  /** Reservations that had to wait. */
  waits = 0;
  /** A reservation timed out; the dispatcher reports the call as busy. */
  timedOut = false;
  /** A reservation timed out and was admitted anyway (the old guard would have let it run). */
  forced = false;
  /** Refused for CPU: a key's third parallel heavy call on a worker near its limit. */
  cpuRefused = false;
  sharedListing = false;
  summaryBytes = 0;
  summaryRows = 0;
  summaryParseCost = 0;
  previewDiscarded = 0;
  previewExtraBytes = 0;
  sectionProbes = 0;
  sectionProbeMs = 0;
  sectionReasons: Record<string, number> = {};
  sectionFallback(reason: "capability" | "single" | "uid" | "probe" | "shape" | "small" | "response" | "size" | "mime") {
    const key = "section_fallback_" + reason;
    this.sectionReasons[key] = (this.sectionReasons[key] ?? 0) + 1;
    return null;
  }
  chargedBytes = 0;
  graphFolderPages = 0;
  previewReused = 0;
  graphAttempts = 0;
  graphPeakSlots = 0;
  graphWaitMs = 0;
  // The part of queue time after local admission spent awaiting a shared
  // lease. Parallel requests contribute separately, as in graphWaitMs.
  graphLeaseWaitMs = 0;
  graphReadLeaseReuses = 0;
  graphRetryMs = 0;
  graphResponseBytes = 0;
  graphUnknownSizes = 0;
  selectiveReads = 0;
  skippedAttachmentBytes = 0;
  /**
   * The worker's CPU estimate said this transfer could finish it off, so it
   * waited for the worker's other transfers to finish first (never refused).
   */
  cpuDeferred = false;
  /** Milliseconds spent in that wait. */
  cpuWaitedMs = 0;
  /**
   * How many of this key's byte-heavy calls were already running when this one
   * started: the old count guard refused at two. Set by ByteBudget.open.
   */
  heavyAheadAtOpen = 0;
  /** Counted among its key's running byte-heavy calls until its handler ends. */
  heavyRunning = false;
  /** Largest byte count this ticket asked for. */
  peakRequested = 0;
  released = false;
  /** Highest isolate memory seen while this ticket held bytes (sampler). */
  memPeakBytes = 0;
  /** Milliseconds per heavy stage (wall time; for the synchronous ones, CPU). */
  stages: Record<string, number> = {};
  /** For the log line only: which tools/call this is. */
  label: { dispatch: string; callSeq: number } | null = null;
  waiting = false;

  constructor(
    readonly budget: ByteBudget,
    readonly keyId: string,
    readonly use: ByteUse,
    readonly openedAt: number,
    readonly seq: number,
  ) {}

  /**
   * Make sure this call holds at least `peakBytes`. Resolves immediately when
   * it already does or the difference fits; otherwise waits in the queue.
   * Rejects with ByteBudgetBusyError after the configured wait.
   */
  reserve(peakBytes: number): Promise<void> {
    return this.budget.reserve(this, peakBytes);
  }

  /** Give everything back. Idempotent. */
  release(): void {
    this.budget.release(this);
  }

  /**
   * The handler has returned (the response may still be streaming out). The
   * old count guard released its slot here, so this is where the call stops
   * counting toward its key's running byte-heavy calls. Idempotent.
   */
  endHandler(): void {
    this.budget.endHandler(this);
  }
}

export class ByteBudget {
  private mainUsed = 0;
  private smallUsed = 0;
  private readonly byKey = new Map<string, number>();
  private readonly waiters: Waiter[] = [];
  private readonly holders = new Set<ByteTicket>();
  /** Running byte-heavy calls per key, counted the way the old guard did. */
  private readonly heavyByKey = new Map<string, number>();
  private seq = 0;
  private sampler: ReturnType<typeof setInterval> | null = null;

  constructor(
    readonly config: ByteBudgetConfig = DEFAULT_BYTE_BUDGET,
    private readonly now: () => number = () => Date.now(),
    /** Isolate memory in bytes, or null when the runtime cannot say. */
    private readonly memory: () => number | null = defaultMemoryProbe,
  ) {}

  open(keyId: string, use: ByteUse, heavy = false): ByteTicket {
    const ticket = new ByteTicket(this, keyId, use, this.now(), ++this.seq);
    if (heavy) {
      const running = this.heavyByKey.get(keyId) ?? 0;
      ticket.heavyAheadAtOpen = running;
      ticket.heavyRunning = true;
      this.heavyByKey.set(keyId, running + 1);
    }
    return ticket;
  }

  endHandler(ticket: ByteTicket): void {
    if (!ticket.heavyRunning) return;
    ticket.heavyRunning = false;
    const left = (this.heavyByKey.get(ticket.keyId) ?? 1) - 1;
    if (left <= 0) this.heavyByKey.delete(ticket.keyId);
    else this.heavyByKey.set(ticket.keyId, left);
  }

  /**
   * Would the count guard this module replaced have refused this call? It let
   * one key run two byte-heavy calls per isolate and refused the third at its
   * start. A queue timeout refuses only such a call; any other is admitted.
   */
  oldGuardWouldRefuse(ticket: ByteTicket): boolean {
    return ticket.heavyAheadAtOpen >= OLD_GUARD_MAX_HEAVY_PER_KEY;
  }

  /** Does any call other than `ticket` hold bytes on this worker right now? */
  othersHoldBytes(ticket: ByteTicket): boolean {
    for (const t of this.holders) if (t !== ticket && t.bytes > 0) return true;
    return false;
  }

  /** Snapshot for logs and tests. */
  stats(): { mainUsed: number; smallUsed: number; waiting: number; holders: number } {
    return {
      mainUsed: this.mainUsed,
      smallUsed: this.smallUsed,
      waiting: this.waiters.length,
      holders: this.holders.size,
    };
  }

  reserve(ticket: ByteTicket, target: number): Promise<void> {
    if (ticket.released) return Promise.resolve();
    target = Math.ceil(target);
    if (target > ticket.peakRequested) ticket.peakRequested = target;
    if (target <= ticket.bytes) return Promise.resolve();
    // Small: the whole reservation fits the small size, and the ticket is not
    // already holding main-lane bytes.
    const small = target <= this.config.smallBytes && (ticket.bytes === 0 || ticket.inSmallLane);
    const waiter: Omit<Waiter, "resolve" | "reject" | "timer"> = {
      ticket,
      target,
      small,
      enqueuedAt: this.now(),
    };
    // Fast path: nothing queued that this would overtake, and it fits.
    if (this.canAdmitNow(waiter)) {
      this.grant(ticket, target, small);
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const full: Waiter = { ...waiter, resolve, reject, timer: null };
      full.timer = setTimeout(() => this.expire(full), this.config.waitTimeoutMs);
      ticket.waiting = true;
      ticket.waits++;
      this.waiters.push(full);
      // A newly waiting holder may have just left nobody running.
      this.pump();
    });
  }

  release(ticket: ByteTicket): void {
    if (ticket.released) return;
    ticket.released = true;
    this.endHandler(ticket);
    // A ticket released while it still waits (its call threw elsewhere) leaves
    // the queue too.
    const idx = this.waiters.findIndex((w) => w.ticket === ticket);
    if (idx !== -1) {
      const [w] = this.waiters.splice(idx, 1);
      if (w.timer !== null) clearTimeout(w.timer);
      w.resolve();
    }
    this.take(ticket);
    this.pump();
  }

  // ── internals ─────────────────────────────────────────────────────────────

  private keyUsed(keyId: string): number {
    return this.byKey.get(keyId) ?? 0;
  }

  /** Does a reservation of `delta` more bytes fit right now? */
  private fits(w: Pick<Waiter, "ticket" | "target" | "small">): boolean {
    const delta = w.target - w.ticket.bytes;
    if (w.small && this.smallUsed + delta <= this.config.smallLaneBytes) return true;
    // Into the main lane: a small-lane ticket moves ALL its bytes there.
    const mainDelta = w.ticket.inSmallLane ? w.target : delta;
    return this.mainUsed + mainDelta <= this.config.isolateBytes &&
      this.keyUsed(w.ticket.keyId) + mainDelta <= this.config.perKeyBytes;
  }

  /** Waiting only because its own key holds too much. */
  private blockedByKey(w: Pick<Waiter, "ticket" | "target">): boolean {
    const mainDelta = w.ticket.inSmallLane ? w.target : w.target - w.ticket.bytes;
    return this.keyUsed(w.ticket.keyId) + mainDelta > this.config.perKeyBytes;
  }

  private canAdmitNow(w: Pick<Waiter, "ticket" | "target" | "small">): boolean {
    // Smalls may pass a queue of bigs; a big never overtakes a waiting big.
    if (!w.small && this.waiters.some((x) => !x.small && !this.blockedByKey(x))) return false;
    return this.fits(w);
  }

  private grant(ticket: ByteTicket, target: number, small: boolean): void {
    const delta = target - ticket.bytes;
    if (delta <= 0) return;
    const fitsSmallLane = small && this.smallUsed + delta <= this.config.smallLaneBytes;
    if (fitsSmallLane) {
      ticket.inSmallLane = true;
      this.smallUsed += delta;
    } else if (ticket.inSmallLane) {
      // Growing out of (or not fitting) the small lane: move everything held.
      this.smallUsed -= ticket.bytes;
      ticket.inSmallLane = false;
      this.mainUsed += target;
      this.byKey.set(ticket.keyId, this.keyUsed(ticket.keyId) + target);
    } else {
      this.mainUsed += delta;
      this.byKey.set(ticket.keyId, this.keyUsed(ticket.keyId) + delta);
    }
    ticket.bytes = target;
    this.holders.add(ticket);
    this.startSampler();
  }

  private take(ticket: ByteTicket): void {
    if (ticket.bytes > 0) {
      if (ticket.inSmallLane) {
        this.smallUsed -= ticket.bytes;
      } else {
        this.mainUsed -= ticket.bytes;
        const left = this.keyUsed(ticket.keyId) - ticket.bytes;
        if (left <= 0) this.byKey.delete(ticket.keyId);
        else this.byKey.set(ticket.keyId, left);
      }
    }
    ticket.bytes = 0;
    ticket.inSmallLane = false;
    this.holders.delete(ticket);
    if (this.holders.size === 0) this.stopSampler();
  }

  private admit(w: Waiter): void {
    const i = this.waiters.indexOf(w);
    if (i !== -1) this.waiters.splice(i, 1);
    if (w.timer !== null) clearTimeout(w.timer);
    w.ticket.waiting = false;
    w.ticket.waitedMs += this.now() - w.enqueuedAt;
    this.grant(w.ticket, w.target, w.small);
    w.resolve();
  }

  /** Admit every waiter that now fits, in order; break a stall if there is one. */
  private pump(): void {
    let progressed = true;
    while (progressed) {
      progressed = false;
      let bigAhead = false;
      for (const w of [...this.waiters]) {
        if (!w.small && bigAhead) continue;
        if (this.fits(w)) {
          this.admit(w);
          progressed = true;
          break;
        }
        // Only a big waiting for ISOLATE room holds the bigs behind it; one
        // held by its own key's cap must not hold up other keys.
        if (!w.small && !this.blockedByKey(w)) bigAhead = true;
      }
    }
    // Nobody who holds bytes is running: they are all waiting to grow, or no
    // one holds anything. Nothing will ever be released, so admit the oldest.
    if (this.waiters.length > 0) {
      const running = [...this.holders].some((t) => !t.waiting);
      if (!running) {
        const oldest = this.waiters.reduce((a, b) => (a.enqueuedAt <= b.enqueuedAt ? a : b));
        this.admit(oldest);
        this.pump();
      }
    }
  }

  private expire(w: Waiter): void {
    const i = this.waiters.indexOf(w);
    if (i === -1) return;
    if (!this.oldGuardWouldRefuse(w.ticket)) {
      // The old code would have run this call at once, so it runs now rather
      // than fail: the queue may delay a call, never refuse one the old code
      // let through.
      w.ticket.forced = true;
      this.admit(w);
      this.pump();
      return;
    }
    this.waiters.splice(i, 1);
    w.ticket.waiting = false;
    const waited = this.now() - w.enqueuedAt;
    w.ticket.waitedMs += waited;
    w.ticket.timedOut = true;
    w.reject(new ByteBudgetBusyError(waited, w.target));
    this.pump();
  }

  private startSampler(): void {
    this.sample();
    if (this.sampler !== null) return;
    this.sampler = setInterval(() => this.sample(), 25);
    // Never keep a test runner (or an idle worker) alive for the sampler.
    try {
      (Deno as unknown as { unrefTimer?: (id: number) => void }).unrefTimer?.(
        this.sampler as unknown as number,
      );
    } catch { /* not Deno */ }
  }

  private stopSampler(): void {
    if (this.sampler === null) return;
    clearInterval(this.sampler);
    this.sampler = null;
  }

  sampleNow(): void {
    if (this.holders.size > 0) this.sample();
  }

  private sample(): void {
    const m = this.memory();
    if (m === null) return;
    for (const t of this.holders) if (m > t.memPeakBytes) t.memPeakBytes = m;
  }
}

/** Heap plus external (ArrayBuffers) of this isolate. */
function defaultMemoryProbe(): number | null {
  try {
    const u = Deno.memoryUsage();
    return u.heapUsed + u.external;
  } catch {
    return null;
  }
}

/** The isolate's budget. One per worker, like the memory limit it guards. */
export const isolateByteBudget = new ByteBudget();

// ── The current call ────────────────────────────────────────────────────────

const ticketStore = new AsyncLocalStorage<ByteTicket>();

/** Run `fn` with `ticket` as the current call's ticket. */
export function withByteTicket<T>(ticket: ByteTicket, fn: () => T): T {
  return ticketStore.run(ticket, fn);
}

export function currentByteTicket(): ByteTicket | undefined {
  return ticketStore.getStore();
}

/**
 * Reserve for `rawBytes` of mail about to be pulled into the isolate by the
 * current call. A no-op outside a tools/call. Throws ByteBudgetBusyError when
 * the wait times out; callers let it propagate (the dispatcher turns it into a
 * retryable busy result).
 */
export async function reserveForIncomingBytes(rawBytes: number): Promise<void> {
  const ticket = ticketStore.getStore();
  // Below this a reservation is noise: an ordinary read's message is small
  // and should not pay for the bookkeeping (or start the memory sampler).
  if (!ticket || !Number.isFinite(rawBytes) || rawBytes < RESERVE_FLOOR_BYTES) return;
  ticket.chargedBytes += rawBytes;
  await chargeWorkerCpu(ticket, rawBytes);
  await ticket.reserve(estimatePeakBytes(ticket.use, rawBytes));
}

// A summary FETCH can contain thousands of small literals. Charge the
// command as a whole before tokenizing, including bytes drained on the
// wire. Only retained data contributes to the memory reservation. A call
// already holding bytes must not wait on another holder doing the same.
export async function chargeSummaryFetch(bytes: number, retained: number): Promise<void> {
  const t = currentByteTicket();
  if (!t || t.released || bytes <= 0) return;
  t.summaryBytes += bytes;
  await chargeWorkerCpu(t, bytes, t.bytes === 0, t.summaryBytes);
  if (retained >= RESERVE_FLOOR_BYTES) {
    await t.reserve(estimatePeakBytes("read", retained));
  }
}

// The transfer model covers wire handling. Parsing is synchronous and can
// dominate short FETCHes. Bound elapsed time (which can include preemption)
// by rows and retained size. Charge it even when the input was below 4 MiB.
export function finishSummaryParse(start: number, rows: number, retained: number) {
  const ticket = currentByteTicket();
  if (!ticket) return;
  const elapsed = Math.max(0, performance.now() - start);
  ticket.stages.summary_parse = (ticket.stages.summary_parse ?? 0) + elapsed;
  ticket.summaryRows += rows;
  const cost = Math.min(elapsed, 5 + 4 * rows + 150 * retained / MB);
  ticket.summaryParseCost += cost;
  workerCpuEstimateMs += cost;
}

/** Operation metrics, without addresses, IDs, URLs or message data. */
export function operationMetrics(t = currentByteTicket()): Record<string, number> {
  if (!t) return {};
  return {
    estimated_cpu_ms: Math.round(WORKER_CPU_MODEL.perCallMs + t.summaryParseCost +
      (t.chargedBytes + t.summaryBytes) / MB * WORKER_CPU_MODEL.perRawMbMs),
    ...(t.summaryBytes ? { summary_wire_bytes: t.summaryBytes, ms_summary_parse: Math.round(t.stages.summary_parse ?? 0) } : {}),
    ...(t.summaryRows ? { summary_rows: t.summaryRows, preview_discarded_bytes: t.previewDiscarded,
      preview_extension_bytes: t.previewExtraBytes } : {}),
    ...(t.graphFolderPages ? { graph_batched_folder_pages: t.graphFolderPages } : {}),
    ...(t.previewReused ? { preview_reused: t.previewReused } : {}),
    ...(t.sharedListing ? { shared_listing: 1 } : {}),
    ...(t.sectionProbes ? { section_probes: t.sectionProbes, section_probe_ms: Math.round(t.sectionProbeMs) } : {}),
    ...t.sectionReasons,
    ...(t.chargedBytes ? { large_transfer_bytes: t.chargedBytes } : {}),
    ...(t.selectiveReads ? { selective_reads: t.selectiveReads, skipped_attachment_bytes: t.skippedAttachmentBytes } : {}),
    ...(t.graphAttempts ? {
      graph_attempts: t.graphAttempts, graph_peak_slots: t.graphPeakSlots,
      graph_queue_ms: t.graphWaitMs, graph_retry_ms: t.graphRetryMs,
      graph_lease_wait_ms: t.graphLeaseWaitMs, graph_read_lease_reuses: t.graphReadLeaseReuses,
      graph_declared_bytes: t.graphResponseBytes, graph_unknown_sizes: t.graphUnknownSizes,
    } : {}),
  };
}

// ── The worker's CPU budget ─────────────────────────────────────────────────
//
// Measured on staging 2026-12-06 (shutdown events carry `cpu_time_used`): the
// edge runtime kills a worker once its CPU time, summed over EVERY request it
// has served, passes about 2 s (kills seen at 2.2-3.1 s), and takes every
// in-flight request down with it (546). A worker boots in about 150 ms of
// CPU, an ordinary call costs it about 15 ms, and moving mail costs about
// 30 ms per MB of raw message (TLS, the byte string, parsing, the response):
// one 25 MB attachment took a fresh worker to 1.1 s, 35 MB to 1.57 s.
//
// So a worker can only move so many megabytes in its life, and a queue cannot
// change that. The runtime reports no per-worker CPU figure to user code
// (checked on staging 2026-12-07: process.cpuUsage() reads 0 and EdgeRuntime
// exposes only waitUntil), so this is an estimate from the measured costs.
// An estimate alone must never refuse a call the old code ran: a refused call
// that lands on the same warm worker again is refused again, where a call
// that kills the worker is retried on a fresh one. The one refusal left is a
// key's third parallel byte-heavy call, which the old count guard refused
// outright anyway.
//
// What the estimate does otherwise: a large transfer it says could finish the
// worker off first WAITS until no other call on the worker holds bytes, then
// runs. If the worker then dies, it dies with this call alone (the old code
// would have died with every call in flight), and the client's retry lands on
// a fresh worker. A wait that does not see the worker clear within
// `deferWaitMs` runs anyway: the cost of a wrong estimate is a few seconds of
// waiting, never a failure. The released log line carries `cpu_deferred` and
// `cpu_waited_ms` next to the estimate, for calibration against the runtime's
// own shutdown figure.

export const WORKER_CPU_MODEL = {
  bootMs: 150,
  perCallMs: 15,
  perRawMbMs: 30,
  /** A large transfer that would take the estimate past this waits to run alone. */
  budgetMs: 1800,
  /** Transfers cheaper than this never wait for CPU. */
  alwaysAllowMs: 120,
  /** Longest such a transfer waits for the worker's other transfers; then it runs anyway. */
  deferWaitMs: 20_000,
  /** How often the wait looks again. */
  deferPollMs: 50,
};

let workerCpuEstimateMs = WORKER_CPU_MODEL.bootMs;

/** For tests. */
export function resetWorkerCpuEstimate(ms = WORKER_CPU_MODEL.bootMs): void {
  workerCpuEstimateMs = ms;
}

export function workerCpuEstimate(): number {
  return workerCpuEstimateMs;
}

async function chargeWorkerCpu(ticket: ByteTicket, rawBytes: number, canWait = true, cumulative = rawBytes): Promise<void> {
  const cost = (rawBytes / MB) * WORKER_CPU_MODEL.perRawMbMs;
  if (
    canWait && cumulative / MB * WORKER_CPU_MODEL.perRawMbMs > WORKER_CPU_MODEL.alwaysAllowMs &&
    workerCpuEstimateMs + cost > WORKER_CPU_MODEL.budgetMs &&
    ticket.budget.othersHoldBytes(ticket)
  ) {
    // The one refusal: a key's third parallel byte-heavy call, which the old
    // count guard refused outright too. Running it here would risk the
    // worker, and with it the key's other calls in flight (staging
    // 2026-12-07: deferring instead let one 16-way burst kill the worker
    // mid-response).
    if (ticket.budget.oldGuardWouldRefuse(ticket)) {
      ticket.timedOut = true;
      ticket.cpuRefused = true;
      throw new ByteBudgetBusyError(0, 0);
    }
    ticket.cpuDeferred = true;
    const started = Date.now();
    while (
      ticket.budget.othersHoldBytes(ticket) &&
      Date.now() - started < WORKER_CPU_MODEL.deferWaitMs
    ) {
      await new Promise((r) => setTimeout(r, WORKER_CPU_MODEL.deferPollMs));
    }
    ticket.cpuWaitedMs += Date.now() - started;
  }
  workerCpuEstimateMs += cost;
}

/** As above, from a fetch Response's declared Content-Length, when it has one. */
export async function reserveForResponse(response: Response): Promise<void> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > 0) {
    try {
      await reserveForIncomingBytes(declared);
    } catch (err) {
      await response.body?.cancel().catch(() => {});
      throw err;
    }
  }
}

/** True for the error a timed-out reservation throws, however it was wrapped. */
export function isByteBudgetBusy(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 5 && e; i++) {
    if (e instanceof ByteBudgetBusyError) return true;
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * The log fields of one call's ticket, numbers only. Empty when the call never
 * reserved anything, so ordinary calls' log lines are unchanged.
 */
export function byteTicketLogFields(ticket: ByteTicket | undefined): Record<string, number | boolean> {
  if (!ticket || (ticket.peakRequested === 0 && !ticket.cpuRefused)) return {};
  return {
    byte_reserved_mb: Math.round((ticket.peakRequested / MB) * 10) / 10,
    byte_wait_ms: ticket.waitedMs,
    byte_waits: ticket.waits,
    ...(ticket.timedOut ? { byte_busy: true } : {}),
    ...(ticket.forced ? { byte_forced: true } : {}),
    ...(ticket.cpuRefused ? { cpu_refused: true } : {}),
    ...(ticket.cpuDeferred ? { cpu_deferred: true, cpu_waited_ms: ticket.cpuWaitedMs } : {}),
    worker_cpu_est_ms: Math.round(workerCpuEstimateMs),
    ...(ticket.memPeakBytes > 0 ? { mem_peak_mb: Math.round(ticket.memPeakBytes / MB) } : {}),
    ...Object.fromEntries(Object.entries(ticket.stages).map(([k, v]) => [`ms_${k}`, Math.round(v)])),
  };
}

/**
 * Charge `ms` to the current call's `name` stage, for the released log line.
 * A no-op outside a call. Durations only, never data.
 */
export function recordStage(name: string, startedAt: number): void {
  const ticket = ticketStore.getStore();
  if (!ticket) return;
  ticket.stages[name] = (ticket.stages[name] ?? 0) + (performance.now() - startedAt);
}

/** Which use a dispatch puts its bytes to, for the peak estimate. */
export function byteUseFor(dispatchName: string): ByteUse {
  switch (dispatchName) {
    case "email_attachment":
    case "email_extract":
    // MCPE-33: reads one attachment (or the .eml) like a download, then
    // uploads it; the JSON response carries no bytes.
    case "email_save_to_cloud":
      return "download";
    case "email_original":
      return "original";
    case "email_forward":
      return "forward";
    case "email_send":
    case "email_reply":
    case "draft_send":
      return "send";
    default:
      return "read";
  }
}

// ── Holding a ticket until the response is serialised ───────────────────────
//
// A download's largest moment is often AFTER its handler returns: the JSON-RPC
// response carrying the base64 is stringified and encoded on the way out. So
// a ticket is released when the request ends (serveMetered's finally), not
// when the handler returns. A request scope that has already closed (an SSE
// response whose work outlives the handler that returned it) releases at once.

interface RequestByteScope {
  tickets: ByteTicket[];
  closed: boolean;
  /** A streamed response body still holds the result (json-stream.ts). */
  held: boolean;
}

const requestScopeStore = new AsyncLocalStorage<RequestByteScope>();

function releaseScope(scope: RequestByteScope): void {
  for (const t of scope.tickets.splice(0)) releaseAndLog(t);
}

/** Run one HTTP request inside a scope that releases its tickets at the end. */
export async function withRequestByteScope<T>(fn: () => Promise<T>): Promise<T> {
  const scope: RequestByteScope = { tickets: [], closed: false, held: false };
  try {
    return await requestScopeStore.run(scope, fn);
  } finally {
    scope.closed = true;
    if (!scope.held) releaseScope(scope);
  }
}

/** Release now, or when the request this call belongs to ends. */
export function releaseAtRequestEnd(ticket: ByteTicket): void {
  const scope = requestScopeStore.getStore();
  if (!scope || (scope.closed && !scope.held)) {
    releaseAndLog(ticket);
    return;
  }
  scope.tickets.push(ticket);
}

/**
 * Keep this request's tickets until the returned function is called: a
 * streamed response body still holds the result's bytes after the handler
 * has returned. Null outside a request scope.
 */
export function holdRequestTickets(): (() => void) | null {
  const scope = requestScopeStore.getStore();
  if (!scope) return null;
  scope.held = true;
  let done = false;
  const started = performance.now();
  return () => {
    if (done) return;
    done = true;
    scope.held = false;
    for (const t of scope.tickets) t.stages["stream"] = performance.now() - started;
    sampleMemoryNow();
    if (scope.closed) releaseScope(scope);
  };
}

/**
 * Record the isolate's memory on every ticket holding bytes, now. The interval
 * sampler cannot run while a long synchronous step (a decode, an encode, a
 * stringify) holds the thread, which is exactly when memory peaks, so the
 * heavy steps call this right after they finish.
 */
export function sampleMemoryNow(): void {
  isolateByteBudget.sampleNow();
}

/**
 * The memory peak is only complete once the response has been built, which is
 * after the `tools/call` line was written, so a call that reserved anything
 * logs one more line here. Numbers only.
 */
function releaseAndLog(ticket: ByteTicket): void {
  const fields = byteTicketLogFields(ticket);
  ticket.release();
  if (Object.keys(fields).length === 0) return;
  console.log("[mcp-server] byte_budget: released", {
    key_id: ticket.keyId,
    ...(ticket.label ? { dispatch_name: ticket.label.dispatch, call_seq: ticket.label.callSeq } : {}),
    use: ticket.use,
    held_ms: Date.now() - ticket.openedAt,
    native_b64: NATIVE_BASE64,
    ...fields,
  });
}

/**
 * The tool result text for a call whose reservation timed out. Only a call the
 * old count guard would also have refused gets it (ByteBudget.expire).
 */
export function byteBudgetBusyText(toolName: string): string {
  return (
    `${toolName}: this API key already had two large downloads running when this one ` +
    "started, and the server could not take a third at that moment, so it was stopped " +
    "before it finished (nothing was changed). Retry this exact request once one of the " +
    "others has finished."
  );
}

/** The error code of that result, in `_meta` and the activity log. */
export const BYTE_BUDGET_BUSY_CODE = "server_busy_large_files";

/** Open the current tools/call's ticket. */
export function openCallByteTicket(keyId: string, dispatchName: string, callSeq: number): ByteTicket {
  workerCpuEstimateMs += WORKER_CPU_MODEL.perCallMs;
  const ticket = isolateByteBudget.open(
    keyId,
    byteUseFor(dispatchName),
    OLD_GUARD_HEAVY_DISPATCHES.has(dispatchName),
  );
  ticket.label = { dispatch: dispatchName, callSeq };
  return ticket;
}
