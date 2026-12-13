import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { firstOpenSocket } from "./imap-slow-dial.ts";

function socket() {
  return {
    closed: 0,
    close() {
      this.closed++;
    },
  };
}

Deno.test("healthy direct dials and prompt refusals never open an extra transport", async () => {
  let attempts = 0;
  const backup = async () => {
    attempts++;
    return socket();
  };
  const s = socket();
  const result = await firstOpenSocket(Promise.resolve(s), backup, 0);
  assertEquals(result.viaRelay, false);
  assertEquals(s.closed, 0);
  await assertRejects(
    () => firstOpenSocket(Promise.reject(Error("denied")), backup, 0),
    Error,
    "denied",
  );
  assertEquals(attempts, 0);
});

Deno.test("only the first open transport is handed to authentication, late sockets close", async () => {
  for (const viaRelay of [true, false]) {
    const direct = Promise.withResolvers<ReturnType<typeof socket>>();
    const relay = Promise.withResolvers<ReturnType<typeof socket>>();
    const ready = Promise.withResolvers<void>();
    const result = firstOpenSocket(direct.promise, () => {
      ready.resolve();
      return relay.promise;
    }, 0);
    await ready.promise;
    const a = socket(), b = socket();
    (viaRelay ? relay : direct).resolve(a);
    assertEquals((await result).viaRelay, viaRelay);
    (viaRelay ? direct : relay).resolve(b);
    await new Promise((r) => setTimeout(r, 1));
    assertEquals([a.closed, b.closed], [0, 1]);
  }
});

Deno.test("a failed backup leaves the original direct dial alive", async () => {
  const direct = Promise.withResolvers<ReturnType<typeof socket>>();
  const ready = Promise.withResolvers<void>();
  const result = firstOpenSocket(direct.promise, async () => {
    ready.resolve();
    throw Error("unavailable");
  }, 0);
  await ready.promise;
  direct.resolve(socket());
  assertEquals((await result).viaRelay, false);
});
