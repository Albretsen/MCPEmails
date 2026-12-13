import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { PendingListings } from "./imap-pending-list.ts";

Deno.test("listing joins end before SELECT, keep distinct callers separate and never reuse settled data", async () => {
  const lists = new PendingListings<{ rows: number[] }>();
  const connected = Promise.withResolvers<void>(),
    selected = Promise.withResolvers<void>(),
    fetched = Promise.withResolvers<void>();
  let calls = 0, joins = 0;
  const read = async (seal: () => void) => {
    const id = ++calls;
    await connected.promise;
    seal();
    selected.resolve();
    await fetched.promise;
    return { rows: [id] };
  };
  const first = lists.run("key", read);
  const joined = lists.run("key", read, () => joins++);
  const other = lists.run("other", read);
  connected.resolve();
  await selected.promise;
  const late = lists.run("key", read);
  fetched.resolve();
  const a = await first;
  a.rows[0] = 9;
  assertEquals((await joined).rows, [1]);
  assertEquals((await other).rows, [2]);
  assertEquals((await late).rows, [3]);
  assertEquals((await lists.run("key", read)).rows, [4]);
  assertEquals(joins, 1);
});
Deno.test("failed pending listings cannot poison the next request", async () => {
  const lists = new PendingListings<number>();
  await assertRejects(() =>
    lists.run("key", () => Promise.reject(Error("disconnected")))
  );
  assertEquals(await lists.run("key", () => Promise.resolve(3)), 3);
});
