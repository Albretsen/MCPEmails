import {
  FakeImapServer,
  fakeMessageWithAttachment,
  fakeTextMessage,
} from "./imap-fake-server.ts";
import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import {
  directEnterpriseSearch,
  enterprisePage,
  recoverEmptySearch,
} from "./netease-search.ts";

const host = "imap.qiye.163.com";
function fixture(n = 1) {
  const searches: string[] = [];
  const pages: number[] = [];
  const bodies: number[] = [];
  const client = {
    uidSearch(criteria: string) {
      searches.push(criteria);
      return Promise.resolve(Array.from({ length: n }, (_, i) => i + 1));
    },
    fetchHeaderFields(ids: number[]) {
      pages.push(ids.length);
      return Promise.resolve(ids.map((uid) => ({
        uid,
        flags: [],
        internalDate: null,
        sizeBytes: 900,
        headers:
          "From: Sales <sales@example.org>\r\nTo: Dev <dev@example.org>\r\nCc: A <a@example.org>\r\nSubject: " +
          (uid === 1 ? "=?UTF-8?Q?R=C3=A9sum=C3=A9?=" : "Other") + "\r\n",
      })));
    },
    fetchMessageRaw(uid: number) {
      bodies.push(uid);
      return Promise.resolve({
        flags: [],
        raw: "Content-Type: text/plain\r\n\r\n" + "x".repeat(500) +
          " hidden phrase",
      });
    },
  };
  return { client, searches, pages, bodies };
}

Deno.test("NetEase keeps date and flag constraints, matches all decoded fields across pages", async () => {
  const f = fixture(105);
  const r = await recoverEmptySearch(f.client, host, {
    from: "SALES@",
    to: "dev@",
    cc: "a@",
    subject: "résumé",
    unread: true,
    flagged: true,
    since: "2026-01-02",
    before: "2026-01-03",
  }, Infinity);
  assertEquals(f.searches, [
    "UNSEEN FLAGGED SINCE 2-Jan-2026 BEFORE 3-Jan-2026",
  ]);
  assertEquals(f.pages, [100, 5]);
  assertEquals(r?.matches, [1]);
  assertEquals(r?.partial, false);
  assertEquals(f.bodies, []);
});
Deno.test("NetEase checks body beyond preview after header filtering and discloses limits", async () => {
  const f = fixture(22);
  const r = await recoverEmptySearch(f.client, host, {
    subject: "résumé",
    body: "HIDDEN phrase",
  }, Infinity);
  assertEquals(r?.matches, [1]);
  assertEquals(f.bodies, [1]);
  const limited = await recoverEmptySearch(
    f.client,
    host,
    { text: "missing" },
    Infinity,
  );
  assertEquals(limited?.partial, true);
  assertEquals(f.bodies.length, 21);
  assertEquals(
    (await recoverEmptySearch(
      fixture(501).client,
      host,
      { to: "missing" },
      Infinity,
    ))?.partial,
    true,
  );
});
Deno.test("Personal 163 mail recovers empty structured searches", async () => {
  const f = fixture(2);
  const result = await recoverEmptySearch(f.client, "IMAP.163.COM", {
    from: "sales@example.org",
    subject: "résumé",
    body: "hidden phrase",
  }, Infinity);
  assertEquals(result?.matches, [1]);
  assertEquals(f.bodies, [1]);
  assertEquals(f.searches, ["ALL"]);
});

Deno.test("No recovery for raw, other hosts, date-only queries or callers without a read deadline", async () => {
  const f = fixture();
  for (
    const [h, q, d] of [
      [host, { raw: "ALL", from: "a" }, Infinity],
      ["imap.163.com", { raw: "ALL", from: "a" }, Infinity],
      ["imap.163.com", { from: "a" }, undefined],
      ["imap.163.com", { unread: true }, Infinity],
      ["imap.126.com", { from: "a" }, Infinity],
      ["other.imap.163.com", { from: "a" }, Infinity],
      ["imap.163.com.example.org", { from: "a" }, Infinity],
      ["other." + host, { from: "a" }, Infinity],
      [host, { since: "2026-01-01" }, Infinity],
      [host, { from: "a" }, undefined],
    ] as const
  ) {
    assertEquals(await recoverEmptySearch(f.client, h, q, d), null);
  }
  assertEquals(f.searches, []);
});

Deno.test("body phrase spanning whitespace or present only in HTML alternative", async () => {
  for (
    const raw of [
      "Content-Type: text/plain\r\n\r\nright\r\n  label",
      'Content-Type: multipart/alternative; boundary="b"\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nshort version\r\n--b\r\nContent-Type: text/html\r\n\r\n<p>right&nbsp;<b>label</b></p>\r\n--b--\r\n',
    ]
  ) {
    const { client } = fixture();
    client.fetchMessageRaw = () => Promise.resolve({ raw, flags: [] });
    assertEquals(
      (await recoverEmptySearch(
        client,
        host,
        { body: "right label" },
        Infinity,
      ))?.matches,
      [1],
    );
  }
});

Deno.test("Enterprise scan resumes beyond 4000 even after an empty page, scoped to selected Sent year or INBOX", async () => {
  for (const folder of ["INBOX", "Sent"]) {
    const query = folder === "INBOX"
      ? { from: "sender1@example.com" }
      : { subject: "67890", since: "2022-01-01", before: "2023-01-01" };
    const messages = Array.from(
      { length: 4003 },
      (_, i) =>
        fakeTextMessage(i + 1, {
          subject: i === 0 || i === 4002 ? "ref 67890" : "other",
          date: i === 4002
            ? "01 Jan 2023 10:00:00 +0000"
            : "02 Feb 2022 10:00:00 +0000",
        }),
    );
    const server = new FakeImapServer({
      mailboxes: [{ name: folder, messages }],
    });
    const client = server.client();
    await client.selectMailbox(folder);
    assertEquals(directEnterpriseSearch(host, query, Infinity), true);
    const scan = (offset: number) =>
      recoverEmptySearch(
        client,
        host,
        query,
        Infinity,
        enterprisePage(client, offset, 20, () => client.destroy()),
      );
    const first = await scan(0);
    assertEquals(first?.next, 4000);
    assertEquals(first?.summaries, []);
    const last = await scan(first!.next!);
    assertEquals(last?.summaries.map((m) => m.uid), [1]);
    assertEquals(last?.next, null);
    assertEquals(last?.partial, false);
    assertEquals(
      server.commands.filter((c) => c.startsWith("UID SEARCH")),
      Array(2).fill(
        folder === "INBOX"
          ? "UID SEARCH ALL"
          : "UID SEARCH SINCE 1-Jan-2022 BEFORE 1-Jan-2023",
      ),
    );
    client.destroy();
  }
});

Deno.test("large multipart body is searchable without downloading attachment", async () => {
  const message = fakeMessageWithAttachment(1, { content: "x".repeat(550000) });
  const server = new FakeImapServer({
    mailboxes: [{ name: "INBOX", messages: [message] }],
  });
  const client = server.client();
  await client.selectMailbox("INBOX");
  const result = await recoverEmptySearch(client, host, {
    body: "attached file",
  }, Infinity);
  assertEquals(result?.matches, [1]);
  assertEquals(
    server.commands.some((c) => c.includes("BODY.PEEK[1.MIME] BODY.PEEK[1]")),
    true,
  );
  assertEquals(
    server.commands.some((c) =>
      c.includes("BODY.PEEK[]") || c.includes("BODY.PEEK[2")
    ),
    false,
  );
  client.destroy();
});

Deno.test("enterprise direct scan never replaces native bulk, raw, personal or date-only searches", () => {
  assertEquals(directEnterpriseSearch(host, { from: "a" }), false);
  assertEquals(
    directEnterpriseSearch(host, { from: "a", raw: "ALL" }, Infinity),
    false,
  );
  assertEquals(
    directEnterpriseSearch("imap.163.com", { from: "a" }, Infinity),
    false,
  );
  assertEquals(
    directEnterpriseSearch(host, { since: "2022-01-01" }, Infinity),
    false,
  );
});

Deno.test("body continuation finds a match past the 20-body cap", async () => {
  const f = fixture(21);
  f.client.fetchMessageRaw = (uid) =>
    Promise.resolve({
      flags: [],
      raw: "Content-Type: text/plain\r\n\r\n" +
        (uid === 1 ? "find me" : "other"),
    });
  const scan = (offset: number) =>
    recoverEmptySearch(f.client, host, { body: "find me" }, Infinity, {
      offset,
      limit: 20,
      envelopes: async () => [],
      summaries: async () => [],
      abort: () => {},
    });
  assertEquals((await scan(0))?.next, 20);
  assertEquals((await scan(20))?.matches, [1]);
});

Deno.test("a stalled second batch closes the socket and resumes at the last completed batch", async () => {
  const f = fixture(207);
  let aborted = false;
  const server = new FakeImapServer({
    mailboxes: [{
      name: "INBOX",
      messages: Array.from({ length: 207 }, (_, i) => fakeTextMessage(i + 1)),
    }],
  });
  const client = server.client();
  await client.selectMailbox("INBOX");
  const page = enterprisePage(client, 0, 20, () => {
    aborted = true;
    client.destroy();
  });
  const envelopes = page.envelopes;
  let calls = 0;
  page.envelopes = (uids) => {
    if (calls++) throw new Error("IMAP read timeout");
    return envelopes(uids);
  };
  const result = await recoverEmptySearch(
    f.client,
    host,
    { subject: "Message 207" },
    performance.now() + 30000,
    page,
  );
  assertEquals(aborted, true);
  assertEquals(result?.partial, true);
  assertEquals(result?.next, 100);
  assertEquals(result?.summaries.map((m) => m.uid), [207]);
});

Deno.test("NetEase rule finds a dated sender without keyword search or preview FETCH", async () => {
  const server = new FakeImapServer({
    mailboxes: [{
      name: "INBOX",
      messages: [1, 2, 3].map((uid) =>
        fakeTextMessage(uid, { date: "15 Dec 2026 10:00:00 +0000" })
      ),
    }],
  });
  const client = server.client();
  try {
    await client.selectMailbox("INBOX");
    const scan = (from: string, limit: number) =>
      recoverEmptySearch(
        client,
        host,
        { from, since: "2026-12-15", before: "2026-12-16" },
        Infinity,
        enterprisePage(client, 0, limit, () => client.destroy(), "rule"),
      );
    assertEquals((await scan("sender1@example.com", 10))?.matches, [1]);
    assertEquals((await scan("example.com", 1))?.matches, [3]);
    assertEquals(
      server.commands.filter((c) => c.startsWith("UID SEARCH")),
      Array(2).fill(
        "UID SEARCH SINCE 15-Dec-2026 BEFORE 16-Dec-2026",
      ),
    );
    assertEquals(
      server.commands.some((c) => c.includes("BODYSTRUCTURE")),
      false,
    );
  } finally {
    client.destroy();
  }
});

Deno.test("NetEase rules reject skipped candidates and incomplete body searches", async () => {
  const { client } = fixture(21);
  const page = {
    mode: "rule" as const,
    offset: 0,
    limit: 10,
    abort() {},
    envelopes: async () => [],
    summaries: async () => [],
  };
  await assertRejects(
    () => recoverEmptySearch(client, host, { from: "sales" }, Infinity, page),
    Error,
    "search_timeout",
  );
  await assertRejects(
    () => recoverEmptySearch(client, host, { body: "missing" }, Infinity, page),
    Error,
    "search_timeout",
  );
});

Deno.test("Enterprise rule and preview reach sparse sender matches in nine envelope requests", async () => {
  const server = new FakeImapServer({
    mailboxes: [{
      name: "INBOX",
      messages: Array.from({ length: 3563 }, (_, i) => fakeTextMessage(i + 1)),
    }],
  });
  const client = server.client();
  try {
    await client.selectMailbox("INBOX");
    for (const mode of ["preview", "rule"] as const) {
      const start = server.commands.length;
      const result = await recoverEmptySearch(
        client,
        host,
        { from: "sender1@example.com" },
        Infinity,
        enterprisePage(client, 0, 25, () => client.destroy(), mode),
      );
      assertEquals(result?.matches, [1]);
      assertEquals(result?.partial, false);
      assertEquals(result?.previewNote, undefined);
      assertEquals(
        server.commands.slice(start).filter((c) => c.startsWith("UID FETCH"))
          .length,
        9,
      );
    }
  } finally {
    client.destroy();
  }
});

Deno.test("Enterprise preview discloses timeouts even with no matches, rules refuse partial scans", async () => {
  const { client } = fixture(401);
  for (const mode of ["preview", "rule"] as const) {
    let aborted = false;
    const scan = () =>
      recoverEmptySearch(
        client,
        host,
        { from: "sender@example.org" },
        performance.now() + 30000,
        {
          mode,
          offset: 0,
          limit: 25,
          abort() {
            aborted = true;
          },
          envelopes: async () => {
            throw new Error("IMAP read timeout");
          },
          summaries: async () => [],
        },
      );
    if (mode === "rule") await assertRejects(scan, Error, "search_timeout");
    else {
      const result = await scan();
      assertEquals(result?.matches, []);
      assertEquals(result?.previewNote?.includes("Checked 0 of 401"), true);
      assertEquals(result?.note.includes("next_offset"), false);
    }
    assertEquals(aborted, true);
  }
});
