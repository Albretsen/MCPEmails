import { assertEquals } from "jsr:@std/assert@1";
import { recoverEmptySearch } from "./netease-search.ts";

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
