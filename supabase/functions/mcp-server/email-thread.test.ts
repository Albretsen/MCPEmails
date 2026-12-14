// Exercise both public tool surfaces, including scope and mailbox checks, against
// the real provider readers. Only the IMAP socket, HTTP and PostgREST are fake.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { FakeImapServer, type FakeMessage, type FakeServerOptions } from "./imap-fake-server.ts";
import { forgetOutlookRolesForTests } from "../client-api/mail/roles.ts";
import { ImapClient } from "./imap-client.ts";
import { bindMailbox } from "./outlook-identity.ts";
import * as h from "./provider-call-harness.ts";
const { handleToolsCall } = await import("./index.ts");

interface Reply {
  error?: { code: number };
  result?: {
    isError?: boolean;
    content: { text: string }[];
    structuredContent?: {
      messages: {
        id: string;
        body_text?: string | null;
        body_html?: string | null;
        body_truncated?: boolean;
        is_read: boolean;
      }[];
      errors: { message_id: string }[];
      strategy: string;
      untrusted_content: boolean;
      partial: boolean;
      partial_reason?: string;
      remaining_message_ids?: string[];
    };
  };
}

async function call(args: Record<string, unknown>, direct = false, key = {}) {
  const params = {
    name: direct ? "email_thread" : "email_read",
    arguments: { ...(!direct && { action: "thread" }), inbox_id: h.INBOX_ID, ...args },
  };
  return await handleToolsCall(
    { jsonrpc: "2.0", id: 1, method: "tools/call", params },
    1,
    { ...h.API_KEY, scopes: ["read:email"], send_inbox_ids: [], ...key },
    { userAgent: "thread-test" },
  ) as Reply;
}

function success(value: Reply) {
  const result = value.result;
  assert(result?.structuredContent && !result.isError, JSON.stringify(value));
  assert(result.structuredContent.untrusted_content);
  return result.structuredContent;
}

function mail(uid: number, day: number, ref?: number): FakeMessage {
  return {
    uid,
    flags: [],
    raw: [
      "Date: 0" + day + " Sep 2026 10:00:00 +0000",
      "From: Maya <maya@example.com>",
      "To: Owner <owner@example.com>",
      "Subject: " + (ref ? "Re: " : "") + "Project",
      "Message-ID: <m" + day + "@example.com>",
      ...(ref ? ["References: <m" + ref + "@example.com>"] : []),
      "Content-Type: text/plain; charset=utf-8",
      "",
      "Body " + day + ".",
    ].join("\r\n"),
  };
}

async function imap(options: FakeServerOptions, id = "INBOX:7", direct = false, connections = 1) {
  const servers: FakeImapServer[] = [];
  const original = ImapClient.connect;
  const inbox = await h.inboxRow("gmail", {
    provider: "imap",
    imap_host: "imap.example.invalid",
    imap_port: 993,
    imap_password: await h.encryptToken("fake"),
  });
  try {
    ImapClient.connect = () => {
      const server = new FakeImapServer(options);
      servers.push(server);
      const client = server.client();
      if (options.capabilities) Object.assign(client, { capabilities: new Set(options.capabilities) });
      return Promise.resolve(client);
    };
    const { value } = await h.runTool(inbox, () => h.json({}, 500), () => call({ message_id: id }, direct));
    assertEquals(servers.length, connections, JSON.stringify(value));
    assert(servers.every((server) => server.closed));
    const commands = servers.flatMap((server) => server.commands);
    assert(commands.some((c) => c.startsWith("EXAMINE ")));
    assert(!commands.some((c) => /STORE|BODY\[|EXPUNGE/.test(c)));
    return { value, commands };
  } finally {
    ImapClient.connect = original;
  }
}

Deno.test("MCP thread: cross-folder References on one IMAP connection, no Seen or same-subject false matches", async () => {
  const options = {
    mailboxes: [
      { name: "INBOX", messages: [mail(7, 1), mail(8, 4)] },
      { name: "Sent", attrs: ["\\Sent"], messages: [mail(7, 2, 1)] },
      { name: "Archive", attrs: ["\\Archive"], messages: [mail(7, 3, 2)] },
    ],
  };
  const { value, commands } = await imap(options);
  const data = success(value);
  assertEquals(data.strategy, "imap_subject_search");
  assertEquals(data.partial, false);
  assertEquals(data.messages.map((m) => [m.id, m.body_text?.trim(), m.is_read]), [
    ["INBOX:7", "Body 1.", false], ["Sent:7", "Body 2.", false], ["Archive:7", "Body 3.", false],
  ]);
  assertEquals(commands.filter((c) => c.startsWith("LIST ")).length, 1);
  // The next call must rediscover from the live inbox.
  options.mailboxes[2].messages = [];
  const again = await imap(options, "Sent:7", true);
  assertEquals(success(again.value).messages.map((m) => m.id), ["INBOX:7", "Sent:7"]);
});

Deno.test("MCP thread: Gmail IMAP joins All Mail by provider id and deduplicates copies", async () => {
  const anchor = { ...mail(7, 1), gmThreadId: "111", gmMessageId: "777", gmLabels: ["\\Inbox"] };
  const { value, commands } = await imap({
    capabilities: ["IMAP4REV1", "X-GM-EXT-1"],
    mailboxes: [
      { name: "INBOX", messages: [anchor] },
      { name: "All", attrs: ["\\All"], messages: [
        { ...anchor, uid: 30 },
        { ...mail(40, 2), gmThreadId: "111", gmMessageId: "888", gmLabels: ["\\Sent"] },
      ] },
    ],
  });
  const data = success(value);
  assertEquals(data.strategy, "imap_gmail_thrid");
  assertEquals(data.messages.map((m) => m.id), ["INBOX:7", "All:40"]);
  assert(commands.some((c) => c.includes("UID SEARCH X-GM-THRID 111")));
});

Deno.test("MCP thread: a stale IMAP anchor fails without returning unrelated messages", async () => {
  const { value } = await imap({ mailboxes: [{ name: "INBOX", messages: [mail(1, 1)] }] });
  assert(value.result?.isError);
  assertStringIncludes(value.result.content[0].text, "no longer exists");
});

Deno.test("MCP thread: failed IMAP LIST explicitly marks missing folder coverage", async () => {
  const { value } = await imap({
    mailboxes: [{ name: "INBOX", messages: [mail(7, 1)] }],
    refuse: (command) => command.startsWith("LIST ") ? "NO temporarily unavailable" : null,
  }, "INBOX:7", false, 2); // LIST failure invalidates the session, so the read reconnects once.
  const data = success(value);
  assertEquals([data.partial, data.partial_reason], [true, "folder_error"]);
});

Deno.test("MCP thread: IMAP throttling returns the known anchor and explicit partial coverage", async () => {
  const { value } = await imap({
    mailboxes: [{ name: "INBOX", messages: [mail(7, 1)] }],
    searchLimit: 0,
    searchCount: { n: 0 },
  });
  const data = success(value);
  assertEquals(data.messages.map((m) => m.id), ["INBOX:7"]);
  assertEquals([data.partial, data.partial_reason], [true, "rate_limited"]);
});

function gmail(count: number, onRead?: (id: string) => Response | undefined): h.ProviderHandler {
  return (c) => {
    const u = new URL(c.url);
    const id = h.messageIdOf(c);
    if (u.searchParams.get("format") === "minimal") return h.json({ id, threadId: "T" });
    if (u.pathname.endsWith("/threads/T")) {
      const rows = Array.from({ length: count }, (_, n) => h.gmailMeta({
        id: "m" + n, threadId: "T", internalDate: String(1700000000000 + n * 60000),
      }));
      for (const label of ["SPAM", "TRASH", "DRAFT"]) rows.push(h.gmailMeta({ id: label, labelIds: [label] }));
      return h.json({ messages: rows.reverse() });
    }
    return onRead?.(id) ?? h.json(h.gmailFull({
      id, threadId: "T", text: "a".repeat(3000), html: "<p>hello</p><script>alert(1)</script>",
    }));
  };
}

Deno.test("MCP thread: Gmail filters hidden labels, returns the latest 20 oldest first and windows bodies", async () => {
  const { value, world } = await h.runTool(await h.inboxRow("gmail"), gmail(21), () => call({ message_id: "m0" }, true));
  const data = success(value);
  assertEquals(data.messages.map((m) => m.id), Array.from({ length: 20 }, (_, n) => "m" + (n + 1)));
  assertEquals([data.partial, data.partial_reason], [true, "limit"]);
  // 20 long bodies share the 24,000-character response allowance.
  assert(data.messages.every((m) => m.body_text?.length === 1200 && m.body_truncated && !m.body_html));
  assert(world.calls.every((c) => c.method === "GET"));
  assertEquals(world.calls.length, 22);
});

Deno.test("MCP thread: short conversations use the 2,000 character default or caller window", async () => {
  for (const size of [undefined, 100]) {
    const { value } = await h.runTool(await h.inboxRow("gmail"), gmail(1), () =>
      call({ message_id: "m0", ...(size && { body_max_chars: size }) }));
    const data = success(value);
    assertEquals(data.messages[0].body_text?.length, size ?? 2000);
    assert(data.messages[0].body_truncated);
    assertEquals(data.partial, false);
  }
});

Deno.test("MCP thread: a provider authentication error requires reconnection and does not fetch bodies", async () => {
  const { value, world } = await h.runTool(await h.inboxRow("gmail"), () => h.json({}, 401), () => call({ message_id: "m0" }));
  assert(value.result?.isError);
  assertStringIncludes(value.result.content[0].text.toLowerCase(), "reconnect");
  assertEquals(world.calls.length, 1);
});

Deno.test("MCP thread: 0 chars with HTML returns headers only, no continuation", async () => {
  const { value } = await h.runTool(await h.inboxRow("gmail"), gmail(2), () =>
    call({ message_id: "m0", body_max_chars: 0, include_html: true }));
  const data = success(value);
  assertEquals(data.messages.length, 2);
  assert(data.messages.every((m) => !m.body_text && !m.body_html && !m.body_truncated));
  assertEquals(data.partial, false);
});

Deno.test("MCP thread: message deleted during body reads leaves a partial result with the failed id", async () => {
  const { value } = await h.runTool(await h.inboxRow("gmail"), gmail(3, (id) => id === "m1" ? h.json({}, 404) : undefined),
    () => call({ message_id: "m0", include_html: true }));
  const data = success(value);
  assertEquals(data.messages.map((m) => m.id), ["m0", "m2"]);
  assertEquals(data.errors.map((e) => e.message_id), ["m1"]);
  assertEquals([data.partial, data.partial_reason], [true, "read_error"]);
  assert(data.messages.every((m) => m.body_html?.includes("hello") && !m.body_html.includes("script")));
});

Deno.test("MCP thread: discovery and body reads share one deadline and return unread ids", async () => {
  const original = Date.now;
  let delta = 0;
  Date.now = () => original() + delta;
  try {
    const { value } = await h.runTool(await h.inboxRow("gmail"), gmail(3, () => {
      delta += 30000;
      return undefined;
    }), () => call({ message_id: "m0" }));
    const data = success(value);
    assertEquals([data.partial, data.partial_reason], [true, "time_budget"]);
    assertEquals(data.remaining_message_ids, ["m1", "m2"]);
  } finally {
    Date.now = original;
  }
});

Deno.test("MCP thread: both surfaces require read:email, authorised inbox and valid arguments before provider access", async () => {
  for (const direct of [false, true]) {
    for (const [args, key] of [
      [{ message_id: "m1" }, { scopes: ["search:email"] }],
      [{ message_id: "m1" }, { inbox_ids: [] }],
      [{ message_id: "m1", thread_key: "g:T" }, {}],
      [{ message_id: "m1", include_attachments: true }, {}],
      [{ message_id: "m1", limit: 51 }, {}],
      [{ message_id: "m1", limit: 0 }, {}],
      [{}, {}],
    ] as const) {
      const { value, world } = await h.runTool(await h.inboxRow("gmail"), gmail(1), () => call(args, direct, key));
      assert(value.error || value.result?.isError, JSON.stringify({ direct, args, key, value }));
      assertEquals(world.calls.length, 0);
    }
  }
});

Deno.test("MCP thread: Outlook sorts before applying a small limit, excludes draft and reports incomplete provider pages", async () => {
  forgetOutlookRolesForTests();
  const graph: h.ProviderHandler = (c) => {
    const u = new URL(c.url);
    const id = h.messageIdOf(c);
    const message = (id: string) => ({
      ...h.graphMessage({ id, receivedDateTime: "2026-01-0" + id + "T00:00:00Z", content: "Reply " + id }),
      conversationId: "C'1",
      parentFolderId: "inbox",
    });
    if (u.pathname.endsWith("/me/messages")) {
      if (u.searchParams.get("$filter") !== "conversationId eq 'C''1'") return h.json({}, 400);
      return h.json({
        value: [message("2"), message("1"), message("3"), { ...message("4"), isDraft: true },
          { ...message("5"), parentFolderId: "deleteditems" }, { ...message("6"), parentFolderId: "junkemail" }],
        "@odata.nextLink": "more",
      });
    }
    if (u.pathname.includes("/mailFolders/")) return h.json({ id });
    return h.json(message(id));
  };
  const { value, world } = await h.runTool(await h.inboxRow("outlook"), graph, () => call({ message_id: "1", limit: 1 }));
  const data = success(value);
  assertEquals(data.messages.map((m) => [m.id, m.body_text]), [["3", "Reply 3"]]);
  assertEquals([data.partial, data.partial_reason], [true, "candidates"]);
  const query = world.calls.find((c) => new URL(c.url).pathname.endsWith("/me/messages"))!;
  assert(Number(new URL(query.url).searchParams.get("$top")) > 2);
  assert(world.calls.every((c) => c.method === "GET"));
});

Deno.test("MCP thread: delegated anchor, conversation and folder lookups never fall back to /me", async () => {
  forgetOutlookRolesForTests();
  const identity = { target: "team@example.com", principal: "user@example.com" };
  const inbox = await h.inboxRow("outlook", {
    email_address: identity.target,
    oauth_access_token: await h.encryptToken(bindMailbox(h.ACCESS_TOKEN, identity)),
    oauth_refresh_token: await h.encryptToken(bindMailbox(h.REFRESH_TOKEN, identity)),
  });
  const graph: h.ProviderHandler = (c) => {
    const path = new URL(c.url).pathname;
    if (path.includes("/mailFolders/")) return h.json({ id: h.messageIdOf(c) });
    const message = { ...h.graphMessage({ id: "1", content: "Shared" }), conversationId: "C", parentFolderId: "inbox" };
    return h.json(path.endsWith("/messages") ? { value: [message] } : message);
  };
  const { value, world } = await h.runTool(inbox, graph, () => call({ message_id: "1" }));
  assertEquals(success(value).messages.map((m) => m.body_text), ["Shared"]);
  const paths = world.calls.map((c) => new URL(c.url).pathname);
  assert(paths.some((path) => path.includes("/mailFolders/")));
  assert(paths.every((path) => path.startsWith("/v1.0/users/team%40example.com/")));
});

Deno.test("MCP thread: missing Outlook hidden folder ids fail before any body fetch", async () => {
  forgetOutlookRolesForTests();
  const graph: h.ProviderHandler = (c) => {
    const path = new URL(c.url).pathname;
    if (path.endsWith("/me/messages")) return h.json({ value: [{ id: "hidden", parentFolderId: "trash" }] });
    if (path.endsWith("/me/mailFolders/deleteditems")) return h.json({}, 403);
    if (path.includes("/mailFolders/")) return h.json({ id: h.messageIdOf(c) });
    return h.json({ id: "1", conversationId: "T" });
  };
  const { value, world } = await h.runTool(await h.inboxRow("outlook"), graph, () => call({ message_id: "1" }));
  assert(value.result?.isError);
  assert(!world.calls.some((c) => c.url.includes("/messages/hidden")));
  assert(world.maxInFlight <= 3);
});
