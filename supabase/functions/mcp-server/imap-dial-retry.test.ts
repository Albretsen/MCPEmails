// Redialling a host that resets most connections at random (imap.free.fr on
// 2026-12-06). See dialRetryingRefusals in imap-client.ts.
import { dialRetryingRefusals, IMAP_REFUSED_DIAL_ATTEMPTS, isConnectionRefused } from "./imap-client.ts";

function assertEquals<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) throw new Error(`${message}: expected ${String(expected)}, got ${String(actual)}`);
}

const noSleep = () => Promise.resolve();
const refused = () => new Deno.errors.ConnectionRefused("Connection refused (os error 111)");

Deno.test("a refusal is recognised by class and by message", () => {
  assertEquals(isConnectionRefused(refused()), true, "Deno class");
  assertEquals(isConnectionRefused(new Error("Connection refused (os error 111)")), true, "message");
  assertEquals(isConnectionRefused(new Error("IMAP connect timed out after 10000ms")), false, "a timeout is not one");
  assertEquals(isConnectionRefused("refused"), false, "a non-error is not one");
});

Deno.test("refused dials are retried until one connects", async () => {
  let calls = 0;
  const seen: number[] = [];
  const result = await dialRetryingRefusals(() => {
    calls++;
    return calls < 3 ? Promise.reject(refused()) : Promise.resolve("conn");
  }, { sleep: noSleep, onRefused: (n) => seen.push(n) });
  assertEquals(result, "conn", "the third dial's socket");
  assertEquals(calls, 3, "dialled three times");
  assertEquals(seen.join(","), "1,2", "each refusal reported");
});

Deno.test("the run stops at the attempt limit and throws the last refusal", async () => {
  let calls = 0;
  let thrown: unknown;
  try {
    await dialRetryingRefusals(() => {
      calls++;
      return Promise.reject(refused());
    }, { attempts: 5, sleep: noSleep });
  } catch (err) {
    thrown = err;
  }
  assertEquals(calls, 5, "no more than the limit");
  assertEquals(isConnectionRefused(thrown), true, "the refusal reaches the relay fallback unchanged");
});

Deno.test("any other failure is not retried", async () => {
  let calls = 0;
  let thrown: unknown;
  try {
    await dialRetryingRefusals(() => {
      calls++;
      return Promise.reject(new Error("IMAP connect timed out after 10000ms"));
    }, { sleep: noSleep });
  } catch (err) {
    thrown = err;
  }
  assertEquals(calls, 1, "dialled once");
  assertEquals((thrown as Error).message.includes("timed out"), true, "the original error");
});

Deno.test("a first dial that connects is not delayed", async () => {
  let slept = 0;
  const result = await dialRetryingRefusals(() => Promise.resolve("conn"), {
    sleep: () => {
      slept++;
      return Promise.resolve();
    },
  });
  assertEquals(result, "conn", "connected");
  assertEquals(slept, 0, "no pause");
});

Deno.test("by default a refusing host gets at most three dials", async () => {
  let calls = 0;
  try {
    await dialRetryingRefusals(() => {
      calls++;
      return Promise.reject(refused());
    }, { sleep: noSleep });
  } catch { /* expected */ }
  assertEquals(IMAP_REFUSED_DIAL_ATTEMPTS, 3, "the default limit");
  assertEquals(calls, 3, "three dials in all");
});
