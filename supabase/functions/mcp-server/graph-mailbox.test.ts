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
