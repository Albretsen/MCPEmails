import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { decryptStoredToken, encryptForStorage } from "../storage-crypto.ts";
import { prepareOAuth } from "./oauth-writes.ts";
import { prepareCardDav } from "./carddav-writes.ts";
import {
  type Change,
  checkChange,
  submit,
  type Transport,
} from "./write-model.ts";
import { runContactWrite } from "./writes.ts";

const id = "00000000-0000-0000-0000-000000000001";
const currentEmail = "alice@example.org";
const after = { name: "Anne, Example", email: "anne@example.org" };
const update: Change = { action: "update", currentEmail, after };
const create: Change = { action: "create", after };
const remove: Change = { action: "delete", currentEmail };
const alice = {
  id: "a",
  "@odata.etag": 'W/"version"',
  displayName: "Alice",
  emailAddresses: [{ address: currentEmail }],
};
const google = {
  resourceName: "people/c123",
  names: [{ displayName: "Alice" }],
  metadata: { sources: [{ type: "CONTACT", id: "123", etag: "version" }] },
  emailAddresses: [{ value: currentEmail, type: "work" }],
};

Deno.test("write targets reject hidden controls, duplicate or multi-address matches, and incomplete scans", async () => {
  for (const name of ["\r\nEMAIL:attacker@example.org", "\u202eABC", "   "]) {
    assertThrows(() => checkChange({ ...create, after: { ...after, name } }));
  }
  for (
    const list of [
      [alice, alice],
      [{
        ...alice,
        emailAddresses: [...alice.emailAddresses, {
          address: "extra@example.org",
        }],
      }],
      [alice, { ...alice, emailAddresses: [{ address: after.email }] }],
      [],
    ]
  ) {
    await assertRejects(() =>
      prepareOAuth(
        "graph",
        "token",
        update,
        () => Promise.resolve(Response.json({ value: list })),
      )
    );
  }
  for (
    const next of [
      "https://hostile.invalid/contacts",
      "https://graph.microsoft.com/v1.0/me/contacts?$skip=1",
    ]
  ) {
    let calls = 0;
    await assertRejects(() =>
      prepareOAuth("graph", "token", create, (url) => {
        assertEquals(new URL(url).host, "graph.microsoft.com");
        calls++;
        return Promise.resolve(
          Response.json({ value: [], "@odata.nextLink": next }),
        );
      })
    );
    assertEquals(calls, next.includes("hostile") ? 1 : 5);
  }
});

Deno.test("personal OAuth books use provider IDs and versions, submitted only on apply", async () => {
  for (const provider of ["google", "graph"] as const) {
    for (const change of [create, update, remove]) {
      let writes = 0;
      const send: Transport = (url, init) => {
        const isGoogle = provider === "google";
        const headers = new Headers(init.headers);
        assertEquals(headers.get("authorization"), "Bearer access");
        assertEquals(init.redirect, "error");
        if (!init.method) {
          if (isGoogle) {
            assert(url.includes("sources=READ_SOURCE_TYPE_CONTACT"));
            if (url.includes("/people/c123?")) {
              return Promise.resolve(Response.json(google));
            }
          }
          return Promise.resolve(
            Response.json(
              isGoogle ? { connections: [google] } : { value: [alice] },
            ),
          );
        }
        writes++;
        assertEquals(
          init.method,
          change === create ? "POST" : change === remove ? "DELETE" : "PATCH",
        );
        if (change !== create) {
          assert(url.includes(isGoogle ? "/people/c123:" : "/me/contacts/a"));
          if (!isGoogle) {
            assertEquals(headers.get("if-match"), alice["@odata.etag"]);
          }
        }
        if (change === remove) assertEquals(init.body, undefined);
        else {
          const data = JSON.parse(String(init.body));
          if (isGoogle && change === update) {
            assertEquals(data.metadata, google.metadata);
            assertEquals(data.emailAddresses[0].type, "work");
            assert(url.endsWith("updatePersonFields=names,emailAddresses"));
          }
          assertEquals(
            isGoogle ? data.names[0].unstructuredName : data.displayName,
            after.name,
          );
        }
        return Promise.resolve(new Response(null, { status: 204 }));
      };
      const prepared = await prepareOAuth(provider, "access", change, send);
      assertEquals(writes, 0);
      await prepared.apply();
      assertEquals(writes, 1);
    }
  }
});

const credentials = {
  host: "cdav.migadu.com",
  user: "example@example.org",
  password: "fake",
  write: true,
};
const card = [
  "BEGIN:VCARD",
  "VERSION:3.0",
  "UID:123",
  "FN:Alice",
  "EMAIL;TYPE=work:" + currentEmail,
  "NOTE:Preserve",
  "END:VCARD",
  "",
].join("\r\n");
const xml = (data: string) =>
  new Response(
    '<multistatus xmlns="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav"><response>' +
      data + "</response></multistatus>",
    { status: 207 },
  );
function dav(
  apply: (url: string, init: RequestInit) => Response,
  version = '"one"',
  path = "/book/123.vcf",
): Transport {
  const response = (url: string, init: RequestInit) => {
    switch (new URL(url).pathname) {
      case "/":
        return xml(
          "<current-user-principal><href>/p</href></current-user-principal>",
        );
      case "/p":
        return xml(
          "<c:addressbook-home-set><href>/h</href></c:addressbook-home-set>",
        );
      case "/h":
        return xml(
          "<href>/book/</href><resourcetype><c:addressbook/></resourcetype>",
        );
      case "/book/":
        return xml(
          "<href>" + path + "</href><c:address-data>" + card +
            "</c:address-data>",
        );
      default:
        if (init.method === "GET") {
          return new Response(card, { headers: { etag: version } });
        }
        return apply(url, init);
    }
  };
  return (url, init) => Promise.resolve(response(url, init));
}

Deno.test("CardDAV preserves unrelated properties and conditions writes on version or absence", async () => {
  for (const change of [create, update, remove]) {
    let calls = 0;
    const prepared = await prepareCardDav(
      credentials,
      change,
      id,
      dav((url, init) => {
        calls++;
        assert(url.endsWith(change === create ? id + ".vcf" : "123.vcf"));
        assertEquals(init.method, change === remove ? "DELETE" : "PUT");
        const headers = new Headers(init.headers);
        assertEquals(
          change === create
            ? headers.get("if-none-match")
            : headers.get("if-match"),
          change === create ? "*" : '"one"',
        );
        if (change !== remove) {
          assert(String(init.body).includes("FN:Anne\\, Example"));
        }
        if (change === update) {
          assert(String(init.body).includes("NOTE:Preserve"));
          assert(String(init.body).includes("EMAIL;TYPE=work:" + after.email));
        }
        return new Response(null, { status: 204 });
      }),
    );
    assertEquals(calls, 0);
    await prepared.apply();
    assertEquals(calls, 1);
  }
  for (
    const [version, path] of [['W/"one"', "/book/123.vcf"], [
      '"one"',
      "/not-in-book/123.vcf",
    ]]
  ) {
    await assertRejects(() =>
      prepareCardDav(
        credentials,
        remove,
        id,
        dav(() => new Response(), version, path),
      )
    );
  }
  const stale = await prepareCardDav(
    credentials,
    update,
    id,
    dav(() => new Response(null, { status: 412 })),
  );
  await assertRejects(stale.apply, Error, "changed");
});

Deno.test("review approval is bound, single-use, independently reauthorized and rechecked immediately before applying", async () => {
  const original = globalThis.fetch;
  const oldKey = Deno.env.get("ENCRYPTION_KEY");
  Deno.env.set("ENCRYPTION_KEY", "41".repeat(32));
  try {
    const key = {
      id: "key",
      workspace_id: "workspace",
      created_by: "user",
      scopes: ["manage:contacts"],
    };
    const book = {
      id,
      provider: "carddav",
      writes: true,
      grant_revision: "first",
      secret: await encryptForStorage(JSON.stringify(credentials)),
    };
    const policy = {
      enabled: true,
      workspace_ids: null,
      contact_providers: ["carddav"],
      contact_writes: true,
    };
    let review: {
      id: string;
      connection_id: string;
      payload: string;
      approved: boolean;
      expires_at: string;
    } | undefined;
    let member = true, allowed = true;
    let version = '"one"', writes = 0;
    const audit: string[] = [];
    const db = {
      rpc: () => ({ data: allowed }),
      from: (table: string) => {
        let deleting = false;
        const query = {
          eq: () => query,
          match: () => query,
          in: () => query,
          is: () => query,
          gt: () => query,
          select: () => query,
          order: () => ({ data: book.writes ? [book] : [] }),
          delete: () => {
            deleting = true;
            return query;
          },
          insert: (values: NonNullable<typeof review> & { kind: string }) => {
            if (table === "workspace_audit_events") audit.push(values.kind);
            else {review = {
                ...values,
                approved: false,
                expires_at: new Date(Date.now() + 600000).toISOString(),
              };}
            return query;
          },
          abortSignal: () => ({ error: null }),
          single: () => ({ data: review }),
          maybeSingle: () => {
            if (table === "contact_rollout") return { data: policy };
            if (table === "workspace_members") {
              return { data: member ? { role: "member" } : null };
            }
            if (table === "api_keys") return { data: key };
            if (deleting && review?.approved) {
              const data = review;
              review = undefined;
              return { data };
            }
            return { data: null };
          },
        };
        return query;
      },
    } as unknown as Parameters<typeof runContactWrite>[0];
    let revoke = false;
    globalThis.fetch = ((url: string, init: RequestInit) => {
      if (revoke && init.method === "GET") member = false;
      return dav(() => {
        writes++;
        return new Response(null, { status: 204 });
      }, version)(url, init);
    }) as typeof fetch;
    const appUrl = "https://mcpemails.com";
    const propose = (origin = appUrl) =>
      runContactWrite(db, key, "contact_update", {
        connection_id: id,
        current_email: currentEmail,
        ...after,
      }, origin);
    const confirm = (review_id: string) =>
      runContactWrite(db, key, "contact_confirm", { review_id }, appUrl);
    await assertRejects(() =>
      runContactWrite(
        db,
        { ...key, scopes: [] },
        "address_book_list",
        {},
        appUrl,
      )
    );
    policy.contact_writes = false;
    await assertRejects(propose);
    policy.contact_writes = true;
    book.writes = false;
    await assertRejects(propose);
    book.writes = true;
    allowed = false;
    await assertRejects(propose);
    allowed = true;
    await assertRejects(() => propose("https://invalid.example"));
    const staging = await propose("https://staging.mcpemails.com");
    assertEquals(
      staging.review_url,
      "https://staging.mcpemails.com/dashboard/contacts?review=" +
        staging.review_id,
    );
    const pending = await propose();
    assertEquals(
      pending.review_url,
      appUrl + "/dashboard/contacts?review=" + pending.review_id,
    );
    assert(review);
    const payload = JSON.parse(await decryptStoredToken(review.payload));
    assertEquals(payload.after, after);
    assert(!review.payload.includes(currentEmail));
    await assertRejects(
      () => confirm(pending.review_id!),
      Error,
      "not approved",
    );
    review.approved = true;
    version = '"two"';
    await assertRejects(() => confirm(pending.review_id!), Error, "changed");
    for (
      const mode of ["swapped", "expired", "revision", "membership", "success"]
    ) {
      member = true;
      revoke = false;
      const { review_id } = await propose();
      assert(review && review_id);
      review.approved = true;
      if (mode === "swapped") {
        review.payload = await encryptForStorage(JSON.stringify(payload));
      }
      if (mode === "expired") review.expires_at = new Date(0).toISOString();
      if (mode === "revision") book.grant_revision = "second";
      revoke = mode === "membership";
      assertEquals(writes, 0);
      if (mode === "success") {
        const results = await Promise.allSettled([
          confirm(review_id),
          confirm(review_id),
        ]);
        assertEquals(results.filter((r) => r.status === "fulfilled").length, 1);
      } else await assertRejects(() => confirm(review_id));
    }
    assertEquals(writes, 1);
    assertEquals(audit, ["contact_updated"]);
  } finally {
    globalThis.fetch = original;
    if (oldKey) Deno.env.set("ENCRYPTION_KEY", oldKey);
    else Deno.env.delete("ENCRYPTION_KEY");
  }
});

Deno.test("Google delete fails closed when the individual resource is newer than the listing", async () => {
  let reads = 0;
  await assertRejects(
    () =>
      prepareOAuth("google", "token", remove, (_url, init) => {
        assertEquals(init.method, undefined);
        reads++;
        return Promise.resolve(Response.json(
          reads === 1 ? { connections: [google] } : {
            ...google,
            metadata: {
              sources: [{ ...google.metadata.sources[0], etag: "changed" }],
            },
          },
        ));
      }),
    Error,
    "changed",
  );
  assertEquals(reads, 2);
});

Deno.test("ambiguous responses never report a completed change or automatically retry", async () => {
  for (const status of [202, 206, 207, 401, 500, 0]) {
    let attempts = 0;
    await assertRejects(
      () =>
        submit(() => {
          attempts++;
          if (!status) {
            return Promise.reject(new Error("provider private text"));
          }
          return Promise.resolve(new Response(null, { status }));
        }),
      Error,
      "before retrying",
    );
    assertEquals(attempts, 1);
  }
});
