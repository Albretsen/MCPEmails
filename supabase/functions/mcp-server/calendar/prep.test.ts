import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { prepareMeeting } from "./prep.ts";
const input = {
  calendar_id: "cal",
  inbox_id: "00000000-0000-0000-a000-000000000001",
  event_id: "event",
};
const p = "one@example.org";
const event = {
  event_id: "event",
  title: "Lunch",
  start: "2027-01-02T10:00:00Z",
  end: "2027-01-02T11:00:00Z",
  attendees: [p, "two@example.org"],
  busy: true,
};
Deno.test("meeting brief: query only selected participant in authorized inbox, exclude substring and stale matches", async () => {
  const calls: unknown[] = [];
  const row = {
    id: "abc",
    from: { email: p },
    preview: "Notes?",
    date: new Date().toISOString(),
    bcc: [{ email: "private@example.org" }],
  };
  const result = await prepareMeeting(
    { ...input, participants: [p] },
    event,
    async (op, args) => {
      calls.push({ op, ...args });
      if (args.to) return { result: { isError: true } };
      return {
        result: {
          structuredContent: {
            messages: [row, { ...row, date: "2001-01-01" }, {
              ...row,
              from: { email: "not" + p },
            }],
          },
        },
      };
    },
  );
  assertEquals(calls.length, 2);
  for (const [i, args] of calls.entries()) {
    assertEquals(args, {
      op: "email_search",
      inbox_id: input.inbox_id,
      ...(i ? { to: p } : { from: p }),
      include_folders: [i ? "sent" : "inbox"],
      since: new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
      limit: 5,
    });
  }
  assertEquals(result.context[0].messages.length, 1);
  assert(
    result.context[0].messages[0].contains_question && result.partial &&
      result.untrusted_content,
  );
  assert(!JSON.stringify(result).includes("private"));
  assertEquals(result.other_participant_count, 1);
});
Deno.test("meeting brief: fail closed on unauthorized or malformed mailbox and outsider injection", async () => {
  let reads = 0;
  const read = async () => {
    reads++;
    return { result: { isError: true } };
  };
  for (
    const extra of [
      { inbox_id: "all" },
      { participants: ["other@example.org"] },
      { lookback_days: 91 },
      { participants: [p, p, p, p] },
    ]
  ) {
    await assertRejects(() =>
      prepareMeeting({ ...input, ...extra }, event, read)
    );
  }
  assertEquals(reads, 0);
  await assertRejects(() => prepareMeeting(input, event, read));
  assertEquals(reads, 4);
});
