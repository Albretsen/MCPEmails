import { classifyReadError } from "./search-audit.ts";
import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { cardDav, openCardDav } from "./carddav.ts";
import { hosts } from "./carddav-shared.ts";

const login = {
  host: "contacts.icloud.com",
  user: "a@example.org",
  password: "fixture",
};
const xml = (...rows: string[]) =>
  new Response(
    '<multistatus xmlns="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav">' +
      rows.map((row) => "<response>" + row + "</response>").join("") +
      "</multistatus>",
    { status: 207 },
  );
const person =
  "<c:address-data>BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Ana\r\nitem1.EMAIL;type=INTERNET:ana@example.org\r\nEND:VCARD</c:address-data>";
const principal =
  "<current-user-principal><href>/principal/</href></current-user-principal>";
const home = (href: string) =>
  "<c:addressbook-home-set><href>" + href + "</href></c:addressbook-home-set>";
const book = (href: string) =>
  "<href>" + href + "</href><resourcetype><c:addressbook/></resourcetype>";
const redirect = (location: string) =>
  new Response(null, { status: 301, headers: { location } });

Deno.test("CardDAV presets handle bounded discovery redirects, relative hrefs, iCloud shards and grouped Apple email fields", async () => {
  for (const host of hosts) {
    const shard = host === login.host ? "p42-contacts.icloud.com" : host;
    const seen: string[] = [];
    const data = await cardDav({ ...login, host }, async (url, init) => {
      const dest = new URL(url);
      assertEquals(
        new Headers(init.headers).get("authorization"),
        "Basic " + btoa("a@example.org:fixture"),
      );
      assertEquals(dest.host, seen.length < 3 ? host : shard);
      seen.push(dest.pathname);
      switch (seen.length) {
        case 1:
          return redirect("/base/");
        case 2:
          return xml(principal);
        case 3:
          return xml(home("https://" + shard + "/books/"));
        case 4:
          return xml(book("personal/"));
        default:
          assertEquals(init.method, "REPORT");
          assertEquals(init.redirect, "error");
          return xml(person);
      }
    });
    assertEquals(seen.slice(1), [
      "/base/",
      "/principal/",
      "/books/",
      "/books/personal/",
    ]);
    assertEquals(data, {
      rows: [{ name: "Ana", email: "ana@example.org" }],
      partial: false,
    });
  }
});

Deno.test("CardDAV rejects untrusted redirects, XML entities and oversized responses before replaying authorization", async () => {
  for (
    const target of [
      "https://p01-contacts.icloud.com.evil.example/",
      "https://p01-caldav.icloud.com",
      "https://evil.example",
      "//other.example",
      "http://contacts.icloud.com/",
      "https://x@contacts.icloud.com/",
      "/%2f",
      "/x?q=1",
    ]
  ) {
    let calls = 0;
    await assertRejects(() =>
      openCardDav(login, async () => {
        calls++;
        return redirect(target);
      })
    );
    assertEquals(calls, 1);
  }
  let calls = 0;
  await assertRejects(() =>
    openCardDav(login, async () => {
      calls++;
      return redirect("/loop");
    })
  );
  assertEquals(calls, 4);
  for (
    const body of ["<!DOCTYPE unsafe><multistatus/>", " ".repeat(3_000_001)]
  ) {
    await assertRejects(() =>
      openCardDav(login, async () => new Response(body, { status: 207 }))
    );
  }
  await assertRejects(() =>
    openCardDav(
      { ...login, host: "carddav.aol.com" },
      async () => redirect("https://p01-contacts.icloud.com/"),
    )
  );
});

Deno.test("CardDAV keeps valid rows but flags missing books and failed REPORTs as partial, blocks unsafe writes", async () => {
  let calls = 0;
  const mock = async (url: string) => {
    calls++;
    if (url.endsWith("/principal/")) return xml(home("/home/"));
    if (url.endsWith("/home/")) {
      return xml(...Array.from({ length: 6 }, (_, i) => book("/b" + i + "/")));
    }
    if (url.endsWith("/b0/")) return xml(person);
    if (/\/b\d\/$/.test(url)) return redirect("/redirect/");
    return xml(principal);
  };
  assertEquals(await cardDav(login, mock), {
    rows: [{ name: "Ana", email: "ana@example.org" }],
    partial: true,
  });
  assertEquals(calls, 8);
  const client = await openCardDav(login, mock);
  const before = calls;
  await assertRejects(() =>
    client.send(new URL("https://other.example/"), { method: "PUT" })
  );
  assertEquals(calls, before);
});

Deno.test("CardDAV separates authorization, throttling, timeout and REPORT errors", async () => {
  for (
    const [status, code] of [[401, "dav_auth"], [429, "dav_limit"], [
      500,
      "dav_report",
    ], [0, "timeout"]] as const
  ) {
    const responses = [xml(principal), xml(home("/home/")), xml(book("/b/"))];
    const error = await assertRejects(() =>
      cardDav(login, async () => {
        const next = responses.shift();
        if (next) return next;
        if (!status) throw new DOMException("private", "TimeoutError");
        return new Response("private", { status });
      })
    );
    assertEquals(classifyReadError(error), code);
  }
});
