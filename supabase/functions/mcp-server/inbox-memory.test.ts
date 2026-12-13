import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { memoryParams, unpackMemory } from "./inbox-memory.ts";

Deno.test("review windows start at the last completed boundary or 24h before the initial start", async () => {
  const started_at = "2026-03-29T08:00:00.000Z";
  const state = { started_at, shortcuts: [] };
  assertEquals(
    (await unpackMemory(state, atob)).since,
    "2026-03-28T08:00:00.000Z",
  );
  const reviewed_through = "2026-03-25T10:00:00.000Z";
  assertEquals(
    (await unpackMemory({ ...state, reviewed_through }, atob)).since,
    reviewed_through,
  );
  assertEquals(
    (await unpackMemory({ ...state, started_at: null }, atob)).since,
    null,
  );
});

Deno.test("only explicit, bounded shortcuts are persisted and storage metadata stays private", async () => {
  const item = { kind: "document", query: "estimate", name: "Quotes", days: 7 };
  for (
    const input of [
      { action: "finish" },
      { action: "remove", id: "bad" },
      { action: "save", ...item, days: 0 },
      { action: "save", ...item, days: 366 },
      { action: "save", ...item, query: " " },
    ]
  ) assertEquals(await memoryParams(input, btoa), null);
  const params = await memoryParams({
    action: "save",
    ...item,
    email_body: "never",
  }, btoa);
  assert(params?.p_payload);
  assertEquals(JSON.parse(atob(params.p_payload)), item);
  const result = await unpackMemory({
    shortcuts: [{
      id: "test",
      payload: params.p_payload,
      last_used_at: "2026-03-29T09:00:00Z",
    }],
  }, atob);
  assertEquals(result.shortcuts[0].query, item.query);
  assertEquals(result.shortcuts[0].last_used_at, "2026-03-29T09:00:00Z");
  assert(!("payload" in result.shortcuts[0]));
});
