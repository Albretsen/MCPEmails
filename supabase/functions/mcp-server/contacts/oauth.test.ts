import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { readDirectory } from "./providers.ts";
import { matches } from "./service.ts";

const google = "https://www.googleapis.com/auth/";
const refresh = "refresh";
const noop = () => Promise.resolve();
const json = (body: unknown) => Promise.resolve(Response.json(body));
const query = "O'Neil & Lee";
const person = { name: query, email: "team@example.invalid" };

async function configured(run: () => Promise<void>) {
  const keys = [
    "OUTLOOK_CLIENT_ID",
    "OUTLOOK_CLIENT_SECRET",
    "GMAIL_CLIENT_ID",
    "GMAIL_CLIENT_SECRET",
  ];
  const previous = keys.map((k) => Deno.env.get(k));
  try {
    for (const key of keys) Deno.env.set(key, "test");
    await run();
  } finally {
    keys.forEach((key, i) =>
      previous[i] === undefined
        ? Deno.env.delete(key)
        : Deno.env.set(key, previous[i]!)
    );
  }
}

Deno.test("Google requests only opted-in sources and marks directory and Other Contacts as unsaved", () =>
  configured(async () => {
    const paths: string[] = [];
    const transport = (input: string, init: RequestInit) => {
      const url = new URL(input);
      if (init.method === "POST") {
        return json({
          access_token: "access",
          scope: [
            "contacts.readonly",
            "directory.readonly",
            "contacts.other.readonly",
          ].map((v) => google + v).join(" "),
        });
      }
      assertEquals(url.origin, "https://people.googleapis.com");
      assertEquals(init.redirect, "error");
      const q = url.searchParams;
      paths.push(url.pathname);
      const data = {
        names: [{ displayName: query }],
        emailAddresses: [{ value: person.email }],
      };
      if (url.pathname === "/v1/people/me/connections") {
        assertEquals(q.get("sources"), "READ_SOURCE_TYPE_CONTACT");
        assert(!q.has("query"));
        return json({});
      }
      assertEquals(q.get("readMask"), "names,emailAddresses");
      if (url.pathname === "/v1/otherContacts") {
        assert(!q.has("query"));
        return json({ otherContacts: [data] });
      }
      assertEquals(url.pathname, "/v1/people:searchDirectoryPeople");
      assertEquals(q.get("query"), query);
      assertEquals(q.getAll("sources"), [
        "DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE",
        "DIRECTORY_SOURCE_TYPE_DOMAIN_CONTACT",
      ]);
      if (!q.has("pageToken")) {
        return json({ nextPageToken: "safe&=token" });
      }
      assertEquals(q.get("pageToken"), "safe&=token");
      return json({ people: [data] });
    };
    await readDirectory("google", { refresh }, noop, transport, query);
    assertEquals(paths, ["/v1/people/me/connections"]);
    const result = await readDirectory(
      "google",
      { refresh, directory: true, other: true },
      noop,
      transport,
      query,
    );
    assertEquals(result, {
      partial: false,
      rows: [{ ...person, saved: false }, { ...person, saved: false }],
    });
    const resolved = matches(
      [{ id: "google", ...result }],
      query,
      5,
      true,
      false,
    );
    assertEquals(resolved.contacts.length, 1);
    assertEquals(resolved.resolved_email, null);
  }));

Deno.test("Graph reads nested folders once and filters organizational users by escaped prefix", () =>
  configured(async () => {
    const visited: string[] = [];
    const result = await readDirectory(
      "graph",
      { refresh, directory: true, folders: true, write: true },
      noop,
      (input, init) => {
        if (init.method === "POST") {
          const scope = (init.body as URLSearchParams).get("scope");
          assertEquals(
            scope,
            "offline_access Contacts.ReadWrite User.ReadBasic.All",
          );
          return json({ access_token: "access", scope });
        }
        const url = new URL(input);
        assertEquals(url.origin, "https://graph.microsoft.com");
        const path = url.pathname;
        visited.push(path);
        let value: unknown[] = [];
        if (path === "/v1.0/users") {
          assertEquals(
            url.searchParams.get("$filter"),
            "startswith(displayName,'O''Neil & Lee') or startswith(mail,'O''Neil & Lee')",
          );
          value = [{ displayName: query, mail: person.email }, {
            displayName: "No mailbox",
            mail: null,
          }];
        } else if (
          path === "/v1.0/me/contactFolders" ||
          path.endsWith("/child/childFolders")
        ) {
          value = [{ id: "root=" }];
        } else if (path.endsWith("/root%3D/childFolders")) {
          value = [{ id: "child" }];
        } else if (path.endsWith("/child/contacts")) {
          value = [{
            displayName: query,
            emailAddresses: [{ address: person.email }],
          }];
        }
        return json({ value });
      },
      query,
    );
    assertEquals(visited.length, 7);
    assertEquals(result, {
      partial: false,
      rows: [{ ...person, saved: false }, person],
    });
    assertEquals(
      matches([{ id: "graph", ...result }], query, 5, true, false)
        .resolved_email,
      person.email,
    );
  }));

Deno.test("OAuth sources fail closed on missing grants and isolate unsafe folder links", () =>
  configured(async () => {
    for (const provider of ["google", "graph"] as const) {
      let calls = 0;
      await assertRejects(() =>
        readDirectory(
          provider,
          { refresh, directory: true },
          noop,
          () => {
            calls++;
            return json({
              access_token: "access",
              scope: provider === "graph"
                ? "Contacts.Read"
                : google + "contacts.readonly",
            });
          },
          query,
        )
      );
      assertEquals(calls, 1);
    }
    for (
      const next of [
        "https://graph.microsoft.com/v1.0/me/messages",
        "https://blocked.invalid/",
      ]
    ) {
      const urls: string[] = [];
      const result = await readDirectory(
        "graph",
        { refresh, folders: true },
        noop,
        (url, init) => {
          if (init.method === "POST") {
            return json({ access_token: "access" });
          }
          urls.push(url);
          if (url.includes("/contactFolders?")) {
            return json({ value: [{ id: "book" }] });
          }
          if (url.includes("/book/contacts")) {
            return json({ value: [], "@odata.nextLink": next });
          }
          return json({ value: [] });
        },
      );
      assertEquals(result.partial, true);
      assertEquals(urls.length, 4);
      assert(!urls.includes(next));
    }
  }));

Deno.test("Folder fanout is bounded, directory failure blocks misleading exact resolution", () =>
  configured(async () => {
    let calls = 0;
    const result = await readDirectory(
      "graph",
      { refresh, folders: true, directory: true },
      noop,
      (url, init) => {
        calls++;
        if (init.method === "POST") {
          return json({ access_token: "access" });
        }
        if (url.includes("/contactFolders?")) {
          return json({
            value: Array.from({ length: 100 }, (_, i) => ({ id: String(i) })),
          });
        }
        if (url.includes("/users?")) {
          return Promise.resolve(new Response(null, { status: 403 }));
        }
        if (url.includes("/me/contacts?")) {
          return json({
            value: [{
              displayName: query,
              emailAddresses: [{ address: person.email }],
            }],
          });
        }
        return json({ value: [] });
      },
      query,
    );
    assertEquals(calls, 14);
    assertEquals(result, { partial: true, rows: [person] });
    assertEquals(
      matches([{ id: "graph", ...result }], query, 5, true, false)
        .resolved_email,
      null,
    );
  }));

Deno.test("Graph organizational contacts require independent opt-in and never auto-resolve", () =>
  configured(async () => {
    const paths: string[] = [];
    const result = await readDirectory(
      "graph",
      { refresh, orgContacts: true },
      noop,
      (url, init) => {
        if (init.method === "POST") {
          const scope = (init.body as URLSearchParams).get("scope");
          assertEquals(
            scope,
            "offline_access Contacts.Read OrgContact.Read.All",
          );
          return json({ access_token: "access", scope });
        }
        const { pathname, searchParams } = new URL(url);
        paths.push(pathname);
        if (pathname === "/v1.0/contacts") {
          assertEquals(searchParams.get("$select"), "displayName,mail");
          assert(searchParams.has("$filter"));
          return json({
            value: [{ displayName: query, mail: person.email }],
          });
        }
        return json({ value: [] });
      },
      query,
    );
    assertEquals(paths.sort(), ["/v1.0/contacts", "/v1.0/me/contacts"]);
    assertEquals(result, {
      partial: false,
      rows: [{ ...person, saved: false }],
    });
    assertEquals(
      matches([{ id: "graph", ...result }], query, 5, true, false)
        .resolved_email,
      null,
    );
  }));
