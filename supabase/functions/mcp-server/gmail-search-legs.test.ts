import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { collectGmailSearchRefs } from "./gmail-search-legs.ts";

/** A fake Gmail: message id → date, and the ids each label (or "" for none) lists. */
function fakeGmail(
  dates: Record<string, number>,
  lists: Record<string, string[]>,
  pageSize = 500,
) {
  const calls: URL[] = [];
  const fetchImpl = (raw: string) => {
    const url = new URL(raw);
    calls.push(url);
    const id = url.pathname.split("/messages/")[1];
    if (id) {
      return Promise.resolve(
        id in dates
          ? Response.json({ internalDate: String(dates[id]) })
          : Response.json({ error: { message: "backend" } }, { status: 500 }),
      );
    }
    const ids = lists[url.searchParams.getAll("labelIds").join("+")] ?? [];
    const start = Number(url.searchParams.get("pageToken") ?? 0);
    const end = start + Math.min(pageSize, Number(url.searchParams.get("maxResults")));
    return Promise.resolve(Response.json({
      messages: ids.slice(start, end).map((m) => ({ id: m, threadId: m })),
      resultSizeEstimate: 999,
      ...(end < ids.length ? { nextPageToken: String(end) } : {}),
    }));
  };
  return { calls, fetchImpl };
}

const ids = (r: { refs: { id: string }[] }) => r.refs.map((x) => x.id);

Deno.test("one leg is a plain cursor walk with no date lookups", async () => {
  const gmail = fakeGmail({}, { "": ["a", "b", "c"] }, 2);
  const got = await collectGmailSearchRefs("t", [{ q: "invoice" }], 10, gmail.fetchImpl);
  assertEquals(ids(got), ["a", "b", "c"]);
  assertEquals([got.total, got.totalIsEstimate, got.hasMore], [3, false, false]);
  assertEquals(gmail.calls.length, 2);
  assertEquals(gmail.calls[0].searchParams.has("labelIds"), false);
});

Deno.test("legs merge newest first, count a shared message once and never combine labelIds", async () => {
  const gmail = fakeGmail(
    { a: 50, b: 10, c: 40, d: 30 },
    { "": ["a", "b"], Label_1: ["c", "b"], Label_2: ["d"] },
  );
  const got = await collectGmailSearchRefs(
    "t",
    [{ q: "(x) in:inbox" }, { q: "x", labelId: "Label_1" }, { q: "x", labelId: "Label_2" }],
    10,
    gmail.fetchImpl,
  );
  assertEquals(ids(got), ["a", "c", "d", "b"]);
  assertEquals([got.total, got.totalIsEstimate, got.hasMore], [4, false, false]);
  for (const call of gmail.calls) {
    assertEquals(call.searchParams.getAll("labelIds").length <= 1, true);
  }
});

Deno.test("a leg with mail left over makes the total an estimate and says there is more", async () => {
  const gmail = fakeGmail({ a: 3, b: 2, c: 1 }, { Label_1: ["a", "b", "c"], Label_2: [] });
  const got = await collectGmailSearchRefs(
    "t",
    [{ q: "", labelId: "Label_1" }, { q: "", labelId: "Label_2" }],
    2,
    gmail.fetchImpl,
  );
  assertEquals(ids(got), ["a", "b"]);
  assertEquals([got.totalIsEstimate, got.hasMore], [true, true]);
});

Deno.test("a failed date lookup fails the search instead of misplacing the message", async () => {
  const gmail = fakeGmail({ a: 1 }, { Label_1: ["a"], Label_2: ["lost"] });
  await assertRejects(
    () =>
      collectGmailSearchRefs(
        "t",
        [{ q: "", labelId: "Label_1" }, { q: "", labelId: "Label_2" }],
        5,
        gmail.fetchImpl,
      ),
    Error,
    "backend",
  );
});
