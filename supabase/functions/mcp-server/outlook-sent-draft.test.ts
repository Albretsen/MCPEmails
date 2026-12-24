// An Outlook draft's immutable id outlives the send and then names the copy in
// Sent Items. An id the assistant still holds must not delete or re-read that
// email as if it were a draft.

import { assertEquals } from "jsr:@std/assert@1";
import * as harness from "./provider-call-harness.ts";

const server = await import("./index.ts");

const REF = { inbox_id: harness.INBOX_ID, draft_id: "AAMk1" };

async function use(tool: string, isDraft: boolean) {
  const { value, world } = await harness.runTool(await harness.inboxRow("outlook"), (call) => {
    if (call.method === "DELETE") return new Response(null, { status: 204 });
    if (call.url.endsWith("/send")) return new Response(null, { status: 202 });
    return harness.json({
      id: "AAMk1", isDraft, subject: "Plan", body: { contentType: "text", content: "Hi" }, ccRecipients: [], bccRecipients: [],
      toRecipients: [{ emailAddress: { address: "nora@example.com" } }],
    });
  }, () => server.dispatchExecutor(tool, REF, { ...harness.API_KEY, scopes: [...harness.API_KEY.scopes, "manage:drafts"] }));
  return { code: value!.logErrorCode, writes: world.calls.filter((c) => c.method !== "GET").map((c) => c.method) };
}

Deno.test("draft_delete on an Outlook draft that was sent leaves the sent email alone", async () => {
  assertEquals(await use("draft_delete", false), { code: "draft_not_found", writes: [] });
  assertEquals(await use("draft_delete", true), { code: null, writes: ["DELETE"] });
});

Deno.test("draft_read does not show a sent Outlook email as a draft", async () => {
  assertEquals((await use("draft_read", false)).code, "draft_not_found");
  assertEquals((await use("draft_read", true)).code, null);
});
