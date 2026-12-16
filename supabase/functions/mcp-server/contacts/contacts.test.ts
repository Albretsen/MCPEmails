import {
  assert,
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { contactCall, contactListing, matches } from "./service.ts";
import { readDirectory } from "./providers.ts";
import { encryptForStorage } from "../storage-crypto.ts";

const key = {
  id: "a",
  workspace_id: "w",
  created_by: "u",
  scopes: [] as string[],
  inbox_ids: null as string[] | null,
};
const id = "00000000-0000-0000-a000-000000000001";
const person = { name: "Alice Smith", email: "alice@example.org" };
const source = { id, rows: [person], partial: false };
const secret = {
  host: "cdav.migadu.com",
  user: "alice@example.org",
  password: "test",
};
const noop = async () => {};
const xml = (props: string) =>
  new Response(
    '<multistatus xmlns="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav"><response><propstat><prop>' +
      props + "</prop></propstat></response></multistatus>",
    { status: 207 },
  );
const principal =
  "<current-user-principal><href>/principal</href></current-user-principal>";
function dav(url: string, init: RequestInit) {
  assertEquals(init.redirect, init.method === "PROPFIND" ? "manual" : "error");
  assertEquals(new URL(url).host, secret.host);
  if (url.endsWith("/principal")) {
    return xml(
      "<c:addressbook-home-set><href>/home</href></c:addressbook-home-set>",
    );
  }
  if (url.endsWith("/home")) {
    return xml(
      "<href>/book</href><resourcetype><c:addressbook/></resourcetype>",
    );
  }
  if (url.endsWith("/book")) {
    assertEquals(init.method, "REPORT");
    assert(!String(init.body).includes("alice"));
    return xml(
      "<c:address-data>BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Alice Smith\r\nEMAIL:alice@example.org\r\nEND:VCARD</c:address-data>",
    );
  }
  assertEquals(init.method, "PROPFIND");
  return xml(principal);
}

Deno.test("address books: deduplicate, prefer exact matches, never resolve ambiguous, partial, or mail-only hits", () => {
  const merge = {
    ...source,
    id: "other",
    rows: [{ ...person, email: "ALICE@example.org" }],
  };
  const query = " Alice   Smith ";
  const result = matches([source, merge], query, 1, true, false);
  assertEquals(result.contacts[0].source_ids, [id, "other"]);
  assertEquals(result.resolved_email, person.email);
  for (
    const sources of [
      [source, { ...merge, rows: [{ ...person, email: "other@example.org" }] }],
      [{ ...source, id: "correspondents" }],
      [{ ...source, partial: true }],
    ]
  ) {
    assertEquals(matches(sources, query, 1, true, false).resolved_email, null);
  }
  assertEquals(matches([source], "Ali", 1, true, false).resolved_email, null);
  assertEquals(matches([source], query, 1, true, true).resolved_email, null);
});

Deno.test("address books: CardDAV discovery only accepts approved hosts and same-origin XML", async () => {
  assertEquals(
    await readDirectory("carddav", secret, noop, async (u, i) => dav(u, i)),
    { rows: [person], partial: false },
  );
  let calls = 0;
  await assertRejects(async () =>
    await readDirectory(
      "carddav",
      { ...secret, host: "other.example.org" },
      noop,
      async () => {
        calls++;
        return xml(principal);
      },
    )
  );
  assertEquals(calls, 0);
  await assertRejects(async () =>
    await readDirectory("carddav", secret, noop, async () => {
      calls++;
      return xml(principal.replace("/principal", "https://other.example.org/"));
    })
  );
  assertEquals(calls, 1);
  await assertRejects(async () =>
    await readDirectory(
      "carddav",
      secret,
      noop,
      async () => new Response("<!DOCTYPE test><multistatus/>"),
    )
  );
});

async function withEnv(names: string[], run: () => Promise<void>) {
  const old = names.map((k) => Deno.env.get(k));
  try {
    for (const k of names) Deno.env.set(k, "a".repeat(64));
    await run();
  } finally {
    names.forEach((k, i) =>
      old[i] === undefined ? Deno.env.delete(k) : Deno.env.set(k, old[i]!)
    );
  }
}
Deno.test("address books: People and Graph token rotation, page bounds and hostile pagination", async () => {
  await withEnv([
    "GMAIL_CLIENT_ID",
    "GMAIL_CLIENT_SECRET",
    "OUTLOOK_CLIENT_ID",
    "OUTLOOK_CLIENT_SECRET",
  ], async () => {
    for (const provider of ["google", "graph"] as const) {
      let pages = 0, saved = "";
      const google = provider === "google";
      const response = await readDirectory(
        provider,
        { refresh: "fixture" },
        async (token) => {
          saved = token;
        },
        async (url, init) => {
          assertEquals(init.redirect, "error");
          if (init.method === "POST") {
            return Response.json({
              refresh_token: "new",
              access_token: "access",
              scope: google
                ? "https://www.googleapis.com/auth/contacts.readonly"
                : "Contacts.Read",
            });
          }
          assertEquals(
            new Headers(init.headers).get("authorization"),
            "Bearer access",
          );
          pages++;
          const u = new URL(url);
          assertEquals(
            u.hostname,
            google ? "people.googleapis.com" : "graph.microsoft.com",
          );
          if (google && pages > 1) {
            assertEquals(u.searchParams.get("pageToken"), "a&b");
          }
          return Response.json(
            google
              ? {
                connections: [{
                  names: [{ displayName: person.name }],
                  emailAddresses: [{ value: person.email }],
                }],
                nextPageToken: "a&b",
              }
              : {
                value: [{
                  displayName: person.name,
                  emailAddresses: [{ address: person.email }],
                }],
                "@odata.nextLink": url,
              },
          );
        },
      );
      assertEquals(response.rows[0], person);
      assertEquals(response.partial, true);
      assertEquals(pages, 5);
      assertEquals(saved, "new");
    }
    let calls = 0;
    await assertRejects(() =>
      readDirectory(
        "graph",
        { refresh: "token" },
        noop,
        async () =>
          Response.json(
            ++calls === 1
              ? { access_token: "access" }
              : { value: [], "@odata.nextLink": "https://other.example.org/" },
          ),
      )
    );
    assertEquals(calls, 2);
  });
});

Deno.test("address books: scoped grants, current membership, explicit authorized mailbox enrichment only", async () => {
  await withEnv(["ENCRYPTION_KEY"], async () => {
    const token = await encryptForStorage(JSON.stringify(secret));
    let role = "member", granted = true, reads = 0, enabled = true;
    const db = {
      from(table: string) {
        return {
          select() {
            return this;
          },
          match(filter: Record<string, string>) {
            assertEquals(filter.user_id, key.created_by);
            assertEquals(filter.workspace_id, key.workspace_id);
            if (table === "address_book_connections") {
              assertEquals(filter.api_key_id, key.id);
            }
            return this;
          },
          eq() {
            return this;
          },
          in(field: string, providers: string[]) {
            assertEquals(field, "provider");
            assertEquals(providers, ["carddav"]);
            return this;
          },
          maybeSingle: () => ({
            data: table === "contact_rollout"
              ? { enabled, workspace_ids: null, contact_providers: ["carddav"] }
              : { role },
          }),
          order() {
            return this;
          },
          limit: () => ({
            data: granted
              ? [{ id, provider: "carddav", secret: token, label: "Personal" }]
              : [],
          }),
        };
      },
    } as unknown as Parameters<typeof contactCall>[0];
    assertEquals((await contactListing(db, key)).length, 2);
    const previous = globalThis.fetch;
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) =>
      dav(String(url), init!)) as typeof fetch;
    const run = (scopes: string[], inbox_id?: string) =>
      contactCall(
        db,
        { ...key, scopes },
        "address_book_search",
        {
          query: "Alice",
          inbox_id,
        },
        "https://mcpemails.com",
        async (args) => {
          assertEquals(args.inbox_id, id);
          reads++;
          return {
            result: {
              structuredContent: {
                contacts: [{
                  email_address: "a@example.org",
                  display_name: "Alice",
                }],
              },
            },
          };
        },
      );
    try {
      assertEquals((await run([], id)).logStatus, "error");
      assertEquals((await run(["read:email"], "all")).logStatus, "error");
      assertEquals((await run([])).logStatus, "success");
      for (const ids of [[], ["00000000-0000-0000-a000-000000000002"]]) {
        key.inbox_ids = ids;
        for (const scope of ["read:email", "manage:contacts"]) {
          assertEquals((await run([scope], id)).logStatus, "error");
        }
        assertEquals((await run([])).logStatus, "success");
      }
      assertEquals(reads, 0);
      key.inbox_ids = [id];
      for (const scope of ["read:email", "manage:contacts"]) {
        const result = await run([scope], id);
        assertEquals(
          JSON.parse(result.result.content[0].text).contacts.length,
          2,
        );
      }
      assertEquals(reads, 2);
      enabled = false;
      assertEquals(await contactListing(db, key), []);
      assertEquals((await run(["read:email"], id)).logStatus, "error");
      enabled = true;
      role = "viewer";
      assertEquals(await contactListing(db, key), []);
      assertEquals((await run(["read:email"], id)).logStatus, "error");
      granted = false;
      role = "owner";
      assertEquals((await run(["manage:contacts"], id)).logStatus, "error");
      assertEquals(reads, 2);
    } finally {
      globalThis.fetch = previous;
    }
  });
});

Deno.test("address books: display names cannot redirect exact addresses or hide duplicate names", () => {
  const spoof = (name: string) => ({
    ...source,
    id: "other",
    rows: [{ name, email: "other@example.org" }],
  });
  const forgedAddress = spoof(person.email);
  assertEquals(
    matches([forgedAddress], person.email, 1, true, false).resolved_email,
    null,
  );
  assertEquals(
    matches([source, forgedAddress], person.email, 1, true, false)
      .resolved_email,
    person.email,
  );
  const invisible = spoof("A\u200blice Smith");
  for (const records of [[invisible], [source, invisible]]) {
    const result = matches(records, person.name, 1, true, false);
    assertEquals(result.resolved_email, null);
    assertEquals(result.requires_selection, true);
    assertEquals(result.contacts[0].display_name, person.name);
  }
});
