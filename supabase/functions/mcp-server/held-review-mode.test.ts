// Exercise the actual queue and response with an encrypted INSERT ... RETURNING.
// Tool listings can be cached and shared by inboxes with different preferences.
import { assert, assertEquals } from "jsr:@std/assert@1";
import * as harness from "./provider-call-harness.ts";

const server = await import("./index.ts");
const approvalId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const message = { to: ["buyer@corp.example"], subject: "Private subject", body: "Private body" };

for (const mode of ["dashboard", "inline", "off", "chat", "future", null, undefined]) {
  Deno.test(`held send exposes the review card only for explicit inline mode: ${mode}`, async () => {
    // The legacy boolean controls holding even when mode is inconsistent.
    const inbox = await harness.inboxRow("gmail", { send_approval_required: true, send_review_mode: mode });
    const { value, world } = await harness.runToolWithInboxes(
      [inbox],
      () => harness.json({}, 404),
      () => server.dispatchExecutor("email_send", { inbox_id: harness.INBOX_ID, ...message }, harness.API_KEY),
      { "insert:send_approvals": [{ id: approvalId, status: "pending", created_at: new Date().toISOString() }] },
    );
    assertEquals(world.db.filter((r) => r.method === "POST" && r.target === "send_approvals").length, 1);
    assert(value);
    const result = value.result as { content: { text: string }[]; structuredContent: Record<string, unknown> };
    const payload = JSON.parse(result.content[0].text);
    assertEquals(payload.status, "pending_approval");
    assertEquals(payload.approval_id, approvalId);
    assert(payload.review_url.endsWith("/approvals/" + approvalId));
    assert(!result.content[0].text.includes(message.body));
    if (mode === "inline") {
      assertEquals(result.structuredContent.card, "outbound_review");
      assert(JSON.stringify(result.structuredContent.outbound).includes(message.body));
    } else {
      assertEquals(Object.keys(result.structuredContent).sort(), Object.keys(payload).sort());
      assertEquals(result.structuredContent, payload);
      assert(payload.message.includes("dashboard"));
    }
  });
}
