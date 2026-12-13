import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { dashboardKey, INBOX, rpc, run, world } from "./http-harness-fake.ts";
import { contextSelector, rosterContext } from "./agent-context.ts";

const row = {
  inbox_id: INBOX,
  reviewed_through: "2026-11-01T10:00:00Z",
  finished_at: "2026-11-01T11:00:00Z",
  started_at: null,
  due: 2,
  waiting: 1,
  shortcuts: [],
  shortcut_count: 0,
};

Deno.test("inbox_list attaches only matching personal records and skips ownerless keys", async () => {
  const call = () => rpc("tools/call", { name: "inbox_list", arguments: {} });
  const result = await run(world({ agentContext: [row] }), call());
  assertEquals(
    result.body.result.structuredContent.inboxes[0].personal_context
      .reviewed_through,
    row.reviewed_through,
  );
  const other = await run(
    world({ agentContext: [{ ...row, inbox_id: "other" }] }),
    call(),
  );
  assert(!other.text.includes("personal_context"));
  const legacy = await run(
    world({ key: dashboardKey({ created_by: null }), agentContext: [row] }),
    call(),
  );
  assert(!legacy.calls.some((c) => c.target === "rpc/agent_inbox_context"));
});

Deno.test("saved text requires explicit selection, stays untrusted, and decryption errors are isolated", async () => {
  const value = {
    name: "Monday",
    kind: "workflow",
    query: "Count unread messages",
  };
  const record = {
    ...row,
    shortcut_count: 1,
    shortcuts: [{ payload: btoa(JSON.stringify(value)) }],
  };
  const decode = async (s: string) => atob(s);
  const list = JSON.stringify(await rosterContext(record, false, decode));
  assert(list.includes(value.name) && !list.includes(value.query));
  const selected = await rosterContext(record, true, decode);
  assertEquals(selected.personal_context?.untrusted_content, true);
  assert(JSON.stringify(selected).includes(value.query));
  const broken = await rosterContext(record, true, async () => "invalid");
  assertEquals(broken.personal_context?.shortcuts_unavailable, true);
  assertEquals(broken.personal_context?.reviewed_through, row.reviewed_through);
});

Deno.test("context lookup includes filtered searches but excludes paging and fanout", () => {
  assertEquals(contextSelector("email_list", { offset: 10 }), undefined);
  assertEquals(contextSelector("email_search", { inbox_id: "all" }), undefined);
  assertEquals(
    contextSelector("email_search", {
      subject: "Monday review",
      since: "2026-01-01",
    }),
    null,
  );
  assertEquals(
    contextSelector("email_search", { has_attachment: true, inbox_id: INBOX }),
    INBOX,
  );
});

Deno.test("the saved routine pointer is discoverable in both structured and serialized mail results", async () => {
  const { attachResultNote } = await import("./result-notes.ts");
  const payload: Record<string, unknown> = { messages: [] };
  const result = {
    structuredContent: payload,
    content: [{ type: "text", text: JSON.stringify(payload) }],
  };
  const pointer = { count: 1, lookup: "inbox_list" };
  attachResultNote({ result }, "Saved items", pointer);
  assertEquals(payload.saved_workflows_and_searches, pointer);
  assertEquals(JSON.parse(result.content[0].text), payload);
});
