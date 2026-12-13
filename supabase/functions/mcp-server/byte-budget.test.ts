import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  ByteBudget,
  ByteBudgetBusyError,
  byteTicketLogFields,
  chargeSummaryFetch, operationMetrics, finishSummaryParse,
  currentByteTicket,
  estimatePeakBytes,
  isByteBudgetBusy,
  reserveForIncomingBytes,
  resetWorkerCpuEstimate,
  WORKER_CPU_MODEL,
  workerCpuEstimate,
  withByteTicket,
} from "./byte-budget.ts";

const MB = 1024 * 1024;

function budget(over: Partial<ConstructorParameters<typeof ByteBudget>[0]> = {}) {
  return new ByteBudget(
    {
      isolateBytes: 100 * MB,
      perKeyBytes: 80 * MB,
      smallBytes: 10 * MB,
      smallLaneBytes: 30 * MB,
      waitTimeoutMs: 200,
      ...over,
    },
    () => Date.now(),
    () => null,
  );
}

const tick = () => new Promise((r) => setTimeout(r, 0));

Deno.test("sixteen small parallel downloads on one key are all admitted at once", async () => {
  const b = budget();
  const tickets = Array.from({ length: 16 }, () => b.open("k1", "download"));
  // 16 x 5 MB peak = 80 MB: the small lane takes 30, the main lane the rest.
  await Promise.all(tickets.map((t) => t.reserve(5 * MB)));
  assertEquals(tickets.every((t) => t.waits === 0), true);
  tickets.forEach((t) => t.release());
  assertEquals(b.stats().mainUsed, 0);
  assertEquals(b.stats().smallUsed, 0);
});

Deno.test("a small file is not refused or queued behind running big ones", async () => {
  const b = budget();
  const big1 = b.open("k1", "download");
  const big2 = b.open("k2", "download");
  await big1.reserve(60 * MB);
  await big2.reserve(40 * MB); // main lane now full
  const small = b.open("k1", "download");
  await small.reserve(4 * MB);
  assertEquals(small.waits, 0);
  assert(small.inSmallLane);
  [big1, big2, small].forEach((t) => t.release());
});

Deno.test("a big reservation waits for room and is admitted on release, not refused", async () => {
  const b = budget({ waitTimeoutMs: 2000 });
  const a = b.open("k1", "download");
  await a.reserve(70 * MB);
  const c = b.open("k1", "download");
  let admitted = false;
  const p = c.reserve(50 * MB).then(() => (admitted = true));
  await tick();
  assertEquals(admitted, false);
  a.release();
  await p;
  assertEquals(admitted, true);
  assertEquals(c.waits, 1);
  c.release();
});

Deno.test("a wait that times out is admitted anyway when the old count guard would have run the call", async () => {
  const b = budget({ waitTimeoutMs: 30 });
  const a = b.open("k1", "download", true);
  await a.reserve(90 * MB);
  // Another key, and this key's second heavy call: the old guard ran both.
  const c = b.open("k2", "download", true);
  const d = b.open("k1", "download", true);
  await c.reserve(50 * MB);
  await d.reserve(50 * MB);
  for (const t of [c, d]) {
    assertEquals(t.timedOut, false);
    assertEquals(t.forced, true);
    assertEquals(byteTicketLogFields(t)["byte_forced"], true);
  }
  // A call the old guard never counted (an ordinary read) is never refused either.
  const r = b.open("k1", "read");
  await r.reserve(50 * MB);
  assertEquals(r.forced, true);
  [a, c, d, r].forEach((t) => t.release());
  assertEquals(b.stats().mainUsed, 0);
});

Deno.test("a wait that times out is refused only where the old guard refused: a key's third heavy call", async () => {
  const b = budget({ waitTimeoutMs: 30 });
  const a1 = b.open("k1", "download", true);
  const a2 = b.open("k1", "download", true);
  await a1.reserve(60 * MB);
  await a2.reserve(10 * MB);
  const c = b.open("k1", "download", true);
  assertEquals(c.heavyAheadAtOpen, 2);
  const err = await assertRejects(() => c.reserve(50 * MB), ByteBudgetBusyError);
  assert(isByteBudgetBusy(new Error("wrapped", { cause: err })));
  assertEquals(c.timedOut, true);
  assertEquals(byteTicketLogFields(c)["byte_busy"], true);
  // Once a handler has ended, it no longer counts toward the key's running calls.
  a2.endHandler();
  const e = b.open("k1", "download", true);
  assertEquals(e.heavyAheadAtOpen, 2); // a1 and c are still running
  c.release();
  const f = b.open("k1", "download", true);
  assertEquals(f.heavyAheadAtOpen, 2); // a1 and e
  [a1, a2, e, f].forEach((t) => t.release());
  assertEquals(b.open("k1", "download", true).heavyAheadAtOpen, 0);
  assertEquals(b.stats().mainUsed, 0);
});

Deno.test("a lone file bigger than the whole budget runs when the isolate is idle", async () => {
  const b = budget();
  const t = b.open("k1", "original");
  await t.reserve(300 * MB);
  assertEquals(t.waits, 1); // queued, then admitted by the stall breaker
  assertEquals(t.bytes, 300 * MB);
  t.release();
  assertEquals(b.stats().mainUsed, 0);
});

Deno.test("per key cap: one key's fan-out leaves room for another key", async () => {
  const b = budget({ waitTimeoutMs: 2000 });
  const a1 = b.open("k1", "download");
  const a2 = b.open("k1", "download");
  await a1.reserve(50 * MB);
  let a2In = false;
  const p = a2.reserve(40 * MB).then(() => (a2In = true)); // 90 > 80 per key
  await tick();
  assertEquals(a2In, false);
  const other = b.open("k2", "download");
  await other.reserve(15 * MB); // a different key still gets in at once
  assertEquals(other.waits, 0);
  a1.release();
  await p;
  [a2, other].forEach((t) => t.release());
});

Deno.test("bigs keep arrival order; a later big does not overtake a waiting one", async () => {
  const b = budget({ waitTimeoutMs: 2000 });
  const running = b.open("k1", "download");
  await running.reserve(70 * MB);
  const order: string[] = [];
  const first = b.open("k2", "download");
  const second = b.open("k3", "download");
  const p1 = first.reserve(60 * MB).then(() => order.push("first"));
  const p2 = second.reserve(20 * MB).then(() => order.push("second")); // would fit, but must not overtake
  await tick();
  assertEquals(order, []);
  running.release();
  await Promise.all([p1, p2]);
  assertEquals(order, ["first", "second"]);
  [first, second].forEach((t) => t.release());
});

Deno.test("two holders that both wait to grow do not deadlock", async () => {
  const b = budget({ waitTimeoutMs: 2000 });
  const x = b.open("k1", "read");
  const y = b.open("k2", "read");
  await x.reserve(45 * MB);
  await y.reserve(45 * MB);
  // Both grow at once; neither can fit while the other holds.
  await Promise.all([x.reserve(70 * MB), y.reserve(70 * MB).then(() => {})].map((p, i) =>
    i === 0 ? p.then(() => x.release()) : p
  ));
  y.release();
  assertEquals(b.stats().mainUsed, 0);
});

Deno.test("release while waiting leaves the queue and frees nothing twice", async () => {
  const b = budget({ waitTimeoutMs: 2000 });
  const a = b.open("k1", "download");
  await a.reserve(90 * MB);
  const c = b.open("k2", "download");
  const p = c.reserve(50 * MB);
  await tick();
  c.release();
  await p; // resolves: the call is over anyway
  c.release();
  a.release();
  assertEquals(b.stats(), { mainUsed: 0, smallUsed: 0, waiting: 0, holders: 0 });
});

Deno.test("a small-lane ticket that grows big moves all its bytes to the main lane", async () => {
  const b = budget();
  const t = b.open("k1", "download");
  await t.reserve(5 * MB);
  assertEquals(b.stats().smallUsed, 5 * MB);
  await t.reserve(40 * MB);
  assertEquals(b.stats().smallUsed, 0);
  assertEquals(b.stats().mainUsed, 40 * MB);
  t.release();
  assertEquals(b.stats().mainUsed, 0);
});

Deno.test("reserveForIncomingBytes is a no-op outside a call and uses the ticket inside one", async () => {
  await reserveForIncomingBytes(10 * MB); // no ticket: nothing happens
  const b = budget();
  const t = b.open("k1", "download");
  await withByteTicket(t, async () => {
    assertEquals(currentByteTicket(), t);
    await reserveForIncomingBytes(3 * MB);
  });
  assertEquals(t.bytes, estimatePeakBytes("download", 3 * MB));
  assertEquals(byteTicketLogFields(t)["byte_waits"], 0);
  t.release();
});

Deno.test("log fields stay empty for a call that never reserved", () => {
  const b = budget();
  assertEquals(byteTicketLogFields(b.open("k1", "read")), {});
  assertEquals(byteTicketLogFields(undefined), {});
});

Deno.test("the CPU estimate never refuses: a large transfer alone on the worker runs at once", async () => {
  const b = budget();
  resetWorkerCpuEstimate(WORKER_CPU_MODEL.budgetMs - 200);
  try {
    const big = b.open("k1", "download", true);
    // 30 MB raw costs about 900 ms by the model: over what is left, but no
    // other call holds bytes, so there is nobody to protect by waiting.
    await withByteTicket(big, () => reserveForIncomingBytes(30 * MB));
    assertEquals(big.cpuDeferred, false);
    assertEquals(big.timedOut, false);
    assert(big.bytes > 0);
    big.release();
  } finally {
    resetWorkerCpuEstimate();
  }
  assertEquals(workerCpuEstimate(), WORKER_CPU_MODEL.bootMs);
});

Deno.test("the CPU estimate refuses only a key's third parallel heavy call, as the old guard did", async () => {
  const b = budget();
  resetWorkerCpuEstimate(WORKER_CPU_MODEL.budgetMs - 200);
  try {
    const one = b.open("k1", "download", true);
    const two = b.open("k1", "download", true);
    await one.reserve(5 * MB);
    const third = b.open("k1", "download", true);
    await assertRejects(() => withByteTicket(third, () => reserveForIncomingBytes(30 * MB)), ByteBudgetBusyError);
    assertEquals(third.cpuRefused, true);
    assertEquals(third.timedOut, true);
    assertEquals(byteTicketLogFields(third)["cpu_refused"], true);
    [one, two, third].forEach((t) => t.release());
  } finally {
    resetWorkerCpuEstimate();
  }
});

Deno.test("the CPU estimate makes a large transfer wait for the worker's other transfers, then run", async () => {
  const b = budget({ waitTimeoutMs: 5000 });
  resetWorkerCpuEstimate(WORKER_CPU_MODEL.budgetMs - 200);
  try {
    const running = b.open("k2", "download", true);
    await running.reserve(5 * MB);
    const big = b.open("k1", "download", true);
    let done = false;
    const p = withByteTicket(big, () => reserveForIncomingBytes(30 * MB)).then(() => (done = true));
    await new Promise((r) => setTimeout(r, WORKER_CPU_MODEL.deferPollMs * 3));
    assertEquals(done, false); // waiting, not refused
    running.release();
    await p;
    assertEquals(big.cpuDeferred, true);
    assertEquals(big.timedOut, false);
    assert(big.cpuWaitedMs > 0);
    assertEquals(byteTicketLogFields(big)["cpu_deferred"], true);
    // A small transfer never waits for CPU.
    const other = b.open("k3", "download");
    await other.reserve(1 * MB);
    const small = b.open("k1", "download");
    await withByteTicket(small, () => reserveForIncomingBytes(2 * MB)); // ~60 ms
    assertEquals(small.cpuDeferred, false);
    [big, other, small].forEach((t) => t.release());
  } finally {
    resetWorkerCpuEstimate();
  }
});

Deno.test("summary CPU counts drained bytes while memory only counts retained bytes",async()=>{
  resetWorkerCpuEstimate();
  const t=budget().open("key","read");
  const before=workerCpuEstimate();
  await withByteTicket(t,()=>chargeSummaryFetch(10*MB,1024));
  assertEquals(t.bytes,0);
  assertEquals(workerCpuEstimate()-before,10*WORKER_CPU_MODEL.perRawMbMs);
  assertEquals(operationMetrics(t).summary_wire_bytes,10*MB);
  t.release();
  resetWorkerCpuEstimate();
});

Deno.test("small summary pages contribute bounded measured parse cost to worker and call",async()=>{
  const t=budget().open("key","read");
  resetWorkerCpuEstimate();
  const before=workerCpuEstimate();
  await withByteTicket(t,async()=>{
    await chargeSummaryFetch(4096,4096);
    finishSummaryParse(performance.now()-5000,10,4096);
  });
  assert(t.summaryParseCost>=45&&t.summaryParseCost<46);
  assert(workerCpuEstimate()>before+45);
  assertEquals(operationMetrics(t).summary_rows,10);
  assertEquals(operationMetrics(t).estimated_cpu_ms,61);
  t.release();
  resetWorkerCpuEstimate();
});
