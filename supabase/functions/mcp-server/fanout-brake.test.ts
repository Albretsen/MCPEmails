// ---------------------------------------------------------------------------
// Fan-out brake (outbound-brakes.ts).
//
// One normalized subject+body to more than 25 distinct recipients within an
// hour from one inbox holds further sends from that inbox in the approval
// queue until the end of the UTC day. Only SHA-256 digests reach the database.
// The SQL counting is covered by supabase/tests/outbound_abuse_brakes.sql.
//
// Run: deno test --allow-read supabase/functions/mcp-server/fanout-brake.test.ts
// ---------------------------------------------------------------------------

import { assert, assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import {
  type BrakeDb,
  checkOutboundBrakes,
  contentHash,
  FANOUT_RECIPIENT_LIMIT,
  FANOUT_WINDOW_MS,
  normalizeContent,
  normalizeRecipient,
  parseGateAnswer,
  recipientHashes,
  scheduledFanoutHoldText,
  scheduledRetryAfter,
} from "./outbound-brakes.ts";

const SOURCE = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
const MIGRATION = await Deno.readTextFile(
  new URL("../../migrations/20261024130000_outbound_abuse_brakes.sql", import.meta.url),
);
const SCOPE_MIGRATION = await Deno.readTextFile(
  new URL("../../migrations/20261103120000_fanout_brake_scope.sql", import.meta.url),
);

function recordingDb(answer: unknown = { decision: "allow" }) {
  const calls: Record<string, unknown>[] = [];
  const db: BrakeDb = {
    rpc(_fn, args) {
      calls.push(args);
      return Promise.resolve({ data: answer, error: null });
    },
  };
  return { db, calls };
}

Deno.test("the limit is more than 25 distinct recipients in one hour", () => {
  assertEquals(FANOUT_RECIPIENT_LIMIT, 25);
  assertEquals(FANOUT_WINDOW_MS, 3_600_000);
  assert(/IF v_distinct > p_fanout_limit THEN/.test(MIGRATION), "strictly more than the limit trips it");
});

Deno.test("content is normalized: case, Unicode form and whitespace do not make a new message", async () => {
  assertEquals(normalizeContent("  Big  NEWS ", "Hello\n\n  World"), "big news\nhello world");
  assertEquals(await contentHash("Big News", "Hello World"), await contentHash("big   news", "hello\nworld"));
  assertEquals(
    await contentHash("Caf\u00e9", "x"),
    await contentHash("Cafe\u0301", "x"),
    "NFKC folds composed and decomposed forms",
  );
  assertNotEquals(await contentHash("Big News", "Hello Ann"), await contentHash("Big News", "Hello Bob"));
  assertEquals(await contentHash("", ""), null, "an empty message has no hash and skips the brake");
});

Deno.test("recipients are normalized and de-duplicated before hashing", async () => {
  assertEquals(normalizeRecipient(" Ann Example <ANN@Example.test> "), "ann@example.test");
  const hashes = await recipientHashes(["ann@example.test", "Ann <ANN@example.test>", "bob@example.test", " "]);
  assertEquals(hashes.length, 2);
  for (const h of hashes) assert(/^[0-9a-f]{64}$/.test(h), h);
});

Deno.test("only digests reach the database: never the subject, body or an address", async () => {
  const { db, calls } = recordingDb();
  await checkOutboundBrakes(db, {
    workspaceId: "w",
    inboxId: "i",
    messages: 1,
    subject: "Secret launch plan",
    body: "The password is hunter2",
    recipients: ["ceo@example.test", "cfo@example.test"],
    humanApproved: false,
  });
  const sent = JSON.stringify(calls[0]);
  for (const leak of ["Secret", "launch", "hunter2", "ceo@", "example.test"]) {
    assert(!sent.includes(leak), `"${leak}" must not leave the edge function`);
  }
  assert(/^[0-9a-f]{64}$/.test(String(calls[0].p_content_hash)));
  assertEquals((calls[0].p_recipient_hashes as string[]).length, 2);
  // The table can only hold hex digests.
  assert(/content_hash ~ '\^\[0-9a-f\]\{64\}\$'/.test(MIGRATION));
  assert(/recipient_hash ~ '\^\[0-9a-f\]\{64\}\$'/.test(MIGRATION));
});

Deno.test("an approved send skips the fan-out check but is still counted", async () => {
  const { db, calls } = recordingDb();
  await checkOutboundBrakes(db, {
    workspaceId: "w",
    inboxId: "i",
    messages: 1,
    subject: "s",
    body: "b",
    recipients: ["a@example.test"],
    humanApproved: true,
  });
  assertEquals(calls[0].p_human_approved, true);
  assert(/IF NOT COALESCE\(p_human_approved, false\) THEN/.test(MIGRATION), "the SQL skips fan-out for it");
});

Deno.test("a hold answer is a hold, with its end and whether it just tripped", () => {
  assertEquals(
    parseGateAnswer({ decision: "hold", retry_at: "2026-10-25T00:00:00+00:00", newly_tripped: true }),
    { kind: "hold", retryAt: "2026-10-25T00:00:00+00:00", newlyTripped: true },
  );
  assertEquals(parseGateAnswer({ decision: "hold" }), { kind: "hold", retryAt: null, newlyTripped: false });
  assert(
    /v_hold_until := v_now \+ \(p_fanout_window_ms \|\| ' milliseconds'\)::interval;/.test(SCOPE_MIGRATION),
    "held for one window, not to the end of the UTC day",
  );
  assert(
    /AND p_content_hash IS NOT NULL AND v_brake\.fanout_content_hash = p_content_hash THEN/.test(SCOPE_MIGRATION),
    "only the content that tripped the brake is held",
  );
});

Deno.test("a brake-held send says the brake held it, not the review setting", () => {
  assert(/if \(approval\.brakeHold\) return brakeHeldPayload\(/.test(SOURCE), "the payload branches on the brake");
  const start = SOURCE.indexOf("function brakeHeldPayload(");
  const body = SOURCE.slice(start, SOURCE.indexOf("\n}\n", start));
  assert(/hold_reason: hold\.reason,/.test(body), "it carries hold_reason");
  assert(/retry_at: hold\.retryAt,/.test(body), "it carries retry_at");
  assert(/not the inbox's review setting/.test(body), "it says the review setting did not hold it");
  assert(!/\b25\b/.test(body), "the limit itself is not named");
});

Deno.test("a held send goes to the approval queue (held, never dropped)", () => {
  for (const handler of ["executeSendEmail", "executeReplyToEmail", "executeForwardEmail", "executeSendDraft"]) {
    const start = SOURCE.indexOf(`async function ${handler}(`);
    const body = SOURCE.slice(start, SOURCE.indexOf("\nasync function ", start + 1));
    // Since 2026-11-11 the recipient rule (recipient-domain-rule.ts) can hold
    // the same send first; the brake's hold is still the fallback.
    assert(
      /queueSendApproval\(\s*(?:brake\.hold \? brakeHeldInbox\(|heldInbox,|gatedSender,|rule\.hold\s*\?\s*recipientRuleHeldInbox\([^)]*\)\s*:\s*brake\.hold \? brakeHeldInbox\()/.test(body),
      `${handler} queues the send for approval while the inbox is held`,
    );
    assert(/brake\.hold \? brakeHeldInbox\(/.test(body), `${handler} still holds on the fan-out brake`);
    assert(/brakeHeldInbox\([^)]*brake\.holdKey\)/.test(body), `${handler} passes the held-send key`);
  }
  assert(
    /function brakeHeldInbox\(inbox: InboxRow, retryAt: string \| null, holdKey: string \| null = null\): InboxRow \{\s*return \{ \.\.\.inbox, send_approval_required: true, brakeHold: \{ reason: "fanout", retryAt, holdKey \} \};/
      .test(SOURCE),
    "holding reuses the existing approval gate (send_approval_required)",
  );
  assert(
    /if \(decision\.newlyTripped\) \{\s*await notifyBrakeTripped\(/.test(SOURCE),
    "the operator is notified once, when the hold starts",
  );
  const dispatch = SOURCE.slice(SOURCE.indexOf("async function handleScheduledDispatch("));
  assert(
    /if \(brake\.kind === "hold"\) \{\s*throw new ScheduledDispatchHeld/.test(dispatch),
    "a scheduled send caught by the hold stays pending",
  );
});

Deno.test("the forward and reply wiring hash something stable when content is not read", () => {
  assert(SOURCE.includes("subject: `forward\\n${[...messageIds].sort().join(\"\\n\")}`"), "forward hashes the ids");
  assert(SOURCE.includes("recipients: [`thread:${String(messageId)}`, ...extraCc, ...extraBcc]"), "reply uses the thread");
});

Deno.test("a held scheduled send says it goes out by itself, not that it waits for approval", () => {
  const text = scheduledFanoutHoldText("2026-12-03T07:38:34.960Z", "HINT.");
  assert(!/wait(s)? for approval/i.test(text), text);
  assert(text.includes("go out by themselves from 2026-12-03 07:38 UTC"), text);
  assert(text.includes("not added to Approvals"), text);
  assert(text.includes("Nothing was sent."), text);
  assert(text.includes("HINT. A new limit applies once the current hold ends."), text);
  assert(scheduledFanoutHoldText(null, "HINT.").includes("go out by themselves within an hour"));
});

Deno.test("the dispatcher's fan-out hold uses scheduledFanoutHoldText", () => {
  assert(SOURCE.includes("new ScheduledDispatchHeld(scheduledFanoutHoldText(brake.retryAt, FANOUT_LIMIT_HINT), brake.retryAt)"));
  assert(!SOURCE.includes("further copies of it wait for approval"));
});

Deno.test("scheduledRetryAfter: a future retry time is kept, capped at a day; anything else is due now", () => {
  const now = Date.parse("2026-12-03T12:00:00Z");
  assertEquals(scheduledRetryAfter("2026-12-03T12:43:31.285Z", now), "2026-12-03T12:43:31.285Z");
  assertEquals(scheduledRetryAfter("2026-12-09T00:00:00Z", now), "2026-12-04T12:00:00.000Z");
  assertEquals(scheduledRetryAfter("2026-12-03T11:59:59Z", now), null);
  assertEquals(scheduledRetryAfter("2026-12-03T12:00:00Z", now), null);
  assertEquals(scheduledRetryAfter("not a date", now), null);
  assertEquals(scheduledRetryAfter(null, now), null);
});

Deno.test("the dispatcher skips rows a brake deferred until retry_after, and writes it on deferral", () => {
  // Held rows keep their send_at; without this filter they filled every
  // oldest-first batch and starved other workspaces (2026-12-03).
  assert(SOURCE.includes(".or(`retry_after.is.null,retry_after.lte.${now}`)"));
  assert(SOURCE.includes("retry_after: scheduledRetryAfter(err instanceof ScheduledDispatchHeld ? err.retryAt : null, Date.now()),"));
  assert(SOURCE.includes('throw new ScheduledDispatchHeld(brakeRefusalText("scheduled send", brake.code, brake.retryAt), brake.retryAt);'));
});
