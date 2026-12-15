import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { google, refreshGoogle } from "./google.ts";
import type { Input } from "./model.ts";

const id = "fixture@group.calendar.google.com";
const self = "staging-a@mcpemails.com";
const guest = "staging-b@mcpemails.com";
const base: Input = {
  calendar_id: id,
  start: "2027-03-27T10:00:00+01:00",
  end: "2027-03-27T11:00:00+01:00",
  time_zone: "Europe/Oslo",
};
const instance = {
  id: "series_20270327T090000Z",
  etag: '"v1"',
  iCalUID: "uid",
  summary: "Fixture",
  recurringEventId: "series",
  start: { dateTime: base.start },
  end: { dateTime: base.end },
  organizer: { self: true, email: self },
  attendees: [{ self: true, email: self, organizer: true }, {
    email: guest,
    optional: true,
    responseStatus: "accepted",
  }],
};
const target = { calendar_id: id, event_id: instance.id };
const meet = "https://meet.google.com/aaa-bbbb-ccc";
async function fixture(
  replies: unknown[],
  test: (requests: Request[]) => Promise<void>,
) {
  const prev = globalThis.fetch;
  const requests: Request[] = [];
  try {
    globalThis.fetch = (url, init) => {
      const req = new Request(url, init);
      assert(
        ["oauth2.googleapis.com", "www.googleapis.com"].includes(
          new URL(req.url).hostname,
        ),
      );
      assertEquals(req.redirect, "error");
      assert(replies.length > 0, "Unexpected network request");
      requests.push(req);
      const reply = replies.shift();
      return Promise.resolve(
        reply instanceof Response ? reply : Response.json(reply),
      );
    };
    await test(requests);
    assertEquals(replies.length, 0);
  } finally {
    globalThis.fetch = prev;
  }
}

Deno.test("Google calendar: refresh rotates credentials and lists multiple pages without granting owner writes on read tokens", async () => {
  const oldId = Deno.env.get("GMAIL_CLIENT_ID"),
    oldSecret = Deno.env.get("GMAIL_CLIENT_SECRET");
  Deno.env.set("GMAIL_CLIENT_ID", "test-id");
  Deno.env.set("GMAIL_CLIENT_SECRET", "test-secret");
  try {
    await fixture([{ access_token: "access", refresh_token: "rotated" }, {
      items: [],
      nextPageToken: "https://example.org/path?a=b",
    }, {
      items: [{
        id,
        accessRole: "owner",
        summary: "One",
        conferenceProperties: {
          allowedConferenceSolutionTypes: ["hangoutsMeet"],
        },
      }],
    }], async (requests) => {
      let saved = "";
      const p = await refreshGoogle("old", false, (token) => {
        saved = token;
        return Promise.resolve();
      });
      assertEquals(saved, "rotated");
      assertEquals(await p.list(), [{
        id,
        name: "One",
        writable: false,
        conference: "google_meet",
      }]);
      assertEquals(requests[0].url, "https://oauth2.googleapis.com/token");
      assertEquals((await requests[0].formData()).get("refresh_token"), "old");
      assertEquals(requests[1].headers.get("authorization"), "Bearer access");
      assertEquals(
        new URL(requests[2].url).searchParams.get("pageToken"),
        "https://example.org/path?a=b",
      );
      await assertRejects(
        () => p.write(id, "create", base),
        Error,
        "Read-only",
      );
    });
  } finally {
    for (
      const [key, value] of [["GMAIL_CLIENT_ID", oldId], [
        "GMAIL_CLIENT_SECRET",
        oldSecret,
      ]] as const
    ) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
});

Deno.test("Google calendar: expanded event pages retain occurrence ids and calendar-local all-day boundaries through DST", async () => {
  await fixture([{
    timeZone: "Europe/Oslo",
    items: [instance, { id: "gone", status: "cancelled" }],
    nextPageToken: "next",
  }, {
    items: [{
      ...instance,
      id: "day",
      start: { date: "2027-03-28" },
      end: { date: "2027-03-29" },
      transparency: "transparent",
    }, {
      ...instance,
      id: "invitation",
      attendees: [{ self: true, email: self, responseStatus: "declined" }],
      organizer: { email: guest },
    }],
  }], async (requests) => {
    const events = await google("test", true).events(id, base);
    assertEquals(events.length, 3);
    assertEquals(events[0].event_id, instance.id);
    assertEquals(events[0].uid, "uid");
    assertEquals(events[0].attendees, [guest]);
    assertEquals(events[0].start, "2027-03-27T09:00:00Z");
    assertEquals(events[1].start, "2027-03-27T23:00:00Z");
    assertEquals(events[1].end, "2027-03-28T22:00:00Z");
    assert(events[1].all_day && !events[1].busy);
    assert(events[2].invitation && !events[2].busy);
    for (const r of requests) {
      const url = new URL(r.url);
      assertEquals(url.searchParams.get("singleEvents"), "true");
      assertEquals(url.searchParams.get("timeMin"), "2027-03-27T09:00:00Z");
    }
  });
});

Deno.test("Google calendar: new conference per creation, pending Meet generation never resubmits the meeting", async () => {
  await fixture([{
    id: "first",
    conferenceData: { createRequest: { status: { statusCode: "pending" } } },
  }, {
    id: "second",
    conferenceData: { entryPoints: [{ entryPointType: "video", uri: meet }] },
  }], async (requests) => {
    const p = google("test", true);
    const create: Input = {
      ...base,
      title: "Fixture",
      conference: "google_meet",
      frequency: "weekly",
      count: 4,
    };
    const pending = await p.write(id, "create", create) as { warning: string };
    assert(pending.warning.includes("generating"));
    assertEquals(await p.write(id, "create", create), {
      event_id: "second",
      join_url: meet,
    });
    const requestIds = new Set();
    for (const r of requests) {
      const query = new URL(r.url).searchParams;
      assertEquals(query.get("conferenceDataVersion"), "1");
      assertEquals(query.get("sendUpdates"), "none");
      const body = await r.json();
      assertEquals(body.start, {
        dateTime: "2027-03-27T09:00:00Z",
        timeZone: "Europe/Oslo",
      });
      assertEquals(body.recurrence, ["RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=4"]);
      assertEquals(
        body.conferenceData.createRequest.conferenceSolutionKey.type,
        "hangoutsMeet",
      );
      requestIds.add(body.conferenceData.createRequest.requestId);
    }
    assertEquals(requestIds.size, 2);
  });
});

Deno.test("Google calendar: guest edits, moves and cancellations conditionally target the instance only", async () => {
  await fixture([
    instance,
    {},
    instance,
    {},
    instance,
    new Response(null, { status: 204 }),
  ], async (requests) => {
    const p = google("test", true);
    await p.write(
      id,
      "update",
      { ...target, attendees: [guest] },
      await p.get(id, instance.id),
    );
    await p.write(
      id,
      "reschedule",
      { ...base, ...target },
      await p.get(id, instance.id),
    );
    await p.write(id, "cancel", target, await p.get(id, instance.id));
    assertEquals((await requests[1].json()).attendees, instance.attendees);
    const move = await requests[3].json();
    assert(
      "start" in move && !("recurrence" in move) && !("attendees" in move),
    );
    assertEquals(requests[5].method, "DELETE");
    for (const r of requests.filter((r) => r.method !== "GET")) {
      assert(new URL(r.url).pathname.endsWith("/events/" + instance.id));
      assertEquals(r.headers.get("If-Match"), instance.etag);
    }
  });
});

Deno.test("Google calendar: RSVP updates the signed-in attendee only", async () => {
  const invited = {
    ...instance,
    organizer: { email: guest },
    attendees: [{ email: self, self: true }, { email: guest }],
  };
  await fixture([invited, {}, invited, {}, invited, {}], async (requests) => {
    const p = google("test", true);
    for (
      const [response, status] of [["accept", "accepted"], [
        "tentative",
        "tentative",
      ], ["decline", "declined"]] as const
    ) {
      await p.write(
        id,
        "rsvp",
        { ...target, response },
        await p.get(id, instance.id),
      );
      assertEquals(await requests.at(-1)!.json(), {
        attendeesOmitted: true,
        attendees: [{ email: self, responseStatus: status }],
      });
    }
  });
});

Deno.test("Google calendar: fail closed for stale versions, hidden guests, id traversal, external recipients and unbounded pages", async () => {
  await fixture([instance, new Response(null, { status: 412 }), {
    ...instance,
    attendeesOmitted: true,
  }, ...Array(10).fill({ nextPageToken: "loop" })], async (requests) => {
    const p = google("test", true);
    const prior = await p.get(id, instance.id);
    await assertRejects(
      () => p.write(id, "cancel", target, prior),
      Error,
      "Event changed",
    );
    await assertRejects(
      () => p.get(id, instance.id),
      Error,
      "complete guest list",
    );
    await assertRejects(() => p.get(id, ".."), Error, "Invalid");
    await assertRejects(
      () =>
        p.write(id, "create", { ...base, attendees: ["external@example.org"] }),
      Error,
      "controlled",
    );
    await assertRejects(() => p.list(), Error, "Too many");
    assertEquals(requests.length, 13);
  });
});

Deno.test("Google rejects invitations with hidden guests and ambiguous self identities", async () => {
  const responses = [
    {
      ...instance,
      organizer: { email: guest },
      guestsCanSeeOtherGuests: false,
    },
    {
      ...instance,
      attendees: [{ email: self, self: true }, { email: guest, self: true }],
    },
    { ...instance, attendees: [{ email: guest, self: "false" }] },
    { ...instance, organizer: { email: guest, self: "false" } },
  ];
  await fixture([...responses], async (requests) => {
    const p = google("test", true);
    for (const _response of responses) {
      await assertRejects(
        () => p.get(id, instance.id),
        Error,
        "complete guest list",
      );
    }
    assert(requests.every((r) => r.method === "GET"));
  });
});
