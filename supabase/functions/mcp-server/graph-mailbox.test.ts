import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { GraphMailboxQueue } from "./graph-mailbox.ts";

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
