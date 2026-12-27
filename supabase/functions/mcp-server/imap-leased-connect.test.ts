// ---------------------------------------------------------------------------
// ImapClient.connect with the per-mailbox queue (imap-connection-lease.ts).
//
// What these pin, from the 2026-12-06 production read-out:
//   1. A host that is not on the low-cap list never touches the store: no
//      database round trip, the dial is the one it always was.
//   2. A refused login on a queued host gives its slot back (as a refusal)
//      BEFORE it pauses, so it never sits on a slot through the back-off.
//   3. A failing store falls back to the old 5 s / 10 s back-off.
//   4. A mailbox that stays full fails without dialling.
// ---------------------------------------------------------------------------

import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import { ImapClient, ImapConnectionLimitError } from "./imap-client.ts";
import { FakeImapServer } from "./imap-fake-server.ts";
import { configureImapLeaseStore, type ImapLeaseStore, leaseClock } from "./imap-connection-lease.ts";
import { ImapCallTimings, imapTimingStore } from "./imap-timing.ts";

type ConnectOnce = (cfg: unknown, timing: unknown) => Promise<ImapClient>;

/** The pauses the connect loops take: queued 2 s / 4 s, unqueued 5 s / 10 s. */
const BACKOFF_PAUSES = new Set([2_000, 4_000, 5_000, 10_000]);

const YAHOO = { host: "imap.mail.yahoo.com", port: 993, email: "owner@example.com", password: "x" };
const MIGADU = { host: "imap.migadu.com", port: 993, email: "owner@example.com", password: "x" };

/** A store that records every call in order. */
function recordingStore(max = 3) {
  const events: string[] = [];
  const live = new Set<string>();
  let next = 0;
  let fail = false;
  const store: ImapLeaseStore = {
    acquire(_key, m) {
      if (fail) return Promise.reject(new Error("db down"));
      events.push("acquire");
      if (live.size >= Math.min(m, max)) return Promise.resolve(null);
      const id = `l${++next}`;
      live.add(id);
      return Promise.resolve(id);
    },
    release(id) {
      events.push("release");
      live.delete(id);
      return Promise.resolve();
    },
    refused(id) {
      events.push("refused");
      live.delete(id);
      return Promise.resolve();
    },
  };
  return { store, events, live, setFailing: (v: boolean) => (fail = v) };
}

/** Stub the one-attempt dial and record the pauses asked for (each shortened). */
async function withStub<T>(connectOnce: ConnectOnce, fn: (pauses: number[]) => Promise<T>): Promise<T> {
  const holder = ImapClient as unknown as { connectOnce: ConnectOnce };
  const realConnectOnce = holder.connectOnce;
  const realSetTimeout = globalThis.setTimeout;
  const pauses: number[] = [];
  holder.connectOnce = connectOnce;
  // deno-lint-ignore no-explicit-any
  (globalThis as any).setTimeout = (handler: () => void, ms?: number) => {
    // Only the connect back-off pauses; the RPC and read timeouts run as they are.
    const isPause = ms !== undefined && BACKOFF_PAUSES.has(ms);
    if (isPause) pauses.push(ms);
    return realSetTimeout(handler, isPause ? 5 : ms);
  };
  try {
    return await fn(pauses);
  } finally {
    holder.connectOnce = realConnectOnce;
    globalThis.setTimeout = realSetTimeout;
  }
}

function server(): FakeImapServer {
  return new FakeImapServer({ mailboxes: [{ name: "INBOX", messages: [] }] });
}

Deno.test("a host off the low-cap list never touches the store", async () => {
  const rec = recordingStore();
  configureImapLeaseStore(rec.store);
  try {
    await withStub(() => Promise.resolve(server().client()), async () => {
      const client = await ImapClient.connect(MIGADU);
      await client.logout();
    });
    assertEquals(rec.events, []);
  } finally {
    configureImapLeaseStore(null);
  }
});

Deno.test("a refused login gives its slot back before the pause, then queues again", async () => {
  const rec = recordingStore();
  configureImapLeaseStore(rec.store);
  const timings = new ImapCallTimings();
  let dials = 0;
  try {
    await withStub(
      () => {
        dials++;
        rec.events.push(`dial(live=${rec.live.size})`);
        return dials === 1
          ? Promise.reject(new ImapConnectionLimitError("IMAP connection refused at auth: [UNAVAILABLE]"))
          : Promise.resolve(server().client());
      },
      (pauses) =>
        imapTimingStore.run(timings, async () => {
          const client = await ImapClient.connect(YAHOO);
          // The refused slot was gone before the pause: one live lease, the new one.
          assertEquals(rec.live.size, 1);
          await client.logout();
          assertEquals(pauses, [2_000], "a short pause, not the old 5 s with the slot held");
        }),
    );
    assertEquals(rec.events, ["acquire", "dial(live=1)", "refused", "acquire", "dial(live=1)", "release"]);
    assertEquals(rec.live.size, 0, "nothing is left behind");
    const fields = timings.logFields();
    assert(fields !== null);
    assertEquals(fields.connect_attempts, 2);
    assertEquals(fields.imap_connects, 1);
  } finally {
    configureImapLeaseStore(null);
  }
});

Deno.test("three refusals end in a connection-limit error with every slot given back", async () => {
  const rec = recordingStore();
  configureImapLeaseStore(rec.store);
  try {
    await withStub(
      () => Promise.reject(new ImapConnectionLimitError("IMAP connection refused at auth")),
      () =>
        assertRejects(() => ImapClient.connect(YAHOO), ImapConnectionLimitError, "IMAP connection limit reached for"),
    );
    assertEquals(rec.events.filter((e) => e === "refused").length, 3);
    assertEquals(rec.live.size, 0);
  } finally {
    configureImapLeaseStore(null);
  }
});

Deno.test("an auth failure releases the slot (not a refusal) and is rethrown as it was", async () => {
  const rec = recordingStore();
  configureImapLeaseStore(rec.store);
  const failure = new Error("IMAP authentication failed: nope");
  let caught: unknown = null;
  try {
    await withStub(() => Promise.reject(failure), async () => {
      try {
        await ImapClient.connect(YAHOO);
      } catch (err) {
        caught = err;
      }
    });
    assert(caught === failure);
    assertEquals(rec.events, ["acquire", "release"]);
  } finally {
    configureImapLeaseStore(null);
  }
});

Deno.test("a failing store falls back to the old 5 s and 10 s back-off", async () => {
  const rec = recordingStore();
  rec.setFailing(true);
  configureImapLeaseStore(rec.store);
  try {
    await withStub(
      () => Promise.reject(new ImapConnectionLimitError("IMAP connection refused at greeting")),
      async (pauses) => {
        await assertRejects(() => ImapClient.connect(YAHOO), ImapConnectionLimitError);
        assertEquals(pauses, [5_000, 10_000]);
      },
    );
  } finally {
    configureImapLeaseStore(null);
  }
});

Deno.test("a mailbox that stays full fails without dialling, and the wait is on the log line", async () => {
  const rec = recordingStore(0); // every acquire is refused
  configureImapLeaseStore(rec.store);
  const saved = { ...leaseClock };
  let now = 0;
  leaseClock.now = () => now;
  leaseClock.sleep = (ms) => {
    now += ms;
    return Promise.resolve();
  };
  const timings = new ImapCallTimings();
  let dials = 0;
  try {
    await withStub(
      () => {
        dials++;
        return Promise.resolve(server().client());
      },
      () =>
        imapTimingStore.run(
          timings,
          () =>
            assertRejects(() => ImapClient.connect(YAHOO), ImapConnectionLimitError, "IMAP connection limit reached"),
        ),
    );
    assertEquals(dials, 0);
    const fields = timings.logFields();
    assert(fields !== null);
    assert(fields.lease_wait_ms > 15_000, `the wait is recorded (${fields.lease_wait_ms} ms)`);
  } finally {
    Object.assign(leaseClock, saved);
    configureImapLeaseStore(null);
  }
});

// -- wiring -------------------------------------------------------------------
// index.ts boots the server at import, so its wiring is pinned as text.

const INDEX = await Deno.readTextFile(new URL("./index.ts", import.meta.url));

Deno.test("index.ts supplies the optional exact host list at lease store startup", () => {
  assert(INDEX.includes('Deno.env.get("IMAP_QUEUED_HOSTS")'));
});

Deno.test("index.ts reports refusals through report_imap_connection_refused", () => {
  assert(INDEX.includes('supabase.rpc("report_imap_connection_refused"'));
});

Deno.test("an escaped connection-limit error is an isError tool result, not -32603", () => {
  const at = INDEX.indexOf('err.name === "ImapConnectionLimitError"');
  assert(at > 0, "the top-level catch checks for it");
  const branch = INDEX.slice(at, at + 900);
  assert(branch.includes("connectionLimitToolText()"));
  assert(branch.includes("isError: true"));
  assert(branch.includes('logErrorCode = "connection_limit"'));
});

// Amazon WorkMail, 2026-12-06: LOGIN accepted inside our cap, then the socket
// dropped on the SELECT that followed. Released as a normal close, the slot
// went straight to the next queued call, which met the same hang-up.
Deno.test("a server that hangs up mid-command hands the slot back as a refusal", async () => {
  const rec = recordingStore();
  configureImapLeaseStore(rec.store);
  // What WorkMail did: the SELECT reaches the server, which drops the socket
  // instead of answering it.
  const srv = new FakeImapServer({
    mailboxes: [{ name: "INBOX", messages: [] }],
    refuse: (command) => command.startsWith("SELECT") ? "" : null,
    onCommand: (command, s) => { if (command.startsWith("SELECT")) s.hangUp(); },
  });
  try {
    await withStub(() => Promise.resolve(srv.client()), async () => {
      const client = await ImapClient.connect(YAHOO);
      await assertRejects(() => client.selectMailbox("INBOX"), Error, "closed before tagged response");
      await client.logout().catch(() => {});
    });
    assertEquals(rec.events, ["acquire", "refused"]);
    assertEquals(rec.live.size, 0, "nothing is left behind");
  } finally {
    configureImapLeaseStore(null);
  }
});

Deno.test("a normal logout still releases the slot, not a refusal", async () => {
  const rec = recordingStore();
  configureImapLeaseStore(rec.store);
  try {
    await withStub(() => Promise.resolve(server().client()), async () => {
      const client = await ImapClient.connect(YAHOO);
      await client.selectMailbox("INBOX");
      await client.logout();
    });
    assertEquals(rec.events, ["acquire", "release"]);
  } finally {
    configureImapLeaseStore(null);
  }
});

Deno.test("Exmail and configured bursts admit three dials and queue the rest until logout", async () => {
  for (const [host, size] of [["imap.exmail.qq.com", 27], ["mail.example.net", 7]] as const) {
    const rec = recordingStore(Infinity); // Let the caller supply the cap.
    configureImapLeaseStore(rec.store, "mail.example.net");
    const saved = { ...leaseClock };
    const waiting = Promise.withResolvers<void>();
    leaseClock.sleep = () => {
      waiting.resolve();
      return new Promise((resolve) => setTimeout(resolve, 1));
    };
    let peak = 0;
    try {
      await withStub(() => {
        peak = Math.max(peak, rec.live.size);
        return Promise.resolve(server().client());
      }, async () => {
        await Promise.all(Array.from({ length: size }, async () => {
          const client = await ImapClient.connect({ ...YAHOO, host });
          await waiting.promise;
          await client.logout();
        }));
      });
      assertEquals(peak, 3);
      assertEquals(rec.events.filter((e) => e === "release").length, size);
      assertEquals(rec.live.size, 0);
    } finally {
      Object.assign(leaseClock, saved);
      configureImapLeaseStore(null);
    }
  }
});

Deno.test("Yahoo helper makes one immediate lease attempt, leaving a slot for ordinary calls", async () => {
  for (const concurrency of [1, 3, 5, 10]) {
    const rec = recordingStore();
    configureImapLeaseStore(rec.store);
    try {
      await withStub(() => Promise.resolve(server().client()), async (pauses) => {
        const main = await ImapClient.connect({ ...YAHOO, allowSearchPeer: true });
        assert(main.openSearchPeer);
        const signal = new AbortController().signal;
        const peers = await Promise.all(Array.from({ length: concurrency }, () => main.openSearchPeer!(signal)));
        assertEquals(peers.filter(Boolean).length, 1);
        assertEquals(rec.live.size, 2);
        const ordinary = await ImapClient.connect(YAHOO);
        assertEquals(rec.live.size, 3);
        assertEquals(rec.events.filter(e => e === "acquire").length, concurrency + 2);
        assertEquals(pauses, []);
        for (const connection of [ordinary, ...peers, main]) connection?.destroy();
        assertEquals(rec.live.size, 0);
      });
    } finally {
      configureImapLeaseStore(null);
    }
  }
});

Deno.test("Yahoo helper never dials unleased or retries a refused login", async () => {
  const rec = recordingStore();
  configureImapLeaseStore(rec.store);
  let attempts = 0;
  try {
    await withStub(async () => {
      if (++attempts > 1) throw new ImapConnectionLimitError("busy");
      return server().client();
    }, async (pauses) => {
      const main = await ImapClient.connect({ ...YAHOO, allowSearchPeer: true });
      assert(main.openSearchPeer);
      const control = new AbortController();
      rec.setFailing(true);
      assertEquals(await main.openSearchPeer(control.signal), null);
      assertEquals(attempts, 1);
      rec.setFailing(false);
      assertEquals(await main.openSearchPeer(control.signal), null);
      assertEquals(attempts, 2);
      assertEquals(rec.live.size, 1);
      assertEquals(rec.events.at(-1), "refused");
      assertEquals(pauses, []);
      control.abort();
      assertEquals(await main.openSearchPeer(control.signal), null);
      assertEquals(attempts, 2);
      main.destroy();
      assertEquals(rec.live.size, 0);
    });
  } finally {
    configureImapLeaseStore(null);
  }
});
