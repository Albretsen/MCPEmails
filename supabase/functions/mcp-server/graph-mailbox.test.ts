import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { GraphMailboxQueue, GraphReadSeries } from "./graph-mailbox.ts";

Deno.test("Graph workers share mailbox leases, local FIFO batches take four slots, failures release", async () => {
  const tails = new Map<string, Promise<void>>();
  let count = 0;
  async function acquire(key: string) {
    const prev = tails.get(key);
    const gate = Promise.withResolvers<void>();
    tails.set(key, gate.promise);
    await prev;
    count++;
    return {
      held: true,
      release() {
        count--;
        gate.resolve();
      },
    };
  }
  const a = new GraphMailboxQueue(acquire), b = new GraphMailboxQueue(acquire);
  const gate = Promise.withResolvers<void>();
  const order: number[] = [];
  const first = Array.from(
    { length: 5 },
    (_, i) =>
      a.run("A", false, async () => {
        order.push(i);
        await gate.promise;
      }),
  );
  const fail = assertRejects(() =>
    a.run("a", true, async () => {
      order.push(5);
      throw Error("503");
    })
  );
  const next = a.run("a", false, async () => {
    order.push(6);
  });
  const remote = b.run("a", false, async () => {
    order.push(7);
  });
  await b.run("other", false, async () => {
    assertEquals(count, 2);
  });
  assertEquals(order, [0, 1, 2, 3]);
  gate.resolve();
  await Promise.all([...first, fail, next, remote]);
  assertEquals(order, [0, 1, 2, 3, 4, 5, 6, 7]);
  assertEquals(count, 0);
});

import {
  configureGraphCooldowns,
  publishGraphCooldown,
  runGraphBackground,
  waitGraphCooldown,
} from "./graph-cooldown.ts";

Deno.test("shared Graph cooldown is per mailbox, longest wins, foreground never waits", async () => {
  const expires = new Map<string, number>();
  let reads = 0;
  configureGraphCooldowns({
    async until(key) {
      reads++;
      return expires.get(key) ?? 0;
    },
    async extend(key, seconds) {
      expires.set(
        key,
        Math.max(Date.now() + seconds * 1000, expires.get(key) ?? 0),
      );
    },
  });
  const waits: number[] = [];
  const sleep = async (ms: number) => {
    waits.push(ms);
  };
  try {
    await publishGraphCooldown("USER@example.com", 7900);
    await publishGraphCooldown("user@example.com", 2000);
    await waitGraphCooldown("user@example.com", sleep);
    assertEquals(reads, 0);
    await runGraphBackground(() => waitGraphCooldown("a@example.com", sleep));
    await runGraphBackground(() =>
      waitGraphCooldown("user@example.com", sleep)
    );
    assertEquals(waits.length, 1);
    assertEquals(waits[0] > 7000 && waits[0] <= 8000, true);
    assertEquals(
      [...expires.keys()].every((k) => /^[0-9a-f]{64}$/.test(k)),
      true,
    );
  } finally {
    configureGraphCooldowns(null);
  }
});

Deno.test("interactive Graph calls pass newly queued background work", async () => {
  const q = new GraphMailboxQueue(async () => ({ held: true, release() {} }));
  const start = Promise.withResolvers<void>(),
    gate = Promise.withResolvers<void>();
  const active = q.run("key", true, () => {
    start.resolve();
    return gate.promise;
  });
  await start.promise;
  const order: string[] = [];
  const bg = runGraphBackground(() =>
    q.run("key", true, async () => order.push("bg"))
  );
  const fg = q.run("key", false, async () => order.push("fg"));
  gate.resolve();
  await Promise.all([bg, fg, active]);
  assertEquals(order, ["fg", "bg"]);
});

Deno.test("serial Graph reads reuse at most four requests and yield on completion or failure", async () => {
  let acquired = 0, released = 0;
  const queue = new GraphMailboxQueue(async () => {
    acquired++;
    return {
      held: true,
      release() {
        released++;
      },
    };
  });
  const series = new GraphReadSeries();
  const read = (ok = true) =>
    series.run(() => queue.run("a", false, async () => ok, (result) => result));
  await read();
  await read();
  await read();
  assertEquals([acquired, released], [1, 0]);
  await read();
  assertEquals([acquired, released], [1, 1]);
  await read();
  await read(false);
  assertEquals([acquired, released], [2, 2]);
  await read();
  await assertRejects(() =>
    series.run(() =>
      queue.run("a", false, async () => {
        throw Error("fetch");
      }, () => true)
    )
  );
  assertEquals([acquired, released], [3, 3]);
  await read();
  series.close();
  series.close();
  assertEquals([acquired, released], [4, 4]);
});

Deno.test("Graph read series release during idle gaps and never release someone else's in-flight request", async () => {
  let released = 0;
  const queue = new GraphMailboxQueue(async () => ({
    held: true,
    release() {
      released++;
    },
  }));
  const series = new GraphReadSeries();
  const read = () =>
    series.run(() => queue.run("a", false, async () => true, () => true));
  await read();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assertEquals(released, 1);
  await read();
  const gate = Promise.withResolvers<void>();
  const other = queue.run("a", true, () => gate.promise);
  series.close();
  assertEquals(released, 1);
  gate.resolve();
  await other;
  assertEquals(released, 2);
  await runGraphBackground(read);
  assertEquals(released, 3);
});
