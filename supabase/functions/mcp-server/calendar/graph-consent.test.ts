import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { refreshGraph } from "./graph.ts";
import { CalendarError } from "./request.ts";

const mailbox = "delegate@example.invalid";
const target = "delegated:" + mailbox;
const window = {
  calendar_id: target,
  start: "2027-03-01T00:00:00Z",
  end: "2027-03-02T00:00:00Z",
};

Deno.test("Graph rejects revoked and downgraded calendar credentials before storing a replacement", async () => {
  const original = globalThis.fetch;
  try {
    for (
      const [write, shared, scope] of [
        [false, false, "Mail.Read"],
        [false, true, "Calendars.Read"],
        [true, true, "Calendars.ReadWrite Calendars.Read.Shared"],
        [true, false, "Calendars.Read"],
        [true, true, null],
      ] as const
    ) {
      let saved = false;
      const paths: string[] = [];
      globalThis.fetch = async (input, init) => {
        const req = new Request(input, init);
        paths.push(new URL(req.url).hostname);
        return scope === null
          ? Response.json({
            error: "invalid_grant",
            error_description: "private diagnostics",
          }, { status: 400 })
          : Response.json({
            scope,
            access_token: "access",
            refresh_token: "replacement",
          });
      };
      const error = await assertRejects(
        () =>
          refreshGraph(
            "fixture",
            write,
            async () => {
              saved = true;
            },
            shared,
            mailbox,
          ),
        CalendarError,
      );
      assertEquals(error.reason, "access");
      assertEquals(error.message.includes("private diagnostics"), false);
      assertEquals(saved, false);
      assertEquals(paths, ["login.microsoftonline.com"]);
    }
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("Graph read-only delegate renewal, paged calendar view and mid-read revocation stay isolated", async () => {
  const original = globalThis.fetch;
  const seen: string[] = [];
  let revoke = false;
  const base =
    "https://graph.microsoft.com/v1.0/users/delegate%40example.invalid/";
  try {
    globalThis.fetch = async (input, init) => {
      const req = new Request(input, init);
      const u = new URL(req.url);
      if (u.hostname === "login.microsoftonline.com") {
        assertEquals(
          (await req.formData()).get("scope"),
          "offline_access Calendars.Read.Shared",
        );
        return Response.json({
          access_token: "fixture",
          scope: "openid https://graph.microsoft.com/Calendars.Read.Shared",
        });
      }
      assertEquals(req.method, "GET");
      assertEquals(req.headers.get("authorization"), "Bearer fixture");
      seen.push(u.pathname);
      if (req.url.startsWith(base + "calendar?")) {
        return Response.json({
          id: "external",
          name: "Shared",
          canEdit: false,
          owner: { address: mailbox },
        });
      }
      if (u.pathname === "/v1.0/me/calendars") {
        return Response.json({ value: [] });
      }
      assertEquals(u.pathname, new URL(base + "calendarView").pathname);
      if (u.searchParams.get("$skiptoken") && revoke) {
        return Response.json({
          error: { code: "ErrorAccessDenied", message: "private diagnostics" },
        }, { status: 403 });
      }
      const page = u.searchParams.has("$skiptoken") ? 2 : 1;
      return Response.json({
        value: [{
          id: "event" + page,
          type: "singleInstance",
          subject: "Synthetic",
          start: { dateTime: "2027-03-01T08:00:00" },
          end: { dateTime: "2027-03-01T09:00:00" },
          showAs: "busy",
          attendees: [],
        }],
        ...page === 1
          ? { "@odata.nextLink": base + "calendarView?$skiptoken=opaque" }
          : {},
      });
    };
    const provider = await refreshGraph(
      "fixture",
      false,
      async () => {},
      true,
      mailbox,
    );
    assertEquals((await provider.list()).map((c) => [c.id, c.writable]), [[
      target,
      false,
    ]]);
    assertEquals(
      (await provider.events(target, window)).map((e) => e.event_id),
      ["event1", "event2"],
    );
    revoke = true;
    const error = await assertRejects(
      () => provider.events(target, window),
      CalendarError,
    );
    assertEquals(error.reason, "access");
    assertEquals(error.message.includes("private diagnostics"), false);
    assertEquals(seen.length, 6);
  } finally {
    globalThis.fetch = original;
  }
});
