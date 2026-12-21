import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { graph, refreshGraph } from "./graph.ts";
import { CalendarError } from "./model.ts";

const delegate = "owner@example.com", id = "delegated:" + delegate;
const base = "/v1.0/users/owner%40example.com/";
const event = {
  id: "instance",
  type: "singleInstance",
  subject: "Test",
  start: { dateTime: "2027-03-22T00:00:00" },
  end: { dateTime: "2027-03-23T00:00:00" },
  isAllDay: true,
  attendees: [],
  isOrganizer: true,
  "@odata.etag": '"one"',
};
const input = {
  calendar_id: id,
  start: "2027-03-22T00:00:00Z",
  end: "2027-03-23T00:00:00Z",
};

Deno.test("Microsoft granted delegate lists its own Teams capabilities and scopes every event operation to the mailbox", async () => {
  const original = globalThis.fetch;
  const calls: string[] = [];
  let saved = "";
  try {
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      const u = new URL(req.url);
      if (u.hostname === "login.microsoftonline.com") {
        const form = await req.formData();
        assertEquals(
          form.get("scope"),
          "offline_access Calendars.ReadWrite.Shared",
        );
        return Response.json({ access_token: "new", refresh_token: "rotated" });
      }
      assertEquals(u.hostname, "graph.microsoft.com");
      assertEquals(req.headers.get("authorization"), "Bearer new");
      if (u.pathname === "/v1.0/me/calendars") {
        return Response.json({
          value: [{ id: "me", name: "Home", canEdit: true }],
        });
      }
      assert(u.pathname.startsWith(base));
      const part = u.pathname.slice(base.length);
      calls.push(req.method + " " + part);
      if (part === "calendar") {
        return Response.json({
          id: "external",
          name: "Team",
          owner: { address: delegate },
          allowedOnlineMeetingProviders: ["teamsForBusiness"],
          canEdit: true,
        });
      }
      if (part === "calendarView") return Response.json({ value: [event] });
      if (req.method === "GET") return Response.json(event);
      if (part === "calendar/events") {
        const body = await req.json();
        assertEquals(body.onlineMeetingProvider, "teamsForBusiness");
        assertEquals(body.isAllDay, true);
        return Response.json({
          id: "created",
          onlineMeeting: { joinUrl: "https://teams.microsoft.com/fixture" },
        });
      }
      assertEquals(req.headers.get("if-match"), '"one"');
      return new Response(null, { status: 204 });
    };
    const p = await refreshGraph(
      "old",
      true,
      (v) => {
        saved = v;
        return Promise.resolve();
      },
      true,
      delegate,
    );
    const list = await p.list();
    assertEquals(saved, "rotated");
    assertEquals(list.map((c) => c.id), ["me", id]);
    assertEquals(list[1].conference, "teams");
    assertEquals((await p.events(id, input))[0].event_id, "instance");
    const before = await p.get(id, "instance");
    assert(before.all_day);
    const result = await p.write(id, "create", {
      calendar_id: id,
      title: "Test",
      start: "2027-03-22",
      end: "2027-03-23",
      all_day: true,
      conference: "teams",
      attendees: ["staging-a@mcpemails.com"],
    }) as Record<string, string>;
    assertEquals(result.join_url, "https://teams.microsoft.com/fixture");
    assertEquals(result.notification, "unconfirmed");
    const target = { calendar_id: id, event_id: "instance" };
    await p.write(id, "update", { ...target, title: "New" }, before);
    await p.write(id, "rsvp", { ...target, response: "accept" }, {
      ...before,
      invitation: true,
    });
    await p.write(id, "cancel", target, before);
    await assertRejects(
      () => p.get("delegated:ungranted@example.com", "instance"),
      CalendarError,
    );
    assertEquals(calls, [
      "GET calendar",
      "GET calendarView",
      "GET calendar/events/instance",
      "POST calendar/events",
      "PATCH calendar/events/instance",
      "POST events/instance/accept",
      "DELETE calendar/events/instance",
    ]);
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("Microsoft never fetches an ungranted mailbox, follows a changed page path, or drops personal calendars when delegate access expires", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      const u = new URL(req.url);
      calls++;
      if (u.hostname === "login.microsoftonline.com") {
        assertEquals(
          (await req.formData()).get("scope"),
          "offline_access Calendars.Read",
        );
        return Response.json({ access_token: "test" });
      }
      if (u.pathname === "/v1.0/me/calendars") {
        return Response.json({
          value: [{ id: "me", name: "Home", canEdit: false }],
        });
      }
      if (u.pathname === base + "calendar") {
        return new Response("", { status: 403 });
      }
      return Response.json({
        value: [],
        "@odata.nextLink":
          "https://graph.microsoft.com/v1.0/me/calendarView?skip=1",
      });
    };
    assertThrows(() => graph("token", "../user"), CalendarError);
    const personal = await refreshGraph(
      "old",
      false,
      async () => {},
      false,
      delegate,
    );
    await personal.list();
    await assertRejects(() => personal.get(id, "instance"), CalendarError);
    assertEquals(calls, 2);
    const p = graph("test", delegate);
    assertEquals((await p.list()).map((c) => c.id), ["me"]);
    await assertRejects(() => p.events(id, input), CalendarError, "page");
    assertEquals(calls, 5);
  } finally {
    globalThis.fetch = original;
  }
});
