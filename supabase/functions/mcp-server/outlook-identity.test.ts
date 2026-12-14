import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "jsr:@std/assert@1";
import {
  bindMailbox,
  mailboxAddress,
  mailboxPath,
  outlookCredential,
  sharedGrant,
} from "./outlook-identity.ts";
import {
  GRAPH_BASE,
  graphCreateDraft,
  graphFetch,
  graphJson,
  graphPrepareResponseDraft,
  graphSendDraft,
  outlookAccessTokenForGraph,
  resetOutlookTokenStateForTests,
} from "./outlook-graph.ts";

const delegation = {
  target: "team@example.com",
  principal: "staff@example.com",
};
const bound = bindMailbox("same", delegation);
const root = GRAPH_BASE + "/users/team%40example.com";
type Call = { url: string; method: string; body: string; auth: string | null };
async function fixture(
  run: (calls: Call[]) => Promise<void>,
  respond: (call: Call) => Response = () => Response.json({ id: "draft", from: { emailAddress: { address: delegation.target } } }),
) {
  const before = globalThis.fetch;
  const calls: Call[] = [];
  resetOutlookTokenStateForTests();
  try {
    globalThis.fetch = (input, init) => {
      const call = {
        url: String(input),
        method: init?.method ?? "GET",
        body: String(init?.body),
        auth: new Headers(init?.headers).get("Authorization"),
      };
      calls.push(call);
      return Promise.resolve(respond(call));
    };
    await run(calls);
  } finally {
    globalThis.fetch = before;
    resetOutlookTokenStateForTests();
  }
}

Deno.test("delegated identities reject invalid targets and partial grants", () => {
  assertEquals(mailboxAddress(" Team@Example.com "), delegation.target);
  for (
    const value of [
      "",
      "me",
      "../a@example.com",
      "a?b@example.com",
      "a%2Fb@example.com",
      "a@b@c.com",
      "a@example.com#x",
    ]
  ) {
    assertThrows(() => mailboxAddress(value));
  }
  assert(
    sharedGrant(
      "https://graph.microsoft.com/Mail.ReadWrite.Shared Mail.Send.Shared",
    ),
  );
  for (
    const scope of [
      null,
      "Mail.ReadWrite Mail.Send",
      "Mail.ReadWrite.Shared Mail.Send",
      "Mail.Send.Shared",
    ]
  ) assert(!sharedGrant(scope));
  assertThrows(() => outlookCredential(bound, "other@example.com"));
  assertThrows(() => outlookCredential("m365-shared:{}"));
});

Deno.test("parallel personal and delegated inboxes with identical bearer stay isolated on every operation", () =>
  fixture(async (calls) => {
    const other = bindMailbox("same", {
      ...delegation,
      target: "other@example.com",
    });
    for (
      const path of [
        "/me/messages?$search=one+two",
        "/me/mailFolders/inbox/messages",
        "/me/messages/id/attachments",
        "/me/mailFolders/id/childFolders",
        "/me/messages/id/move",
      ]
    ) {
      const start = calls.length;
      await Promise.all([bound, other, "same"].map((t) => graphFetch(t, path)));
      assertEquals(
        calls.slice(start).map((c) => c.url),
        [root, GRAPH_BASE + "/users/other%40example.com", GRAPH_BASE + "/me"]
          .map((base) => base + path.slice(3).replace("+", "%20")),
      );
    }
    assert(calls.every((c) => c.auth === "Bearer same"));
  }));

Deno.test("shared Graph batches scope every subrequest and refuse foreign continuations", () =>
  fixture(async (calls) => {
    await graphJson(bound, "/$batch", "POST", {
      requests: ["/me/messages", "/me/mailFolders"].map((url) => ({
        url,
        method: "GET",
      })),
    });
    assertEquals(
      JSON.parse(calls[0].body).requests.map((r: { url: string }) => r.url),
      [
        "/users/team%40example.com/messages",
        "/users/team%40example.com/mailFolders",
      ],
    );
    const next = root.replace("%40", "@") + "/messages?$skiptoken=a+b";
    await graphFetch(bound, next);
    assertEquals(calls[1].url, next);
    for (
      const path of [
        GRAPH_BASE + "/me/messages",
        root.replace("team", "other") + "/messages",
        root.replace("graph.microsoft.com", "example.com") + "/messages",
        "/me/../me/messages",
        "/me/%2e%2e/me/messages",
        "/users/staff/messages",
      ]
    ) {
      await assertRejects(() => graphFetch(bound, path));
    }
    assertThrows(() => mailboxPath(next));
    assertEquals(calls.length, 2);
  }));

Deno.test("create, native reply, reply all, forward and saved draft submission pin From without setting Sender", () =>
  fixture(async (calls) => {
    await graphCreateDraft(bound, { subject: "fixture" });
    for (
      const kind of ["createReply", "createReplyAll", "createForward"] as const
    ) {
      await graphPrepareResponseDraft(bound, {
        kind,
        messageId: "id",
        text: "fixture",
        patch: {},
      });
    }
    await graphSendDraft(bound, "draft");
    const writes = calls.filter((c) =>
      c.method === "PATCH" || c.url === root + "/messages"
    );
    assertEquals(writes.length, 4);
    for (const c of writes) {
      const body = JSON.parse(c.body);
      assertEquals(body.from.emailAddress.address, delegation.target);
      assert(!("sender" in body));
    }
    assert(calls.every((c) => c.url.startsWith(root + "/")));
    assertEquals(calls.at(-1)?.url, root + "/messages/draft/send");
  }));

Deno.test("a personal From on a delegated draft is neither rewritten nor sent", () =>
  fixture(async (calls) => {
    await assertRejects(() => graphSendDraft(bound, "draft"), Error, "From does not match");
    assertEquals(calls.map(c => c.method), ["GET"]);
  }, () => Response.json({ from: { emailAddress: { address: delegation.principal } } })));

Deno.test("Exchange denial cannot fall back to personal send", () =>
  fixture(
    async (calls) => {
      await assertRejects(() => graphSendDraft(bound, "draft"));
      assert(!calls.some((c) => c.url.endsWith("/send")));
    },
    () =>
      Response.json({ error: { code: "ErrorAccessDenied" } }, { status: 403 }),
  ));

Deno.test("401 recovery rotates both credentials while preserving target and shared scope", () =>
  fixture(
    async (calls) => {
      const row = {
        id: "test",
        email_address: delegation.target,
        oauth_access_token: bound,
        oauth_refresh_token: bindMailbox("rotate", delegation),
        oauth_token_expires_at: "2099-01-01",
      };
      const token = await outlookAccessTokenForGraph(row, {
        clientId: "client",
        clientSecret: "secret",
        refreshThresholdMs: 0,
        encrypt: async (s) => s,
        decrypt: async (s) => s,
        persist: async () => {},
        markRevoked: async () => {},
      });
      assert((await graphFetch(token, "/me/messages")).ok);
      assertEquals(calls.map((c) => c.auth), [
        "Bearer same",
        null,
        "Bearer fresh",
      ]);
      assertEquals(calls[2].url, root + "/messages");
      const params = new URLSearchParams(calls[1].body);
      assertEquals(params.get("refresh_token"), "rotate");
      assert(sharedGrant(params.get("scope")));
      assertEquals(outlookCredential(row.oauth_refresh_token), {
        token: "new",
        delegation,
      });
      assertEquals(outlookCredential(row.oauth_access_token), {
        token: "fresh",
        delegation,
      });
    },
    (c) =>
      c.auth === "Bearer same"
        ? Response.json({}, { status: 401 })
        : Response.json({
          access_token: "fresh",
          refresh_token: "new",
          expires_in: 3600,
        }),
  ));
