import { assert, assertEquals } from "jsr:@std/assert@1";
import { dashboardKey, INBOX, rpc, run, world } from "./http-harness-fake.ts";

const id = "22222222-2222-4222-8222-222222222222";
const update = "inbox_memory_update";
const target = "rpc/personal_inbox_memory";

Deno.test("memory actions and cached tool names reach the same RPC and keep operation-level logs", async () => {
  const cases = {
    review_start: {},
    review_finish: { id },
    review_discard: { id },
    shortcut_save: { kind: "document", name: "Receipts", query: "receipt", days: 14 },
    shortcut_remove: { id },
    shortcut_use: { id },
  };
  for (const [action, fields] of Object.entries(cases)) {
    const legacy = "inbox_" + action;
    for (const name of [update, legacy]) {
      const args = { inbox_id: INBOX, ...fields, ...(name === update ? { action } : {}) };
      const { body, calls } = await run(world(), rpc("tools/call", { name, arguments: args }), {
        ENCRYPTION_KEY: "11".repeat(32),
      });
      assert(body.result && !body.result.isError, JSON.stringify(body));
      const writes = calls.filter((call) => call.target === target);
      assertEquals(writes.length, 1);
      const params = writes[0].body as Record<string, unknown>;
      assertEquals(params.p_action, action.split("_")[1]);
      assertEquals(params.p_inbox, INBOX);
      assertEquals(params.p_id, "id" in fields ? id : null);
      assert(calls.some((call) => call.target === "activity_log" && JSON.stringify(call.body).includes(legacy)));
    }
  }
});

Deno.test("read-only access can inspect memory but cannot change it through either spelling", async () => {
  for (const name of ["inbox_memory", update, "inbox_review_start"]) {
    const w = world({ key: dashboardKey({ scopes: ["read:email"] }) });
    const args = { inbox_id: INBOX, ...(name === update ? { action: "review_start" } : {}) };
    const { body, calls } = await run(w, rpc("tools/call", { name, arguments: args }));
    const read = name === "inbox_memory";
    assertEquals(calls.some((call) => call.target === target), read);
    assertEquals(Boolean(body.result && !body.result.isError), read);
  }
});
