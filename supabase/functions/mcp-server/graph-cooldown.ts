// Only the unattended dispatcher waits for a shared cooldown. An interactive
// request still has its own bounded Retry-After policy.
import { AsyncLocalStorage } from "node:async_hooks";
import { mailboxKey } from "./imap-connection-lease.ts";

const background = new AsyncLocalStorage<boolean>();
export const runGraphBackground = <T>(fn: () => Promise<T>) =>
  background.run(true, fn);
export const isGraphBackground = () => background.getStore() === true;

interface Cooldowns {
  extend(key: string, seconds: number): Promise<void>;
  until(key: string): Promise<number>;
}

let store: Cooldowns | null = null;
export function configureGraphCooldowns(next: Cooldowns | null) {
  store = next;
}

const keyOf = (mailbox: string) =>
  mailboxKey("graph.microsoft.com/background-cooldown", mailbox);

async function persistCooldown(
  mailbox: string | undefined,
  delay: number,
) {
  if (!store || !mailbox || !Number.isFinite(delay) || delay <= 0) return;
  try {
    // Expiring independent rows allow concurrent notices to coexist.
    // The longest wins even when the shorter one arrives last.
    await store.extend(
      await keyOf(mailbox),
      Math.ceil(Math.min(delay, 300_000) / 1000),
    );
  } catch {
    console.warn("[mcp-server] graph_cooldown_write_failed");
  }
}

export async function waitGraphCooldown(
  mailbox: string,
  sleep: (ms: number) => Promise<void>,
) {
  if (!store || !isGraphBackground()) return;
  try {
    const ms = Math.max(
      0,
      (await store.until(await keyOf(mailbox))) - Date.now(),
    );
    if (ms > 0) {
      // Never hold a concurrency slot while waiting. Reserve enough of the
      // dispatcher's search budget for the actual request.
      const wait = Math.min(ms, 10_000);
      console.info("[mcp-server] graph_background_delay", { wait_ms: wait });
      await sleep(wait);
    }
  } catch {
    console.warn("[mcp-server] graph_cooldown_read_failed");
  }
}

// Publishing a background hint must not consume the interactive retry budget.
export async function publishGraphCooldown(
  mailbox: string | undefined,
  delay: number,
) {
  if (!mailbox || !store) return;
  const task = persistCooldown(mailbox, delay);
  const runtime =
    (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<void>) => void } })
      .EdgeRuntime;
  if (!isGraphBackground() && runtime?.waitUntil) runtime.waitUntil(task);
  else await task;
}
