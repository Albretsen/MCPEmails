import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  attachSendId,
  isSendId,
  notFoundAnswer,
  resolveFromLedger,
  resolveSendStatus,
  sendFactsFromResult,
  type SendActivityRow,
} from "./send-status.ts";
import { idempotencyResultSnapshot } from "./idempotency-replay.ts";

const SEND_ID = "3f2a9c1e-1b2c-4d5e-8f90-123456789abc";
const row = (over: Partial<SendActivityRow> = {}): SendActivityRow => ({
  send_id: SEND_ID,
  tool_name: "email_send",
  status: "success",
  error_code: null,
  message_id: "<abc@mcpemails.com>",
  approval_id: null,
  scheduled_send_id: null,
  created_at: "2026-12-08T13:02:00.000Z",
  inbox_address: "me@example.test",
  ...over,
});

Deno.test("a successful send is sent, with its time and message id", () => {
  const a = resolveSendStatus(row(), null, null);
  assertEquals(a.status, "sent");
  assertEquals(a.sent, true);
  assertEquals(a.safe_to_send_again, false);
  assertEquals(a.sent_at, "2026-12-08T13:02:00.000Z");
  assertEquals(a.message_id, "<abc@mcpemails.com>");
  assert(a.message.includes("<abc@mcpemails.com>"));
});

Deno.test("error codes map the way the idempotency ledger maps them", () => {
  assertEquals(resolveSendStatus(row({ status: "error", error_code: "provider_error" }), null, null).status, "unknown");
  assertEquals(resolveSendStatus(row({ status: "error", error_code: "-32603" }), null, null).sent, null);
  const notSent = resolveSendStatus(row({ status: "error", error_code: "provider_not_sent" }), null, null);
  assertEquals([notSent.status, notSent.sent, notSent.safe_to_send_again], ["failed", false, true]);
  const refused = resolveSendStatus(row({ status: "error", error_code: "outbound_fanout_hold" }), null, null);
  assertEquals([refused.status, refused.sent], ["rejected", false]);
});

Deno.test("a held send follows its approval", () => {
  const held = row({ approval_id: "a1", message_id: null });
  assertEquals(resolveSendStatus(held, { status: "pending" }, null).status, "held");
  assertEquals(resolveSendStatus(held, { status: "rejected" }, null).sent, false);
  assertEquals(resolveSendStatus(held, { status: "expired" }, null).status, "rejected");
  assertEquals(resolveSendStatus(held, { status: "approved", dispatch_scheduled_send_id: null }, null).status, "scheduled");
  const delivered = resolveSendStatus(
    held,
    { status: "approved", dispatch_scheduled_send_id: "s1" },
    { status: "sent", sent_at: "2026-12-08T14:00:00Z" },
  );
  assertEquals([delivered.status, delivered.sent, delivered.sent_at, delivered.scheduled_send_id], ["sent", true, "2026-12-08T14:00:00Z", "s1"]);
  assertEquals(resolveSendStatus(held, null, null).status, "unknown");
});

Deno.test("a scheduled send follows its scheduled_sends row", () => {
  const sched = row({ tool_name: "schedule_create", scheduled_send_id: "s2", message_id: null });
  assertEquals(resolveSendStatus(sched, null, { status: "pending", send_at: "2026-12-09T08:00:00Z" }).status, "scheduled");
  assertEquals(resolveSendStatus(sched, null, { status: "sending" }).status, "in_progress");
  assertEquals(resolveSendStatus(sched, null, { status: "cancelled" }).sent, false);
  assertEquals(resolveSendStatus(sched, null, { status: "cancelled" }).status, "cancelled");
  assertEquals(resolveSendStatus(sched, null, { status: "error" }).status, "failed");
  assertEquals(resolveSendStatus(sched, null, { status: "sent", sent_at: "x" }).sent, true);
});

Deno.test("the ledger answers a call still running", () => {
  const a = resolveFromLedger({ operation: "email_send", status: "processing" });
  assertEquals([a.status, a.sent, a.safe_to_send_again], ["in_progress", null, false]);
  const done = resolveFromLedger({
    operation: "email_send",
    status: "succeeded",
    result_snapshot: { send_id: SEND_ID, message_id: "m1", sent_at: "t" },
  });
  assertEquals([done.status, done.send_id, done.message_id, done.sent_at], ["sent", SEND_ID, "m1", "t"]);
  assertEquals(resolveFromLedger({ operation: "email_send", status: "unknown" }).status, "unknown");
});

Deno.test("not_found says nothing was sent", () => {
  const a = notFoundAnswer("idempotency_key", null);
  assertEquals([a.status, a.sent, a.safe_to_send_again], ["not_found", false, true]);
});

Deno.test("attachSendId writes structuredContent and its mirrored text, once", () => {
  const payload: Record<string, unknown> = { message_id: "m", status: "sent" };
  const response = { result: { content: [{ type: "text", text: JSON.stringify(payload) }], structuredContent: payload } };
  attachSendId(response, SEND_ID);
  assertEquals(response.result.structuredContent, { message_id: "m", status: "sent", send_id: SEND_ID });
  assertEquals(JSON.parse(response.result.content[0].text).send_id, SEND_ID);
  attachSendId(response, "other");
  assertEquals((response.result.structuredContent as Record<string, unknown>).send_id, SEND_ID);
});

Deno.test("a replay snapshot keeps the send_id", () => {
  assertEquals(idempotencyResultSnapshot({ send_id: SEND_ID, to: ["x@y.z"] }), { send_id: SEND_ID });
});

Deno.test("sendFactsFromResult takes ids only", () => {
  const r = { result: { structuredContent: { message_id: "m", id: SEND_ID, subject: "s" } } };
  assertEquals(sendFactsFromResult("email_send", r), { messageId: "m", scheduledSendId: null });
  assertEquals(sendFactsFromResult("schedule_create", r), { messageId: "m", scheduledSendId: SEND_ID });
  assert(isSendId(SEND_ID) && !isSendId("nope"));
});

Deno.test("a final SMTP IP refusal is definitive for draft and direct sends", () => {
  for (const tool_name of ["draft_send", "email_send"]) {
    const result = resolveSendStatus(row({ tool_name, status: "error", error_code: "provider_ip_blocked" }), null, null);
    assertEquals(result.status, "failed");
    assertEquals(result.sent, false);
    assertEquals(result.safe_to_send_again, true);
    assert(result.message.includes("webmail"));
  }
});

Deno.test("a rate-limited submission failed without inviting an immediate resend", () => {
  const result = resolveSendStatus(row({ status: "error", error_code: "provider_smtp_rate_limited" }), null, null);
  assertEquals([result.status, result.sent, result.safe_to_send_again], ["failed", false, false]);
  assert(result.message.includes("limit"));
});
