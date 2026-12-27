import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { API_KEY, encryptToken, executeSearchEmails, INBOX_ID, inboxRow, json, runTool } from "./provider-call-harness.ts";
import { ImapClient } from "./imap-client.ts";
import { FakeImapServer, fakeTextMessage } from "./imap-fake-server.ts";
import { ImapCallTimings, imapTimingStore } from "./imap-timing.ts";
import { yahooSearchFlags } from "./yahoo-search.ts";

interface Scenario {
  folders: number;
  limit?: number;
  offset?: number;
  preview?: string;
  host?: string;
  serial?: boolean;
  production?: boolean;
  slow?: boolean;
  refused?: boolean;
  failure?: boolean;
  stall?: boolean;
  html?: boolean;
  noHits?: boolean;
}

async function simulate(s: Scenario) {
  const originals = new Map<string, string | undefined>();
  for (const [name, value] of Object.entries({
    APP_ENV: s.production ? "production" : "staging",
    APP_URL: "https://staging.mcpemails.com",
    YAHOO_SEARCH_PARALLEL: s.serial ? "0" : "1",
    YAHOO_SEARCH_PREVIEWS: "1",
  })) {
    originals.set(name, Deno.env.get(name));
    Deno.env.set(name, value);
  }
  const mailboxes = Array.from({ length: s.folders }, (_, i) => ({
    name: i ? "Box" + i : "INBOX",
    messages: Array.from({ length: s.folders === 1 ? s.limit ?? 1 : 3 }, (_, j) => {
      const msg = fakeTextMessage(j + 1, { subject: "invented", body: s.html
        ? "<style>" + " ".repeat(4000) + "</style><p>Text after style</p>"
        : "Fixture body" });
      if (s.html) msg.raw = msg.raw.replace("text/plain", "text/html");
      return msg;
    }),
  }));
  const primary = new FakeImapServer({ mailboxes, searchDelayMs: s.slow ? 8 : 0 });
  const peer = new FakeImapServer({
    mailboxes,
    searchLimit: s.failure ? 0 : undefined,
    stall: (command) => !!s.stall && command.startsWith("UID SEARCH"),
  });
  const timing = new ImapCallTimings();
  timing.connectAttempts = 1;
  const connect = ImapClient.connect;
  const timer = globalThis.setTimeout;
  let opens = 0;
  let overlapped = false;
  ImapClient.connect = () => {
    const main = primary.client();
    main.openSearchPeer = async () => {
      opens++;
      if (s.refused) return null;
      const second = peer.client();
      const search = second.uidSearch.bind(second);
      second.uidSearch = (query) => {
        overlapped ||= main.busy;
        return search(query);
      };
      imapTimingStore.getStore()!.connectAttempts++;
      return second;
    };
    return Promise.resolve(main);
  };
  if (s.stall) {
    globalThis.setTimeout = ((fn: () => void, ms?: number, ...args: unknown[]) =>
      Reflect.apply(timer, globalThis, [fn, ms === 30_000 ? 300 : ms, ...args])) as typeof setTimeout;
  }
  try {
    const inbox = await inboxRow("gmail", {
      provider: "imap", imap_host: s.host ?? "imap.mail.yahoo.com",
      imap_port: 993, imap_security: "tls", imap_password: await encryptToken("invented"),
      oauth_access_token: null, oauth_refresh_token: null, oauth_token_expires_at: null,
    });
    const { value } = await imapTimingStore.run(timing, () => runTool(inbox, () => json({}, 500), () =>
      executeSearchEmails({
        inbox_id: INBOX_ID, subject: s.noHits ? "absent" : "invented",
        include_folders: mailboxes.map(m => m.name), limit: s.limit ?? 10, offset: s.offset ?? 0,
        ...(s.preview ? { preview_mode: s.preview } : {}),
      }, API_KEY)));
    const text = value.result.content[0].text;
    assertEquals(value.logStatus, "success", text);
    return { body: JSON.parse(text), opens, primary, peer, overlapped, fields: timing.logFields()! };
  } finally {
    globalThis.setTimeout = timer;
    ImapClient.connect = connect;
    for (const [key, value] of originals) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

Deno.test("Yahoo folder pairs overlap, preserve ordered ties and page boundaries, and release both sockets", async () => {
  for (const folders of [5, 10, 20, 50]) {
    const setup = { folders, offset: 2, limit: 10, slow: folders === 5 };
    const serial = await simulate({ ...setup, serial: true });
    const both = await simulate(setup);
    assertEquals(both.body, serial.body);
    assertEquals(both.body.total, folders * 3);
    assertEquals(both.opens, 1);
    assert(both.overlapped);
    assert(both.primary.closed && both.peer.closed);
    assert(both.fields.parallel_folders > 0);
    assertEquals(both.fields.search_count, folders);
    assertEquals(both.fields.search_complete, 1);
    assertEquals(both.fields.search_returned, 10);
    assertEquals(both.fields.search_limit, 10);
    assertEquals(both.fields.folders_done, folders);
    assert(!JSON.stringify(both.fields).includes("invented"));
  }
});

Deno.test("Yahoo search: no matching UIDs, no summary or preview fetch", async () => {
  const out = await simulate({ folders: 10, noHits: true });
  assertEquals(out.body.total, 0);
  assertEquals(out.body.messages, []);
  assertEquals(out.fields.search_count, 10);
  assertEquals(out.fields.fetch_bytes, 0);
  assertEquals(out.fields.peer_fetch_bytes, 0);
});

Deno.test("Yahoo falls back on refusal or failed secondary work without duplicate results", async () => {
  const serial = await simulate({ folders: 10, serial: true });
  for (const fault of [{ refused: true }, { failure: true }]) {
    const out = await simulate({ folders: 10, ...fault });
    assertEquals(out.body, serial.body);
    assertEquals(out.fields.parallel_fallback, 1);
    assertEquals(out.opens, 1);
    assert(out.primary.closed);
    if (fault.failure) assert(out.peer.closed);
  }
});

Deno.test("Yahoo shared deadline aborts a stalled peer and returns only the completed prefix", async () => {
  const out = await simulate({ folders: 10, stall: true });
  assert(out.primary.closed && out.peer.closed);
  assertEquals(out.fields.partial_result, 2);
  assertEquals(out.fields.search_complete, 0);
  assertEquals(out.body.total, null);
  assertEquals(out.body.has_more, false);
  assertEquals(out.body.searched_folders.length, out.fields.folders_done);
  assertEquals(out.body.messages.length, out.fields.folders_done * 3);
  assertStringIncludes(out.body.notes.join(" "), "PARTIAL RESULT");
});

Deno.test("Yahoo previews: standard extends, brief only reads the prefix, none keeps metadata", async () => {
  for (const folders of [1, 5]) {
    const normal = await simulate({ folders, html: true });
    const brief = await simulate({ folders, html: true, preview: "brief" });
    const none = await simulate({ folders, html: true, preview: "none" });
    assertStringIncludes(normal.body.messages[0].preview, "Text after style");
    assert(normal.fields.preview_extensions > 0);
    assertEquals(brief.fields.preview_extensions, 0);
    assertEquals(brief.body.messages[0].preview, "");
    assert(brief.primary.commands.some(c => c.includes("BODY.PEEK[1]<0.2048>")));
    assert(![...none.primary.commands, ...none.peer.commands].some(c => c.includes("BODY.PEEK")));
    assertEquals(none.body.messages, normal.body.messages.map((m: object) => ({ ...m, preview: "" })));
  }
});

Deno.test("Yahoo single-folder pages keep previews and pagination across batching boundaries", async () => {
  for (const limit of [10, 20, 50, 100]) {
    const out = await simulate({ folders: 1, limit });
    assertEquals(out.opens, 0);
    assertEquals(out.body.messages.length, limit);
    assertEquals(out.body.has_more, false);
    assertEquals(out.body.messages[0].preview, "Fixture body");
  }
});

Deno.test("Other IMAP hosts, production, and narrow searches keep the serial path", async () => {
  for (const s of [{ folders: 3 }, { folders: 5, host: "imap.example.com" }, { folders: 5, production: true }]) {
    const out = await simulate({ ...s, preview: "none" });
    assertEquals(out.opens, 0);
    if (s.folders === 5) assertEquals(out.body.messages[0].preview, "Fixture body");
  }
  assertEquals(yahooSearchFlags().parallel, false);
});
