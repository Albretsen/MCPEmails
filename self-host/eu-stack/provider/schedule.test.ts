import assert from "node:assert/strict";
import { exercise } from "./schedule.ts";
Deno.test("encrypted schedule uses a single on-time handoff and never replays", async () => {
  let calls = 0;
  const message = await exercise("fixture", (inbox, params) => {
    calls++;
    assert.equal(inbox.smtp_host, "smtp.migadu.com");
    assert.deepEqual(params.to, ["staging-b@mcpemails.com"]);
    return Promise.resolve({
      message_id: "test",
      thread_id: "test",
      sent_at: new Date().toISOString(),
      to: [],
      cc: [],
      bcc: [],
      subject: params.subject,
      status: "sent",
      attachments_sent: 1,
    });
  });
  assert.equal(calls, 1);
  assert.equal(message.attachments.length, 1);
});

Deno.test("ambiguous handoff fails closed without a second attempt", async () => {
  let calls = 0;
  await assert.rejects(() =>
    exercise("fixture", () => {
      calls++;
      return Promise.reject(Error("connection interrupted"));
    }), /dispatch/);
  assert.equal(calls, 1);
  await assert.rejects(() => exercise("fixture"), /entrypoint/);
});
