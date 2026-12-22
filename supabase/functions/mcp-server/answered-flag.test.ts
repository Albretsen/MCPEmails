// The original is marked \Answered / $Forwarded after a send on an IMAP inbox,
// and marking can never change what the send reports (answered-flag.ts).
//
// The real executors run against FakeImapServer mailboxes and a scripted SMTP
// socket. Every address is invented.

import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  bracketedMessageId,
  encodeReplyDraftInfo,
  markOriginal,
  parseDraftInfo,
} from "./answered-flag.ts";
import { ImapClient } from "./imap-client.ts";
import { type FakeMailbox, FakeImapServer, fakeTextMessage } from "./imap-fake-server.ts";
import { buildDraftMime, draftSendBytes } from "./mime-build.ts";
import * as harness from "./provider-call-harness.ts";

const server = await import("./index.ts");
const CRLF = "\r\n";
type Row = Record<string, unknown>;

const flagsOf = (boxes: FakeMailbox[], name: string, uid: number) =>
  boxes.find((b) => b.name === name)!.messages.find((m) => m.uid === uid)!.flags;

// ── X-Draft-Info ────────────────────────────────────────────────────────────

Deno.test("X-Draft-Info: written the way Roundcube reads it, and read back", () => {
  // Roundcube: `type=reply; uid=<uid>; folder=B::<base64 of the wire name>`.
  assertEquals(encodeReplyDraftInfo({ folder: "INBOX", uid: 42 }), `type=reply; uid=42; folder=B::${btoa("INBOX")}`);
  const accented = encodeReplyDraftInfo({ folder: "INBOX.Envoyés; é", uid: 7 })!;
  assertStringIncludes(accented, btoa("INBOX.Envoy&AOk-s; &AOk-"));
  assertEquals(parseDraftInfo(accented), { how: "replied", at: { folder: "INBOX.Envoyés; é", uid: 7 } });
  assertEquals(parseDraftInfo("type=reply; uid=9; folder=INBOX; dsn=on"), { how: "replied", at: { folder: "INBOX", uid: 9 } });
  assertEquals(parseDraftInfo("type=forward; uid=9; folder=INBOX"), { how: "forwarded", at: { folder: "INBOX", uid: 9 } });
  for (const bad of [null, "", "nonsense", "type=other; uid=9; folder=INBOX"]) assertEquals(parseDraftInfo(bad), null, String(bad));
  // The kind is known, the message is not: several UIDs, none, or an unusable folder.
  for (
    const vague of ["uid=1:9; folder=INBOX", "uid=1,2; folder=INBOX", "uid=0; folder=INBOX", "uid=9", "uid=9; folder=B::%%%",
      `uid=9; folder=B::${btoa("IN\r\nBOX")}`]
  ) assertEquals(parseDraftInfo(`type=reply; ${vague}`), { how: "replied" }, vague);
  assertEquals(encodeReplyDraftInfo({ folder: "INBOX", uid: NaN }), null);
});

Deno.test("X-Draft-Info: stored on the draft, never transmitted", () => {
  const stored = buildDraftMime({
    from: "owner@example.com",
    to: ["a@example.com"],
    subject: "Re: x",
    textBody: "hi",
    messageId: "m",
    inReplyTo: "<m1@example.com>",
    draftInfo: encodeReplyDraftInfo({ folder: "Clients/Acme", uid: 3 })!,
  });
  assertStringIncludes(stored, `${CRLF}X-Draft-Info: type=reply; uid=3; folder=B::`);
  const sent = new TextDecoder().decode(draftSendBytes(stored));
  assert(!/x-draft-info/i.test(sent));
  assertStringIncludes(sent, "In-Reply-To: <m1@example.com>");
  // Folded, as another client may have stored it.
  const folded = new TextDecoder().decode(
    draftSendBytes(`X-Draft-Info: type=reply;${CRLF} uid=3; folder=INBOX${CRLF}Subject: s${CRLF}${CRLF}body`),
  );
  assertEquals(folded, `Subject: s${CRLF}${CRLF}body`);
});

Deno.test("a Message-ID that could leave a quoted search string is refused", () => {
  assertEquals(bracketedMessageId("m1@example.com"), "<m1@example.com>");
  assertEquals(bracketedMessageId(" <m1@example.com> "), "<m1@example.com>");
  for (const bad of ['<a"b@x>', "<a\\b@x>", "<é@x>", "", null, "two words"]) assertEquals(bracketedMessageId(bad), null, String(bad));
});

// ── Which message is marked ─────────────────────────────────────────────────

function boxes(): FakeMailbox[] {
  return [
    { name: "INBOX", messages: [fakeTextMessage(5), fakeTextMessage(6)] },
    { name: "Archive", messages: [fakeTextMessage(5, { subject: "another" })] },
  ];
}

Deno.test("markOriginal: a stored UID is used only while it holds the answered message", async () => {
  const right = boxes();
  const a = new FakeImapServer({ mailboxes: right }).client();
  assertEquals(await markOriginal(a, { how: "replied", at: { folder: "INBOX", uid: 5 }, rfcMessageId: "<m5@example.com>" }), "location");
  assertEquals(flagsOf(right, "INBOX", 5), ["\\Answered"]);
  assertEquals(flagsOf(right, "INBOX", 6), []);

  // UID 6 is somebody else's message: it is left alone, and the right one is found.
  const stale = boxes();
  const b = new FakeImapServer({ mailboxes: stale }).client();
  assertEquals(await markOriginal(b, { how: "replied", at: { folder: "INBOX", uid: 6 }, rfcMessageId: "<m5@example.com>" }), "inbox");
  assertEquals([flagsOf(stale, "INBOX", 5), flagsOf(stale, "INBOX", 6)], [["\\Answered"], []]);

  // A folder that is gone, and a location with nothing to check it against.
  const gone = boxes();
  assertEquals(
    await markOriginal(new FakeImapServer({ mailboxes: gone }).client(), {
      how: "replied", at: { folder: "Deleted", uid: 1 }, rfcMessageId: "<m6@example.com>",
    }),
    "inbox",
  );
  assertEquals(flagsOf(gone, "INBOX", 6), ["\\Answered"]);
  const unchecked = boxes();
  assertEquals(
    await markOriginal(new FakeImapServer({ mailboxes: unchecked }).client(), { how: "replied", at: { folder: "INBOX", uid: 5 } }),
    null,
  );
  assertEquals(flagsOf(unchecked, "INBOX", 5), []);
  assertEquals(
    await markOriginal(new FakeImapServer({ mailboxes: boxes() }).client(), { how: "replied", rfcMessageId: "<nobody@example.com>" }),
    null,
  );
});

// ── The send paths, end to end ──────────────────────────────────────────────

/** A scripted SMTP submission server; `data` collects what was transmitted. */
function smtpConn(data: string[]) {
  let inbound = `220 ready${CRLF}`;
  let inData = false;
  let message = "";
  return {
    write(p: Uint8Array) {
      const text = Array.from(p, (b) => String.fromCharCode(b)).join("");
      if (inData) {
        message += text;
        if (message.endsWith(`${CRLF}.${CRLF}`)) {
          inData = false;
          data.push(message);
          message = "";
          inbound += `250 queued${CRLF}`;
        }
      } else if (/^EHLO/i.test(text)) inbound += `250-hello${CRLF}250 AUTH PLAIN LOGIN${CRLF}`;
      else if (/^AUTH/i.test(text)) inbound += `235 ok${CRLF}`;
      else if (/^DATA/i.test(text)) {
        inData = true;
        inbound += `354 go${CRLF}`;
      } else inbound += `250 ok${CRLF}`;
      return Promise.resolve(p.length);
    },
    read(p: Uint8Array) {
      if (inbound.length === 0) return Promise.resolve(null);
      const n = Math.min(p.length, inbound.length);
      for (let i = 0; i < n; i++) p[i] = inbound.charCodeAt(i);
      inbound = inbound.slice(n);
      return Promise.resolve(n);
    },
    remoteAddr: { transport: "tcp", hostname: "93.184.215.14", port: 465 },
    handshake: () => Promise.resolve({ alpnProtocol: null }),
    close() {},
  };
}

interface SendWorld {
  mailboxes: FakeMailbox[];
  transmitted: string[];
  /** Mailbox names appended to, in order, with the stored message. */
  appended: [string, string][];
  connections: number;
}

/** Run a tool on an IMAP inbox with a real reply path and no network. */
async function send(
  tool: string,
  args: Row,
  options: {
    mailboxes?: FakeMailbox[];
    smtpHost?: string;
    store?: (client: ImapClient) => void;
    /** Delay, in ms, of the nth connection (1-based). */
    connectDelay?: (n: number) => number;
  } = {},
): Promise<{ world: SendWorld; value: Awaited<ReturnType<typeof server.dispatchExecutor>> }> {
  const world: SendWorld = {
    mailboxes: options.mailboxes ?? [
      { name: "INBOX", messages: [fakeTextMessage(5), fakeTextMessage(6)] },
      { name: "Sent", attrs: ["\\Sent"], messages: [] },
      { name: "Drafts", attrs: ["\\Drafts"], messages: [] },
    ],
    transmitted: [],
    appended: [],
    connections: 0,
  };
  const inbox = await harness.inboxRow("gmail", {
    provider: "imap",
    email_address: "owner@example.com",
    oauth_access_token: null,
    oauth_refresh_token: null,
    oauth_token_expires_at: null,
    imap_host: "imap.example.com",
    imap_port: 993,
    imap_security: "tls",
    imap_username: "owner@example.com",
    imap_password: await harness.encryptToken("app-password-invented"),
    // A public address, so the host guard needs no DNS. Never dialled.
    smtp_host: options.smtpHost ?? "93.184.215.14",
    smtp_port: 465,
    smtp_security: "tls",
    smtp_tls: true,
  });
  const text = (m: string | Uint8Array) => typeof m === "string" ? m : new TextDecoder().decode(m);
  const real = {
    imap: ImapClient.connect, tcp: Deno.connect, tls: Deno.startTls, dns: Deno.resolveDns,
  };
  try {
    ImapClient.connect = () => {
      world.connections++;
      const client = new FakeImapServer({ mailboxes: world.mailboxes }).client();
      client.append = (folder, message) => {
        world.appended.push([folder, text(message)]);
        return Promise.resolve(true);
      };
      client.appendWithFlags = (folder, message) => {
        world.appended.push([folder, text(message)]);
        const box = world.mailboxes.find((b) => b.name === folder)!;
        const uid = 100 + box.messages.length;
        box.messages.push({ uid, flags: ["\\Draft"], raw: text(message) });
        return Promise.resolve({ ok: true, uid });
      };
      options.store?.(client);
      const delay = options.connectDelay?.(world.connections) ?? 0;
      return delay ? new Promise((resolve) => setTimeout(() => resolve(client), delay)) : Promise.resolve(client);
    };
    // deno-lint-ignore no-explicit-any
    (Deno as any).connect = () => Promise.resolve(smtpConn(world.transmitted));
    // deno-lint-ignore no-explicit-any
    (Deno as any).startTls = (conn: unknown) => Promise.resolve(conn);
    // deno-lint-ignore no-explicit-any
    (Deno as any).resolveDns = (_: string, type: string) => Promise.resolve(type === "A" ? ["93.184.215.14"] : []);
    const { value } = await harness.runToolWithInboxes(
      [inbox],
      () => harness.json({}, 500),
      () =>
        server.dispatchExecutor(tool, { inbox_id: harness.INBOX_ID, ...args }, {
          ...harness.API_KEY,
          scopes: [...harness.API_KEY.scopes, "send:email", "manage:drafts", "manage:folders"],
        } as never),
    );
    return { world, value };
  } finally {
    ImapClient.connect = real.imap;
    // deno-lint-ignore no-explicit-any
    Object.assign(Deno as any, { connect: real.tcp, startTls: real.tls, resolveDns: real.dns });
  }
}

// deno-lint-ignore no-explicit-any
const sentOk = (value: any) => assertEquals([value.logStatus, value.logErrorCode], ["success", null], JSON.stringify(value.result));

Deno.test("email_reply marks the original answered over the Sent copy's connection", async () => {
  const { world, value } = await send("email_reply", { message_id: "INBOX:5", body: "ok" });
  sentOk(value);
  assertEquals(world.transmitted.length, 1);
  assertEquals(world.appended.map(([f]) => f), ["Sent"]);
  assertEquals(flagsOf(world.mailboxes, "INBOX", 5), ["\\Answered"]);
  assertEquals(flagsOf(world.mailboxes, "INBOX", 6), []);
  assertEquals(world.connections, 2, "one to read the original, one for the Sent copy and the flag");
});

Deno.test("email_reply through a host that files its own Sent copy still marks the original", async () => {
  const { world, value } = await send("email_reply", { message_id: "INBOX:5", body: "ok" }, { smtpHost: "smtp.gmail.com" });
  sentOk(value);
  assertEquals(world.appended, []);
  assertEquals(flagsOf(world.mailboxes, "INBOX", 5), ["\\Answered"]);
});

Deno.test("email_forward marks the original forwarded, not answered", async () => {
  const { world, value } = await send("email_forward", { message_id: "INBOX:6", to: ["c@example.com"], body: "fyi" });
  sentOk(value);
  assertEquals(flagsOf(world.mailboxes, "INBOX", 6), ["$Forwarded"]);
  assertEquals(flagsOf(world.mailboxes, "INBOX", 5), []);
});

Deno.test("email_send marks an original only when it answers one", async () => {
  const plain = await send("email_send", { to: ["c@example.com"], subject: "s", body: "b" });
  sentOk(plain.value);
  assertEquals(plain.world.mailboxes[0].messages.map((m) => m.flags), [[], []]);
  const threaded = await send("email_send", { to: ["c@example.com"], subject: "s", body: "b", in_reply_to: "<m6@example.com>" });
  sentOk(threaded.value);
  assertEquals(flagsOf(threaded.world.mailboxes, "INBOX", 6), ["\\Answered"]);
});

Deno.test("a reply draft: named for Roundcube, kept through an update, marked on send, header not transmitted", async () => {
  const created = await send("draft_reply", { message_id: "INBOX:5", body: "first" });
  sentOk(created.value);
  const info = `X-Draft-Info: type=reply; uid=5; folder=B::${btoa("INBOX")}`;
  assertStringIncludes(created.world.appended[0][1], info);
  assertEquals(flagsOf(created.world.mailboxes, "INBOX", 5), [], "a draft answers nobody yet");

  const updated = await send("draft_update", { draft_id: "Drafts:100", body: "second" }, { mailboxes: created.world.mailboxes });
  assertStringIncludes(updated.world.appended[0][1], info);

  const drafts = updated.world.mailboxes.find((b) => b.name === "Drafts")!;
  const latest = drafts.messages[drafts.messages.length - 1].uid;
  const sent = await send("draft_send", { draft_id: `Drafts:${latest}` }, { mailboxes: updated.world.mailboxes });
  sentOk(sent.value);
  assertEquals(flagsOf(sent.world.mailboxes, "INBOX", 5), ["\\Answered"]);
  assert(!/x-draft-info/i.test(sent.world.transmitted[0]));
  assert(sent.world.appended.every(([, raw]) => !/x-draft-info/i.test(raw)));
});

// In-Reply-To is on a forward too: Roundcube names the kind in X-Draft-Info,
// Thunderbird by X-Forwarded-Message-Id.
const FORWARD_DRAFTS: Record<string, string[]> = {
  Roundcube: [`X-Draft-Info: type=forward; uid=5; folder=B::${btoa("INBOX")}`],
  "Roundcube, several messages": ["X-Draft-Info: type=forward; uid=5,6; folder=INBOX"],
  Thunderbird: ["X-Forwarded-Message-Id: <m5@example.com>"],
};
for (const [client, extra] of Object.entries(FORWARD_DRAFTS)) {
  for (const smtpHost of [undefined, "smtp.gmail.com"]) {
    Deno.test(`a forward draft from ${client} is marked forwarded, edited or not (${smtpHost ?? "own SMTP"})`, async () => {
      const raw = ["From: owner@example.com", "To: c@example.com", "Subject: Fwd: x", "Message-ID: <d1@example.com>",
        "In-Reply-To: <m5@example.com>", "References: <m5@example.com>", ...extra, "", "fyi"].join(CRLF);
      const mailboxes = (): FakeMailbox[] => [
        { name: "INBOX", messages: [fakeTextMessage(5), fakeTextMessage(6)] },
        { name: "Sent", attrs: ["\\Sent"], messages: [] },
        { name: "Drafts", attrs: ["\\Drafts"], messages: [{ uid: 9, flags: ["\\Draft"], raw }] },
      ];
      const direct = await send("draft_send", { draft_id: "Drafts:9" }, { mailboxes: mailboxes(), smtpHost });
      sentOk(direct.value);
      assertEquals(flagsOf(direct.world.mailboxes, "INBOX", 5), ["$Forwarded"]);
      assert(!/x-draft-info/i.test(direct.world.transmitted[0]));

      const edited = await send("draft_update", { draft_id: "Drafts:9", body: "edited" }, { mailboxes: mailboxes(), smtpHost });
      sentOk(edited.value);
      if (smtpHost) assert(!edited.world.appended[0][1].includes(btoa("INBOX")), "no folder name where Gmail may send it");
      const drafts = edited.world.mailboxes.find((b) => b.name === "Drafts")!.messages;
      const sent = await send("draft_send", { draft_id: `Drafts:${drafts[drafts.length - 1].uid}` }, {
        mailboxes: edited.world.mailboxes, smtpHost,
      });
      sentOk(sent.value);
      assertEquals(flagsOf(sent.world.mailboxes, "INBOX", 5), ["$Forwarded"]);
      assertEquals(flagsOf(sent.world.mailboxes, "INBOX", 6), []);
      assert(!/x-draft-info/i.test(sent.world.transmitted[0]));
    });
  }
}

Deno.test("a reply draft on a Gmail host carries no X-Draft-Info", async () => {
  const { world, value } = await send("draft_reply", { message_id: "INBOX:5", body: "x" }, { smtpHost: "smtp.gmail.com" });
  sentOk(value);
  assert(!/x-draft-info/i.test(world.appended[0][1]));
});

Deno.test("a mailbox that refuses the flag leaves the send exactly as successful", async () => {
  const good = await send("email_reply", { message_id: "INBOX:5", body: "ok" });
  const refused = await send("email_reply", { message_id: "INBOX:5", body: "ok" }, {
    store: (client) => client.uidStore = () => Promise.reject(new Error("UID STORE failed: read-only")),
  });
  sentOk(refused.value);
  assertEquals(refused.world.transmitted.length, 1);
  // deno-lint-ignore no-explicit-any
  const keys = (v: any) => Object.keys(v.result.structuredContent ?? JSON.parse(v.result.content[0].text)).sort();
  assertEquals(keys(refused.value), keys(good.value));
});

Deno.test("a mailbox that stalls on the flag is dropped at the deadline", async () => {
  let destroyed = 0;
  const started = performance.now();
  const { world, value } = await send("email_reply", { message_id: "INBOX:5", body: "ok" }, {
    store: (client) => {
      client.uidStore = () => new Promise(() => {});
      const real = client.destroy.bind(client);
      client.destroy = () => {
        destroyed++;
        real();
      };
    },
  });
  sentOk(value);
  assertEquals([world.transmitted.length, destroyed], [1, 1]);
  assert(performance.now() - started < 9_000);
});

Deno.test("a slow connection for the flag alone is dropped at the same deadline", async () => {
  let destroyed = 0;
  const started = performance.now();
  const { world, value } = await send("email_reply", { message_id: "INBOX:5", body: "ok" }, {
    smtpHost: "smtp.gmail.com",
    connectDelay: (n) => n === 2 ? 6_500 : 0,
    store: (client) => {
      const real = client.destroy.bind(client);
      client.destroy = () => {
        destroyed++;
        real();
      };
    },
  });
  sentOk(value);
  assert(performance.now() - started < 6_450, "the send did not wait for the connection");
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  assertEquals([world.transmitted.length, destroyed, flagsOf(world.mailboxes, "INBOX", 5)], [1, 1, []]);
});

// ── Setting and reading it by hand ──────────────────────────────────────────

Deno.test("email_flag answered / unanswered, and is_answered on a read", async () => {
  const set = await send("email_flag", { message_ids: ["INBOX:5"], action: "answered" });
  sentOk(set.value);
  assertEquals(flagsOf(set.world.mailboxes, "INBOX", 5), ["\\Answered"]);
  // deno-lint-ignore no-explicit-any
  const payload = (v: any) => v.result.structuredContent;
  const listed = await send("email_list", { folder: "INBOX" }, { mailboxes: set.world.mailboxes });
  assertEquals(
    // deno-lint-ignore no-explicit-any
    Object.fromEntries(payload(listed.value).messages.map((m: any) => [m.id, m.is_answered])),
    { "INBOX:5": true, "INBOX:6": false },
  );
  const read = await send("email_read", { message_id: "INBOX:5" }, { mailboxes: set.world.mailboxes });
  assertEquals(payload(read.value).is_answered, true);
  const cleared = await send("email_flag", { message_ids: ["INBOX:5"], action: "unanswered" }, { mailboxes: set.world.mailboxes });
  sentOk(cleared.value);
  assertEquals(flagsOf(cleared.world.mailboxes, "INBOX", 5), []);
});

Deno.test("email_flag answered on Gmail's API and Outlook is refused before any request", async () => {
  for (const provider of ["gmail", "outlook"] as const) {
    let calls = 0;
    const { value } = await harness.runToolWithInboxes([await harness.inboxRow(provider)], () => {
      calls++;
      return harness.json({});
    }, () =>
      server.dispatchExecutor("email_flag", { inbox_id: harness.INBOX_ID, message_ids: ["m1"], action: "answered" }, {
        ...harness.API_KEY,
        scopes: [...harness.API_KEY.scopes, "manage:folders"],
      } as never));
    assertEquals([value!.logErrorCode, calls], ["unsupported_feature", 0]);
  }
});
