import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { emailMeeting, type EmailReaders } from "./email.ts";
import type { Entry } from "./model.ts";

const input = {
  calendar_id: "cal",
  inbox_id: "11000000-1234-1234-abcd-000000000000",
  message_id: "opaque==:1",
};
const anchor = {
  id: input.message_id,
  subject: "Re: Lunch",
  from: { email: "a@example.org" },
  to: [{ email: "b@example.org" }],
  cc: [],
  bcc: [{ email: "private@example.org" }],
  body_text: "Let's try 10:00\nprivate notes",
  attachments: [],
};
const ics = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "METHOD:REQUEST",
  "BEGIN:VEVENT",
  "UID:stable-id",
  "DTSTART;TZID=Europe/Oslo:20270702T100000",
  "DTEND;TZID=Europe/Oslo:20270702T110000",
  "SUMMARY:Lunch",
  "DESCRIPTION:unrelated private notes",
  "ORGANIZER:mailto:a@example.org",
  "ATTENDEE:mailto:b@example.org",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");
const file = {
  attachment_index: 2,
  filename: "demo.ics",
  mime_type: "application/octet-stream",
  size_bytes: ics.length,
};
const match: Entry = {
  event_id: "evt",
  uid: "stable-id",
  invitation: true,
  organizer: "a@example.org",
  title: "Lunch",
  attendees: ["b@example.org"],
  busy: true,
  start: "2027-07-02T08:00:00Z",
  end: "2027-07-02T09:00:00Z",
};
const ok = (structuredContent: unknown) => ({ result: { structuredContent } });
const byFile: EmailReaders = (op, args) => {
  assertEquals(args.inbox_id, input.inbox_id);
  assertEquals(args.message_id, input.message_id);
  if (op === "email_read") {
    return Promise.resolve(ok({ ...anchor, attachments: [file] }));
  }
  assertEquals(op, "email_attachment");
  assertEquals(args.attachment_index, 2);
  return Promise.resolve(ok({ data: btoa(ics) }));
};
const noLookup = () => {
  throw Error("unexpected calendar event read");
};
Deno.test("email meeting: scoped ICS lookup matches UID, organizer, timestamps and invitation", async () => {
  const result = await emailMeeting(input, byFile, async (window) => {
    assertEquals(window.calendar_id, "cal");
    assertEquals(window.start, "2027-07-02T07:00:00Z");
    return [match];
  });
  assert("calendar_rsvp" in result);
  assertEquals(result.calendar_rsvp, { calendar_id: "cal", event_id: "evt" });
  assert(result.proposed_only && result.untrusted_content);
  assert(!JSON.stringify(result).includes("private"));
  for (
    const rows of [
      [match, match],
      [{ ...match, uid: "different" }],
      [{ ...match, organizer: "other@example.org" }],
      [{ ...match, invitation: false }],
      [{ ...match, end: "2027-07-02T10:00:00Z" }],
    ]
  ) {
    const result = await emailMeeting(input, byFile, async () => rows);
    assert(!("calendar_rsvp" in result));
    assert(!("calendar_create" in result));
  }
});
Deno.test("email meeting: nameless MIME calendar alternative decoded without returning message or publishing files", async () => {
  const raw = new TextEncoder().encode(
    [
      "Content-Type: multipart/alternative; boundary=x",
      "",
      "--x",
      "Content-Type: text/plain",
      "",
      "private text",
      "--x",
      "Content-Type: text/calendar; method=REQUEST",
      "Content-Transfer-Encoding: base64",
      "",
      btoa(ics),
      "--x--",
      "",
    ].join("\r\n"),
  );
  const result = await emailMeeting(input, async (op) => {
    if (op === "email_read") {
      return ok({ ...anchor, subject: "Meeting invitation" });
    }
    assertEquals(op, "email_original");
    return ok({ raw });
  }, async () => [match]);
  assert("calendar_rsvp" in result);
  assert(!JSON.stringify(result).includes("private"));
});
Deno.test("email meeting: cancellations do not turn into new events or replies", async () => {
  const result = await emailMeeting(
    input,
    async () =>
      ok({
        ...anchor,
        body_text: ics.replace("METHOD:REQUEST", "METHOD:CANCEL"),
      }),
    noLookup,
  );
  assert("invitation" in result && result.invitation.cancelled);
  assert(!("calendar_rsvp" in result || "calendar_create" in result));
});
Deno.test("email meeting: thread suggests confirmed time, visible participants only, no automatic guests", async () => {
  const start = "2027-07-02T08:00:00Z", end = "2027-07-02T09:00:00Z";
  const result = await emailMeeting(
    { ...input, thread: true, start, end },
    async (op, args) => {
      if (op === "email_read") return ok(anchor);
      assertEquals(op, "email_thread");
      assertEquals(args.limit, 10);
      return ok({
        partial: true,
        messages: [anchor, {
          ...anchor,
          id: "m2",
          cc: [{ email: "c@example.org" }],
        }],
      });
    },
    async () => [],
  );
  assert("calendar_create" in result);
  assertEquals(result.calendar_create, {
    calendar_id: "cal",
    title: "Lunch",
    start,
    end,
    time_zone: "UTC",
  });
  assertEquals(result.participant_candidates, [
    "a@example.org",
    "b@example.org",
    "c@example.org",
  ]);
  assert(result.partial);
  assert(!JSON.stringify(result).includes("private"));
});
Deno.test("email meeting: fail closed for invalid mailbox, denied mail, ambiguous/large attachments and malformed files", async () => {
  await assertRejects(
    () => emailMeeting({ ...input, inbox_id: "all" }, noLookup, noLookup),
    Error,
    "mailbox UUID",
  );
  await assertRejects(
    () =>
      emailMeeting(
        input,
        async () => ({ result: { isError: true } }),
        noLookup,
      ),
    Error,
    "Cannot read",
  );
  for (
    const files of [[file, file], [{ ...file, size_bytes: 262145 }], [{
      ...file,
      mime_type: "text/plain",
      filename: "note.txt",
    }]]
  ) {
    await assertRejects(
      () =>
        emailMeeting({
          ...input,
          attachment_index: files.length === 1 ? 2 : undefined,
        }, async (op) => {
          assertEquals(op, "email_read");
          return ok({ ...anchor, attachments: files });
        }, noLookup),
      Error,
      "calendar",
    );
  }
  await assertRejects(
    () =>
      emailMeeting(
        input,
        async (op) =>
          op === "email_read"
            ? ok({ ...anchor, attachments: [file] })
            : ok({ data: btoa("not a calendar") }),
        noLookup,
      ),
    Error,
    "Cannot parse",
  );
});
Deno.test("email meeting: retain scoped CalDAV occurrence id for a matching invitation", async () => {
  const result = await emailMeeting(
    input,
    byFile,
    async () => [{ ...match, occurrence_id: match.start }],
  );
  assert("calendar_rsvp" in result);
  assertEquals(result.calendar_rsvp, {
    calendar_id: "cal",
    event_id: "evt",
    occurrence_id: match.start,
  });
});
Deno.test("conversation: infer a local time, check conflicts, propose alternatives and selected guests only", async () => {
  const result = await emailMeeting(
    {
      ...input,
      time_zone: "Europe/Oslo",
      participants: ["a@example.org"],
      duration_minutes: 45,
    },
    async () => ok({ ...anchor, body_text: "Try 2027-07-02 at 10:00?" }),
    async () => [match],
  );
  assert("calendar_create" in result && result.inferred_time);
  assertEquals(result.calendar_create.start, match.start);
  assertEquals(result.calendar_create.end, "2027-07-02T08:45:00Z");
  assertEquals(result.calendar_create.attendees, ["a@example.org"]);
  assertEquals(result.calendar_availability?.available, false);
  assertEquals(
    result.calendar_availability?.alternatives?.[0].start,
    "2027-07-02T09:00:00.000Z",
  );
});
Deno.test("conversation: reject unseen addresses, ambiguous local times and quoted suggestions", async () => {
  for (
    const body_text of [
      "2027-03-28 02:30",
      "2027-10-31 02:30",
      "> 2027-04-02 12:00",
      "2027-04-02 11:00 or 12:00",
      "tomorrow at noon",
    ]
  ) {
    const result = await emailMeeting(
      { ...input, time_zone: "Europe/Oslo" },
      async () => ok({ ...anchor, body_text }),
      noLookup,
    );
    assert("calendar_create" in result && !result.calendar_create.start);
  }
  await assertRejects(() =>
    emailMeeting(
      { ...input, participants: ["private@example.org"] },
      async () => ok(anchor),
      noLookup,
    )
  );
});
