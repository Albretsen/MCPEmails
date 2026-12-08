// connection-route.ts (MCPE-19): the cached relay_mode read, and the sentence
// a tool error gets when a mail host refused the address we connect from.

import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  appendOriginRefusal,
  CONNECTION_ADDRESSES_PATH,
  createRelayModeReader,
  isOriginRefusal,
  originRefusalText,
} from "./connection-route.ts";

Deno.test("relay mode reader: stored values, cached per inbox for the TTL", async () => {
  let reads = 0;
  let clock = 0;
  const stored: Record<string, unknown> = { a: "direct", b: "relay", c: "auto", d: "nonsense" };
  const read = createRelayModeReader(async (id) => {
    reads++;
    return stored[id] ?? null;
  }, { enabled: () => true, now: () => clock, ttlMs: 1000 });
  assertEquals(await read("a"), "direct");
  assertEquals(await read("b"), "relay");
  assertEquals(await read("c"), "auto");
  assertEquals(await read("d"), "auto", "an unknown stored value is auto");
  assertEquals(reads, 4);
  assertEquals(await read("a"), "direct");
  assertEquals(reads, 4, "cached inside the TTL");
  stored.a = "auto";
  clock = 1001;
  assertEquals(await read("a"), "auto", "read again after the TTL");
  assertEquals(reads, 5);
});

Deno.test("relay mode reader: a failed read is auto and is not cached", async () => {
  let fail = true;
  let reads = 0;
  const read = createRelayModeReader(async () => {
    reads++;
    if (fail) throw new Error("column inboxes.relay_mode does not exist");
    return "direct";
  }, { enabled: () => true });
  assertEquals(await read("x"), "auto");
  fail = false;
  assertEquals(await read("x"), "direct", "the next connection asks again");
  assertEquals(reads, 2);
  const nulls = createRelayModeReader(async () => null, { enabled: () => true });
  assertEquals(await nulls("x"), "auto");
});

Deno.test("relay mode reader: a failed read keeps the last route, even past the TTL", async () => {
  let t = 0;
  let fail = false;
  const read = createRelayModeReader(async () => {
    if (fail) throw new Error("PostgREST 503");
    return "direct";
  }, { enabled: () => true, now: () => t, ttlMs: 1000 });
  assertEquals(await read("x"), "direct");
  t = 5000;
  fail = true;
  assertEquals(await read("x"), "direct", "a hiccup never turns a direct mailbox back to auto");
});

Deno.test("relay mode reader: nothing is read when no relay is configured", async () => {
  let reads = 0;
  const read = createRelayModeReader(async () => {
    reads++;
    return "relay";
  }, { enabled: () => false });
  assertEquals(await read("x"), "auto");
  assertEquals(reads, 0);
});

Deno.test("isOriginRefusal: the ACR04 and Orange refusals, not a wrong password", () => {
  assert(isOriginRefusal(new Error("550 [ACR04] Amazon AWS IP 3.80.0.1 may not use this server")));
  assert(!isOriginRefusal(new Error("535 5.7.8 Authentication credentials invalid")));
  assert(!isOriginRefusal(null));
});

Deno.test("originRefusalText names the address page and the setting, without em dashes", () => {
  const text = originRefusalText("https://mcpemails.com");
  assert(text.includes(`https://mcpemails.com${CONNECTION_ADDRESSES_PATH}`));
  assert(text.includes("Through our fixed address"));
  assert(!text.includes("—"));
});

Deno.test("appendOriginRefusal: errors only, once", () => {
  const ok = { result: { isError: false, content: [{ type: "text", text: "done" }] } };
  assertEquals(appendOriginRefusal(ok, "https://mcpemails.com"), false);
  assertEquals(ok.result.content.length, 1);

  const err = { result: { isError: true, content: [{ type: "text", text: "Not sent." }] } };
  assertEquals(appendOriginRefusal(err, "https://mcpemails.com"), true);
  assertEquals(err.result.content.length, 2);
  assertEquals(appendOriginRefusal(err, "https://mcpemails.com"), false, "never twice");
  assertEquals(err.result.content.length, 2);
});

Deno.test("index.ts wiring: every IMAP connect and the SMTP send carry the route", async () => {
  const index = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const connects = index.match(/ImapClient\.connect\(\{[\s\S]*?\}\)/g) ?? [];
  assert(connects.length > 0);
  for (const call of connects) assert(call.includes("relayMode: await inboxRelayMode(inbox.id)"), call);
  const send = index.slice(index.indexOf("await sendViaSmtp("), index.indexOf("await sendViaSmtp(") + 400);
  assert(send.includes("relayMode: await inboxRelayMode(inbox.id)"));
  assert(index.includes("if (logCtx.originRefused) appendOriginRefusal(toolResult, APP_URL);"));
  assert(!/INBOX_SELECT_COLUMNS =[^;]*relay_mode/.test(index), "relay_mode never joins the shared inbox select");
});
