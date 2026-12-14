import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  davRoot,
  davUrl,
  pinnedDav,
  readDavResponse,
  sendDav,
} from "./dav-transport.ts";
import { dav } from "./dav.ts";
import { CalendarError } from "./model.ts";

const apple = davRoot("caldav.icloud.com").root;
const shard = "https://p12-caldav.icloud.com";
const custom = davRoot("calendar.example.org", "/cloud/remote.php/dav/").root;
const discover = { method: "PROPFIND" };

Deno.test("DAV endpoint policy keeps custom services on their origin and only iCloud on its own shards", async () => {
  assertEquals(
    custom.href,
    "https://calendar.example.org/cloud/remote.php/dav/",
  );
  assertEquals(davRoot("calendar.example.org", "/").builtIn, false);
  assertEquals(
    davRoot("calendar.zoho.eu").root.pathname,
    "/.well-known/caldav",
  );
  assertEquals(davRoot("calendar.zoho.com.au").builtIn, true);
  assertEquals(davUrl(shard + "/group/", apple, apple).origin, shard);
  for (
    const url of [
      "http://p1-caldav.icloud.com/",
      "https://p12-caldav.icloud.com.attacker.example/",
      "https://other.icloud.com/",
      "https://p1-caldav.icloud.com:8000/",
      "//user@caldav.icloud.com/",
      "/?q=1",
      "/%2fother",
      "/%0d%0a",
    ]
  ) {
    assertThrows(() => davUrl(url, apple, apple), CalendarError);
  }
  for (const address of ["127.0.0.1", "169.254.169.254", "[::1]"]) {
    await assertRejects(
      () => pinnedDav(new URL("https://" + address + "/"), discover),
      CalendarError,
    );
  }
  let sends = 0;
  for (
    const redirect of [
      shard,
      "http://calendar.example.org",
      "https://untrusted.example",
    ]
  ) {
    await assertRejects(() =>
      sendDav(custom, custom, discover, () => {
        sends++;
        return Promise.resolve(Response.redirect(redirect, 307));
      }), CalendarError);
  }
  assertEquals(sends, 3);
  await assertRejects(
    () =>
      sendDav(custom, custom, { method: "PUT" }, () => {
        sends++;
        return Promise.resolve(Response.redirect(custom.href, 308));
      }),
    CalendarError,
    "redirect",
  );
  assertEquals(sends, 4);
});

Deno.test("Discovery follows bounded relative redirects while retaining PROPFIND and selecting the final base URL", async () => {
  const first = new URL("/.well-known/caldav", custom);
  const sent: string[] = [];
  const { dest } = await sendDav(custom, first, discover, (url, init) => {
    assertEquals(init.method, "PROPFIND");
    assertEquals(init.redirect, "manual");
    sent.push(url.pathname);
    return Promise.resolve(
      sent.length === 1
        ? new Response(null, {
          status: 301,
          headers: { location: "/cloud/remote.php/dav/" },
        })
        : new Response(null, { status: 207 }),
    );
  });
  assertEquals(dest.href, custom.href);
  assertEquals(sent, [first.pathname, custom.pathname]);
  await assertRejects(
    () =>
      sendDav(
        custom,
        custom,
        discover,
        () => Promise.resolve(Response.redirect(custom.href, 302)),
      ),
    CalendarError,
    "Too many",
  );
});

Deno.test("iCloud discovery binds subsequent reads and conditional writes to its account shard", async () => {
  const original = globalThis.fetch;
  const sent: string[] = [];
  const resource = "/42/calendars/home/";
  const xml = (content: string) =>
    new Response(
      '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
        content + "</d:multistatus>",
      { status: 207 },
    );
  const item = (path: string, prop: string) =>
    xml(
      "<d:response><d:href>" + path + "</d:href><d:propstat><d:prop>" + prop +
        "</d:prop></d:propstat></d:response>",
    );
  try {
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      sent.push(req.url);
      assertEquals(req.redirect, "manual");
      assert(req.headers.get("authorization")?.startsWith("Basic "));
      switch (sent.length) {
        case 1:
          return item(
            "/",
            "<d:current-user-principal><d:href>/42/principal/</d:href></d:current-user-principal>",
          );
        case 2:
          return item(
            "/42/principal/",
            "<c:calendar-home-set><d:href>" + shard +
              "/42/calendars/</d:href></c:calendar-home-set>",
          );
        case 3:
          return item(
            resource,
            "<d:resourcetype><c:calendar/></d:resourcetype><d:displayname>Home</d:displayname>",
          );
        case 4:
          assertEquals(req.method, "REPORT");
          return xml("");
        case 5:
          assertEquals(req.method, "PUT");
          assertEquals(req.headers.get("if-none-match"), "*");
          assert((await req.text()).includes("SUMMARY:Test"));
          return new Response(null, { status: 201 });
        default:
          throw new Error("Unexpected request");
      }
    };
    const provider = dav("caldav.icloud.com", "user@example.com", "test");
    assertEquals(await provider.list(), [{
      id: resource,
      name: "Home",
      writable: true,
    }]);
    const args = {
      calendar_id: resource,
      title: "Test",
      start: "2027-01-01T12:00:00Z",
      end: "2027-01-01T12:30:00Z",
    };
    await provider.events(resource, args);
    await provider.write(resource, "create", args);
    assertEquals(sent.slice(0, 4), [
      apple.href,
      apple.origin + "/42/principal/",
      shard + "/42/calendars/",
      shard + resource,
    ]);
    assert(sent[4].startsWith(shard + resource) && sent[4].endsWith(".ics"));
  } finally {
    globalThis.fetch = original;
  }
});

function read(wire: string, step = 3) {
  const bytes = new TextEncoder().encode(wire);
  let pos = 0;
  return readDavResponse({
    read(buffer) {
      const length = Math.min(step, bytes.length - pos, buffer.length);
      buffer.set(bytes.subarray(pos, pos + length));
      pos += length;
      return Promise.resolve(length || null);
    },
  });
}
Deno.test("Pinned DAV reads fragmented byte-counted, chunked, empty and close-delimited responses", async () => {
  const head = "HTTP/1.1 207 Multi-Status\r\n";
  for (const step of [1, 7, 10000]) {
    assertEquals(
      await (await read(head + "Content-Length: 4\r\n\r\ncøt", step)).text(),
      "cøt",
    );
    assertEquals(
      await (await read(
        head +
          "Transfer-Encoding: chunked\r\n\r\n2\r\nab\r\n3;foo=bar\r\ncde\r\n0\r\nExample: trailer\r\n\r\n",
        step,
      )).text(),
      "abcde",
    );
    assertEquals(
      await (await read(head + "\r\ncontent", step)).text(),
      "content",
    );
    assertEquals(
      (await read('HTTP/1.1 204 No Content\r\nETag: "value"\r\n\r\n', step))
        .headers.get("etag"),
      '"value"',
    );
  }
});
Deno.test("Pinned DAV refuses malformed, conflicting, truncated and oversized response framing", async () => {
  for (
    const body of [
      "Content-Length: 3000001\r\n\r\n",
      "Content-Length: 6\r\n\r\nhello",
      "Content-Length: 2\r\nContent-Length: 2\r\n\r\nhi",
      "Transfer-Encoding: chunked\r\nContent-Length: 2\r\n\r\nhi",
      "Transfer-Encoding: chunked\r\n\r\n4\r\nabc",
      "Transfer-Encoding: chunked\r\n\r\nNaN\r\n",
      "Content-Encoding: gzip\r\n\r\nabc",
    ]
  ) {
    await assertRejects(
      () => read("HTTP/1.1 200 OK\r\n" + body),
      CalendarError,
    );
  }
});

Deno.test("DAV separates login names from scheduling addresses on create", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      assertEquals(
        req.headers.get("authorization"),
        "Basic " + btoa("login:test"),
      );
      assert((await req.text()).includes("ORGANIZER:mailto:user@example.com"));
      return new Response(null, { status: 201 });
    };
    const provider = dav(
      "calendar.zoho.eu",
      "login",
      "test",
      "/.well-known/caldav",
      "user@example.com",
    );
    await provider.write("/calendar/", "create", {
      calendar_id: "/calendar/",
      attendees: ["guest@example.org"],
    });
    assertThrows(
      () => dav("calendar.example.org", "login", "test", "/remote.php/dav/"),
      CalendarError,
    );
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("Zoho EU skips only an empty successful REPORT collection row", async () => {
  const original = globalThis.fetch;
  const cal = "/calendars/test/";
  const args = {
    calendar_id: cal,
    start: "2027-04-07T08:00:00Z",
    end: "2027-04-07T08:30:00Z",
    time_zone: "Europe/Oslo",
  };
  const empty = "<d:response><d:href>" + cal +
    "</d:href><d:propstat><d:prop/><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>";
  const event = empty.replace(cal, cal + "one.ics").replace(
    "<d:prop/>",
    "<d:prop><c:calendar-data>" + [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:fixture",
      "DTSTART:20270407T080000Z",
      "DTEND:20270407T083000Z",
      "SUMMARY:Fixture",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n") + "</c:calendar-data></d:prop>",
  );
  const query = (rows: string, host = "calendar.zoho.eu") => {
    globalThis.fetch = (_url, init) => {
      assertEquals(init?.method, "REPORT");
      return Promise.resolve(
        new Response(
          '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
            rows + "</d:multistatus>",
          { status: 207 },
        ),
      );
    };
    return dav(host, "user@example.com", "test").events(cal, args);
  };
  try {
    assertEquals(await query(empty), []);
    assertEquals(
      await query(empty.replace(cal, "https://calendar.zoho.eu" + cal)),
      [],
    );
    assertEquals((await query(empty + event)).map((x) => x.title), ["Fixture"]);
    for (
      const bad of [
        empty.replace(cal, cal + "one.ics"),
        empty.replace(cal, "/other/"),
        empty.replace("200 OK", "404 Not Found"),
        empty.replace("200 OK", "2000"),
        empty.replace("<d:prop/>", "<d:prop><d:getetag/></d:prop>"),
        empty.replace("<d:prop/>", "<d:prop/><d:error/>"),
        empty.replace("<d:prop/>", "<c:prop/>"),
        empty.replace("<d:propstat>", "<d:error/><d:propstat>"),
      ]
    ) {
      await assertRejects(
        () => query(event + bad),
        CalendarError,
        "Incomplete CalDAV response",
      );
    }
    await assertRejects(
      () => query(empty, "calendar.zoho.com"),
      CalendarError,
      "Incomplete CalDAV response",
    );
    await assertRejects(
      () => query(empty, "caldav.fastmail.com"),
      CalendarError,
      "Incomplete CalDAV response",
    );
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("Zoho EU reads bounded etag-only rows and fails closed on malformed, stale or out-of-window resources", async () => {
  const original = globalThis.fetch;
  const cal = "/calendars/test/";
  const args = {
    calendar_id: cal,
    start: "2027-04-07T08:00:00Z",
    end: "2027-04-07T08:30:00Z",
    time_zone: "Europe/Oslo",
  };
  const tag = "1812123456789";
  const member = "<d:response><d:href>" + cal +
    "one.ics</d:href><d:propstat><d:prop><d:getetag>" + tag +
    "</d:getetag></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>";
  const fixture = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "BEGIN:VEVENT",
    "UID:one",
    "DTSTART:20270407T075000Z",
    "DTEND:20270407T081000Z",
    "SUMMARY:Fixture",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  let gets = 0;
  const query = (
    rows: string,
    version = tag,
    body = fixture,
    host = "calendar.zoho.eu",
  ) => {
    globalThis.fetch = (url, init) => {
      if (init?.method === "GET") {
        gets++;
        assertEquals(String(url), "https://calendar.zoho.eu" + cal + "one.ics");
        return Promise.resolve(
          new Response(body, { headers: { etag: version } }),
        );
      }
      assertEquals(init?.method, "REPORT");
      return Promise.resolve(
        new Response(
          '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
            rows + "</d:multistatus>",
          { status: 207 },
        ),
      );
    };
    return dav(host, "user@example.com", "test").events(cal, args);
  };
  try {
    for (
      const bad of [
        member.replace(tag, "*"),
        member.replace(tag, 'W/"version"'),
        member.replace("200 OK", "404 Not Found"),
        member.replace("</d:prop>", "<d:error/></d:prop>"),
        member.replace("one.ics", "../else.ics"),
        member.replace("one.ics", "nested/one.ics"),
        member.replace("one.ics", "%2E%2E%2Fother.ics"),
        member.replace(cal, "/other/"),
        member.replace(cal, "https://other.example.com/"),
        member + member,
        Array.from(
          { length: 25 },
          (_, i) => member.replace("one.ics", i + ".ics"),
        ).join(""),
      ]
    ) await assertRejects(() => query(bad), CalendarError);
    await assertRejects(
      () => query(member + member.replace(tag, "*")),
      CalendarError,
    );
    await assertRejects(
      () => query(member, tag, fixture, "caldav.fastmail.com"),
      CalendarError,
    );
    assertEquals(gets, 0);
    assertEquals((await query(member)).map((x) => x.title), ["Fixture"]);
    assertEquals(gets, 1);
    await assertRejects(() => query(member, "123"), CalendarError, "changed");
    await assertRejects(
      () =>
        query(
          member,
          tag,
          fixture.replace("SUMMARY:", "RRULE:FREQ=DAILY\r\nSUMMARY:"),
        ),
      CalendarError,
      "recurrence",
    );
    await assertRejects(
      () => query(member, tag, fixture.replace("081000Z", "080000Z")),
      CalendarError,
      "Incomplete",
    );
    await assertRejects(
      () => query(member, tag, fixture.replaceAll("20270407", "20270408")),
      CalendarError,
      "Incomplete",
    );
  } finally {
    globalThis.fetch = original;
  }
});

Deno.test("Zoho EU creates at UID.ics and binds edits to a single matching provider version", async () => {
  const original = globalThis.fetch;
  const cal = "/work/";
  const args = {
    calendar_id: cal,
    start: "2027-04-07T08:00:00Z",
    end: "2027-04-07T08:30:00Z",
    title: "Test",
  };
  let saved = "", id = "", updates = 0, version = "1812123456789";
  try {
    globalThis.fetch = async (url, init) => {
      const req = new Request(url, init);
      if (req.method === "GET") {
        assertEquals(new URL(req.url).pathname, id);
        return new Response(saved, { headers: { etag: version } });
      }
      assertEquals(req.method, "PUT");
      if (!saved) {
        saved = await req.text();
        const uid = saved.match(/UID:([0-9a-f-]+)/i)![1];
        id = cal + uid + ".ics";
        assertEquals(new URL(req.url).pathname, id);
        assertEquals(req.headers.get("if-none-match"), "*");
        return new Response(null, { status: 201 });
      }
      updates++;
      assertEquals(req.headers.get("if-match"), "1812123456789");
      return new Response(null, { status: 409 });
    };
    const provider = dav("calendar.zoho.eu", "user@example.com", "test");
    const created = await provider.write(cal, "create", args);
    assertEquals((created as { event_id: string }).event_id, id);
    const before = await provider.get(cal, id);
    const edit = () =>
      provider.write(cal, "update", {
        calendar_id: cal,
        event_id: id,
        title: "Edited",
      }, before);
    await assertRejects(edit, CalendarError, "conflict");
    version = "1812123456790";
    await assertRejects(edit, CalendarError, "changed");
    version = "*";
    await assertRejects(edit, CalendarError, "invalid");
    assertEquals(updates, 1);
  } finally {
    globalThis.fetch = original;
  }
});
