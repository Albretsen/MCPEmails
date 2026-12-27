import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  acquireImapLease,
  configureImapLeaseStore,
  connectionCapFor,
  connectionLimitToolText,
  type ImapLease,
  type ImapLeaseStore,
  ImapMailboxBusyError,
  LEASE_WAIT_MS,
  leaseClock,
  mailboxKey,
  MAX_CONNECTIONS_PER_MAILBOX,
} from "./imap-connection-lease.ts";

/** An in-memory stand-in for acquire/release_imap_connection_lease. */
function memoryStore() {
  const live = new Map<string, string>(); // lease id -> key
  let next = 0;
  const calls = { acquire: 0, release: 0, refused: 0 };
  const store: ImapLeaseStore = {
    acquire(key, max) {
      calls.acquire += 1;
      const count = [...live.values()].filter((k) => k === key).length;
      if (count >= max) return Promise.resolve(null);
      const id = `lease-${++next}`;
      live.set(id, key);
      return Promise.resolve(id);
    },
    release(id) {
      calls.release += 1;
      live.delete(id);
      return Promise.resolve();
    },
    refused(id) {
      calls.refused += 1;
      live.delete(id);
      return Promise.resolve();
    },
  };
  return { store, live, calls };
}

/** Fake time: sleeping advances the clock instead of waiting. */
function fakeClock() {
  const saved = { ...leaseClock };
  let now = 0;
  leaseClock.now = () => now;
  leaseClock.sleep = (ms) => {
    now += ms;
    return Promise.resolve();
  };
  leaseClock.random = () => 0.5;
  return {
    advance: (ms: number) => (now += ms),
    restore: () => Object.assign(leaseClock, saved),
  };
}

Deno.test("no store configured: a no-op lease, nothing to wait for", async () => {
  configureImapLeaseStore(null);
  const lease = await acquireImapLease("imap.example.com", "a@example.com");
  assertEquals(lease.held, false);
  lease.release();
});

Deno.test("admits up to the limit per mailbox, and other mailboxes are independent", async () => {
  const { store, live } = memoryStore();
  configureImapLeaseStore(store);
  // A pinned clock: on a slow runner the key hash alone can take a millisecond.
  const clock = fakeClock();
  try {
    const held: ImapLease[] = [];
    for (let i = 0; i < MAX_CONNECTIONS_PER_MAILBOX; i++) {
      held.push(await acquireImapLease("imap.example.com", "a@example.com"));
    }
    assert(held.every((l) => l.held && l.waitedMs === 0));
    const other = await acquireImapLease("imap.example.com", "b@example.com");
    assert(other.held, "a different mailbox is not affected");
    assertEquals(live.size, MAX_CONNECTIONS_PER_MAILBOX + 1);
    for (const l of [...held, other]) l.release();
    await Promise.resolve();
    assertEquals(live.size, 0);
  } finally {
    clock.restore();
    configureImapLeaseStore(null);
  }
});

Deno.test("a call past the limit queues and gets the slot once one is released", async () => {
  const { store } = memoryStore();
  configureImapLeaseStore(store);
  const clock = fakeClock();
  try {
    const held: ImapLease[] = [];
    for (let i = 0; i < MAX_CONNECTIONS_PER_MAILBOX; i++) {
      held.push(await acquireImapLease("imap.example.com", "a@example.com"));
    }
    // Free a slot after the waiter's second poll.
    let polls = 0;
    const original = store.acquire;
    store.acquire = (key, max, ttl) => {
      polls += 1;
      if (polls === 2) held[0].release();
      return original(key, max, ttl);
    };
    const waiter = await acquireImapLease("imap.example.com", "a@example.com");
    assert(waiter.held);
    assert(waiter.waitedMs > 0, "the wait is reported");
    assert(waiter.waitedMs < LEASE_WAIT_MS);
  } finally {
    clock.restore();
    configureImapLeaseStore(null);
  }
});

Deno.test("a mailbox that stays full for the whole wait is refused, without dialling", async () => {
  const { store } = memoryStore();
  configureImapLeaseStore(store);
  const clock = fakeClock();
  try {
    for (let i = 0; i < MAX_CONNECTIONS_PER_MAILBOX; i++) {
      await acquireImapLease("imap.example.com", "a@example.com");
    }
    await assertRejects(
      () => acquireImapLease("imap.example.com", "a@example.com"),
      ImapMailboxBusyError,
      "IMAP connection limit reached",
    );
  } finally {
    clock.restore();
    configureImapLeaseStore(null);
  }
});

Deno.test("a failing store fails open: dial without a lease", async () => {
  configureImapLeaseStore({
    acquire: () => Promise.reject(new Error("db down")),
    release: () => Promise.resolve(),
    refused: () => Promise.resolve(),
  });
  try {
    const lease = await acquireImapLease("imap.example.com", "a@example.com");
    assertEquals(lease.held, false);
  } finally {
    configureImapLeaseStore(null);
  }
});

Deno.test("release is idempotent and a failing release does not throw", async () => {
  let releases = 0;
  configureImapLeaseStore({
    acquire: () => Promise.resolve("x"),
    release: () => {
      releases += 1;
      return Promise.reject(new Error("db down"));
    },
    refused: () => Promise.reject(new Error("unused")),
  });
  try {
    const lease = await acquireImapLease("imap.example.com", "a@example.com");
    lease.release();
    lease.release();
    await new Promise((r) => setTimeout(r, 0));
    assertEquals(releases, 1);
  } finally {
    configureImapLeaseStore(null);
  }
});

Deno.test("the mailbox key is a case-insensitive hash that holds no address", async () => {
  const a = await mailboxKey("IMAP.Example.com", "A@Example.com");
  const b = await mailboxKey("imap.example.com", "a@example.com");
  assertEquals(a, b);
  assertEquals(a, await mailboxKey("imap.example.com.", "a@example.com"));
  assertEquals(a.length, 64);
  assert(!a.includes("example"));
  assert(a !== await mailboxKey("imap.example.com", "b@example.com"));
});

Deno.test("built-in queues match provider suffixes and the exact Exmail endpoint", () => {
  assertEquals(connectionCapFor("IMAP.EXMAIL.QQ.COM."), MAX_CONNECTIONS_PER_MAILBOX);
  assertEquals(connectionCapFor("IMAPHZ.qiye.163.com."), MAX_CONNECTIONS_PER_MAILBOX);
  for (const host of ["imap.mail.yahoo.com", "IMAP.AOL.COM", "imap.mail.att.net.", "imap.mail.us-east-1.awsapps.com"]) {
    assertEquals(connectionCapFor(host), MAX_CONNECTIONS_PER_MAILBOX, host);
  }
  for (
    const host of [
      "imap.qq.com",
      "other.imap.exmail.qq.com",
      "imap.exmail.qq.com.example.org",
      "imaphz.qiye.163.com.example.org",
      "imap.163.com",
      "imap.gmail.com",
      "imap.migadu.com",
      "outlook.office365.com",
      "imap.mail.yahoo.co.jp",
      "notyahoo.com.example.org",
      "evilaol.com",
    ]
  ) {
    assertEquals(connectionCapFor(host), null, host);
  }
});

Deno.test("refused() gives the slot back through the store once, and release() after it is a no-op", async () => {
  const { store, live, calls } = memoryStore();
  configureImapLeaseStore(store);
  try {
    const lease = await acquireImapLease("imap.mail.yahoo.com", "a@example.com");
    lease.refused();
    lease.refused();
    lease.release();
    await Promise.resolve();
    assertEquals(calls.refused, 1);
    assertEquals(calls.release, 0);
    assertEquals(live.size, 0);
  } finally {
    configureImapLeaseStore(null);
  }
});

Deno.test("max and deadline options are honoured", async () => {
  const { store } = memoryStore();
  configureImapLeaseStore(store);
  const clock = fakeClock();
  try {
    const first = await acquireImapLease("imap.mail.yahoo.com", "a@example.com", { max: 1 });
    assert(first.held);
    // A deadline 500 ms away: refused well before the default wait.
    await assertRejects(
      () => acquireImapLease("imap.mail.yahoo.com", "a@example.com", { max: 1, deadlineMs: leaseClock.now() + 500 }),
      ImapMailboxBusyError,
    );
  } finally {
    clock.restore();
    configureImapLeaseStore(null);
  }
});

Deno.test("the connection-limit tool text names the cause and the remedy, and claims nothing about earlier steps", () => {
  const text = connectionLimitToolText();
  assert(text.includes("connection slot"));
  assert(text.includes("may have refused the connection"));
  assert(text.includes("try again"));
  assert(!/nothing was (read|changed|sent)/i.test(text));
});

Deno.test("busy local IMAP callers poll in order without blocking a different mailbox", async () => {
  const {store,calls}=memoryStore();
  const clock=fakeClock();
  const slept=Promise.withResolvers<void>();
  const resume=Promise.withResolvers<void>();
  leaseClock.sleep=()=>{slept.resolve();return resume.promise};
  configureImapLeaseStore(store);
  try{
    const get=(name="a")=>acquireImapLease("test",name,{max:1});
    const held=await get();
    const first=get();
    await slept.promise;
    const second=get();
    const other=await get("b");
    other.release();
    assertEquals(calls.acquire,3);
    held.release();
    resume.resolve();
    (await first).release();
    (await second).release();
  } finally {
    clock.restore();
    configureImapLeaseStore(null);
  }
});

Deno.test("additional queues match exact hostnames and disappear on reconfiguration", () => {
  const { store } = memoryStore();
  configureImapLeaseStore(store, " IMAP.EXAMPLE.NET., ,mail.example.org,*.example.com ");
  try {
    assertEquals(connectionCapFor("imap.example.net"), MAX_CONNECTIONS_PER_MAILBOX);
    assertEquals(connectionCapFor("MAIL.EXAMPLE.ORG."), MAX_CONNECTIONS_PER_MAILBOX);
    assertEquals(connectionCapFor("imap.mail.example.org"), null);
    assertEquals(connectionCapFor("mail.example.com"), null);
    assertEquals(connectionCapFor("imap.exmail.qq.com"), MAX_CONNECTIONS_PER_MAILBOX);
    configureImapLeaseStore(store);
    assertEquals(connectionCapFor("mail.example.org"), null);
  } finally {
    configureImapLeaseStore(null);
  }
});
