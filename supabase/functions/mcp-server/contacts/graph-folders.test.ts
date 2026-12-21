import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { readOAuthDirectory } from "./oauth-core.ts";
import { prepareOAuth } from "./oauth-writes.ts";
import { matches } from "./service.ts";
import { CalendarError } from "../calendar/request.ts";
const config = {
  endpoint: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  env: () => "fixture",
  markReadOnly: true,
};
const noop = async () => {};
const name = "Fixture Person";
const email = "nested@example.invalid";
Deno.test("Graph nested folder second page is searchable, read-only and excluded from default-book writes", async () => {
  let denied = false;
  const folder = "/v1.0/me/contactFolders";
  const child = folder + "/A%2FB%3D/contacts";
  const transport = async (input: string, init: RequestInit) => {
    if (input === config.endpoint) {
      assertEquals(
        (init.body as URLSearchParams).get("scope"),
        "offline_access Contacts.Read",
      );
      return Response.json({ access_token: "access", scope: "Contacts.Read" });
    }
    const url = new URL(input);
    assertEquals(url.origin, "https://graph.microsoft.com");
    assertEquals(
      new Headers(init.headers).get("authorization"),
      "Bearer access",
    );
    assertEquals(init.method ?? "GET", "GET");
    const path = url.pathname;
    if (path === folder) return Response.json({ value: [{ id: "root" }] });
    if (path === folder + "/root/childFolders") {
      return Response.json({ value: [{ id: "A/B=" }] });
    }
    const contact = (address: string) => ({
      displayName: name,
      emailAddresses: [{ address }],
    });
    if (path === folder + "/root/contacts") {
      return Response.json({ value: [contact("root@example.invalid")] });
    }
    if (path === child) {
      if (!url.searchParams.has("$skiptoken")) {
        return Response.json({
          value: [],
          "@odata.nextLink": url.origin + path + "?$skiptoken=opaque",
        });
      }
      if (denied) return new Response(null, { status: 403 });
      return Response.json({ value: [contact(email)] });
    }
    return Response.json({ value: [] });
  };
  const read = () =>
    readOAuthDirectory(
      "graph",
      { refresh: "fixture", folders: true },
      noop,
      transport,
      name,
      config,
    );
  assertEquals(await read(), {
    partial: false,
    rows: [{ name, email: "root@example.invalid", saved: false }, {
      name,
      email,
      saved: false,
    }],
  });
  await assertRejects(
    () =>
      prepareOAuth(
        "graph",
        "access",
        { action: "delete", currentEmail: email },
        transport,
      ),
    CalendarError,
    "No matching personal contact",
  );
  denied = true;
  const partial = await read();
  assertEquals(partial.partial, true);
  assertEquals(partial.rows.map((row) => row.email), ["root@example.invalid"]);
  assertEquals(
    matches([{ id: "book", ...partial }], name, 5, true, false).resolved_email,
    null,
  );
});
Deno.test("Graph revocation stops contact fanout and token rotation without leaking provider diagnostics", async () => {
  for (const status of [400, 401, 403]) {
    let saved = false;
    const paths: string[] = [];
    const err = await assertRejects(
      () =>
        readOAuthDirectory(
          "graph",
          { refresh: "fixture", folders: true, directory: true },
          async () => {
            saved = true;
          },
          async (url) => {
            paths.push(url);
            return Response.json({
              error: "invalid_grant",
              error_description: "private diagnostics",
            }, { status });
          },
          name,
          config,
        ),
      CalendarError,
    );
    assertEquals(err.reason, "access");
    assertEquals(err.message.includes("private diagnostics"), false);
    assertEquals(saved, false);
    assertEquals(paths, [config.endpoint]);
  }
});
