// A reply stopped because someone else on a shared mailbox already replied
// (mcp-server/reply-collision.ts) reaches the web client as a 409 conflict
// with the person's sentence, ready for a "Send anyway".

import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { collisionRefusal } from "../../mcp-server/reply-collision.ts";
import { type MailEnv, mailError } from "../mail/run.ts";
import { OPS } from "../mail/ops.ts";

Deno.test("reply_collision maps to 409 conflict with who and when", () => {
  const refusal = collisionRefusal(
    "email_reply",
    [{ sentAt: "2026-12-01T11:56:00Z", who: "Ola" }],
    Date.parse("2026-12-01T12:00:00Z"),
  );
  const err = mailError({} as unknown as MailEnv, "inbox-1", refusal);
  assertEquals(err.status, 409);
  assertEquals(err.body.code, "conflict");
  assertEquals(err.body.tool_code, "reply_collision");
  assertEquals(err.body.message, "Ola replied to this conversation 4 minutes ago. Send anyway?");
  assertEquals(err.extra, { reply_collision: { replied_by: "Ola", replied_at: "2026-12-01T11:56:00Z" } });
});

Deno.test("reply and draft_send pass send_anyway through, and only when given", () => {
  const reply = OPS.reply.build({ message_id: "INBOX:1", body: "Hi", send_anyway: true, idempotency_key: "k" });
  assertEquals(reply[0].args["send_anyway"], true);
  const plain = OPS.reply.build({ message_id: "INBOX:1", body: "Hi", idempotency_key: "k" });
  assertEquals("send_anyway" in plain[0].args, false);
  const draft = OPS.draft_send.build({ draft_id: "d1", send_anyway: true, idempotency_key: "k" });
  assertEquals(draft[0].args["send_anyway"], true);
});
