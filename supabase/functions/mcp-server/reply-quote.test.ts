// ---------------------------------------------------------------------------
// A reply has the quoted original once in each part, below the signature,
// whichever parts the caller wrote it in (staging, 2026-12-24).
//
// Units first, then every combination through the real handlers over the fake
// Gmail, Graph and IMAP networks. Every address is a reserved example domain.
// ---------------------------------------------------------------------------

import { assert, assertEquals } from "jsr:@std/assert@1";
import { ImapClient } from "./imap-client.ts";
import { FakeImapServer, fakeTextMessage } from "./imap-fake-server.ts";
import { parseEmail } from "./mime.ts";
import * as harness from "./provider-call-harness.ts";
import { needsHtml, signAboveQuote, splitCallerQuote } from "./reply-quote.ts";
import { applySignature, heldReplyForwardArgs, heldSchedulePayload } from "./signature-compose.ts";
import { stripHtmlToText } from "./text-extract.ts";

const server = await import("./index.ts");
type Row = Record<string, unknown>;

const LINKED = '<p>Ann <b>Example</b><br><a href="https://example.com/x">Site</a></p>';
const SIGNATURE = { signature_enabled: true, signature_text: null, signature_html: LINKED, signature_reply_mode: "first_only" };
const SAID = "On Mon, 21 Dec 2026 10:00:00 +0000, Partner <partner@example.com> wrote:";
const SAID_HTML = SAID.replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const TEXT_QUOTE = `\n\n${SAID}\n> Original line one.\n>\n> Original line two.`;
const HTML_QUOTES: Record<string, string> = {
  "cite, attribution above it": `<p>${SAID_HTML}</p><blockquote type="cite"><p>Original line one.</p><p>Original line two.</p></blockquote>`,
  "cite, no attribution": '<blockquote type="cite"><p>Original line one.</p><p>Original line two.</p></blockquote>',
  gmail_quote: `<br><div class="gmail_quote"><div dir="ltr" class="gmail_attr">${SAID_HTML}<br></div><blockquote class="gmail_quote" style="margin:0"><p>Original line one.</p><p>Original line two.</p></blockquote></div>`,
  "moz-cite-prefix": `<div class="moz-cite-prefix">${SAID_HTML}<br></div>\n<blockquote type="cite">Original line one.<br><br>Original line two.</blockquote>`,
  "plain blockquote under the attribution": `<p>${SAID_HTML}</p>\n<blockquote>Original line one.<br><br>Original line two.</blockquote>`,
  "attribution in the message's own div": `<br>${SAID_HTML}<br><blockquote>Original line one.<br><br>Original line two.</blockquote>`,
  outlook: '<hr><div id="divRplyFwdMsg"><b>From:</b> Partner<br><b>Sent:</b> Monday<br><b>Subject:</b> Plan</div><div><p>Original line one.</p><p>Original line two.</p></div>',
};
const count = (text: string, part: string) => text.split(part).length - 1;

/** Words, signature, quote, in that order and each once. */
function once(part: string, name: string, words = "Sounds good.") {
  for (const each of [words, "Example", "Original line one", "Original line two"]) assertEquals(count(part, each), 1, `${name}: "${each}" once in\n${part}`);
  assert(part.indexOf(words) < part.indexOf("Example") && part.indexOf("Example") < part.indexOf("Original line one"), `${name}: order in\n${part}`);
  assert(count(part, "wrote:") <= 1, name);
}
const sign = (p: { textBody: string; htmlBody?: string }) => applySignature(p, SIGNATURE);

for (const [name, quote] of Object.entries(HTML_QUOTES)) {
  Deno.test(`a caller's HTML quote is kept once, under the signature: ${name}`, () => {
    for (const [open, close] of [["", ""], ["<div>", "</div>"], ["<html><body>", "</body></html>"]]) {
      const html = `${open}<p>Sounds good.</p>${quote}${close}`;
      for (const text of ["Sounds good.", "Sounds good." + TEXT_QUOTE, `Sounds good.\n\n${SAID}\n\nOriginal line one.\n\nOriginal line two.`,
        "Sounds good.\n\nOriginal line one.\n\nOriginal line two.", stripHtmlToText(html)]) {
        const reply = splitCallerQuote(text, html);
        assertEquals(reply.text, "Sounds good.");
        const out = signAboveQuote(reply, sign);
        once(out.htmlBody!, "HTML");
        once(out.textBody, "text");
        assert(/\n> Original line one\.\n>\n> Original line two\.$/.test(out.textBody) || name === "outlook", out.textBody);
        assertEquals(count(out.htmlBody!, "<div") + count(out.htmlBody!, "<p"), count(out.htmlBody!, "</div>") + count(out.htmlBody!, "</p>"));
        // An approved copy is read again when it is sent, and nothing in it moves.
        assertEquals(signAboveQuote(splitCallerQuote(out.textBody, out.htmlBody), (p) => p), out);
      }
    }
  });
}

Deno.test("a quote in the text only is written for the HTML too, unless that says it already", () => {
  const plain = splitCallerQuote("Sounds good." + TEXT_QUOTE, undefined);
  assertEquals([plain.text, plain.html, plain.quote!.text], ["Sounds good.", undefined, TEXT_QUOTE]);
  for (const html of ["<p>Sounds good.</p>", `<p>Sounds good.</p><p>${SAID_HTML}<br>&gt; Original line one.<br>&gt;<br>&gt; Original line two.</p>`]) {
    const out = signAboveQuote(splitCallerQuote("Sounds good." + TEXT_QUOTE, html), sign);
    once(out.htmlBody!, "HTML");
    once(out.textBody, "text");
  }
});

Deno.test("what is not the quote of the original stays where the caller put it", () => {
  for (const [text, html] of [
    ["You asked:\n> Can you come Friday?", "<p>You asked:</p><blockquote>Can you come Friday?</blockquote>"],
    ["Run this:\n\n> npm test", undefined],
    ["Yes, on Monday.", "<p>Yes, on Monday.</p>"],
    ["On Monday Ann wrote:\nI disagree.", undefined],
  ] as const) assertEquals(splitCallerQuote(text, html), { text, ...(html ? { html } : {}), quote: null });
  // Answers between the quoted lines: no second quote, and nothing is moved.
  const html = '<blockquote type="cite">Friday?</blockquote><p>Yes</p><blockquote type="cite">Noon?</blockquote><p>No</p>';
  for (const text of ["> Friday?\nYes\n> Noon?\nNo", "Friday?\nYes\nNoon?\nNo"]) {
    assertEquals(splitCallerQuote(text, html), { text, html, quote: { text: "", html: "" } });
  }
  assertEquals(splitCallerQuote("Yes and no", html).text, stripHtmlToText(html));
  // The person's own line of that kind, above another quote.
  const reply = splitCallerQuote("On Friday Bea wrote:\nshe is ill.", "<p>On Friday Bea wrote:<br>she is ill.</p>" + HTML_QUOTES.gmail_quote);
  assertEquals(reply.text, "On Friday Bea wrote:\nshe is ill.");
});

Deno.test("which signatures need HTML", () => {
  assertEquals([LINKED, '<p><img src="https://example.com/a.png"></p>', '<p style="color:red">Ann</p>', "<p>Ann<br>Example AS</p>", "", null].map(needsHtml),
    [true, true, true, false, false, false]);
});

Deno.test("reading a caller's quote loses nothing and stays quick on any input", () => {
  const pieces = ["\n", "\n\n", "> ", ">", "Hi", SAID, "<br>", "<p>", "</p>", "<div>", "</div>", "<blockquote>", '<blockquote type="cite">', "</blockquote>",
    '<div class="gmail_quote">', '<div class="moz-cite-prefix">', '<div id="divRplyFwdMsg">', "<hr>", SAID_HTML, "&nbsp;", "</body></html>", "Original", "wrote:"];
  let seed = 11;
  const pick = (n: number) => (seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) % 65521 % n;
  const some = () => Array.from({ length: pick(12) }, () => pieces[pick(pieces.length)]).join("");
  const letters = (s: string) => s.replace(/[\s>]+/g, "");
  for (let i = 0; i < 5000; i++) {
    const text = some();
    const html = pick(4) ? some() : undefined;
    const reply = splitCallerQuote(text, html);
    const out = signAboveQuote(reply, (p) => p);
    if (html && reply.quote) assertEquals(letters(stripHtmlToText(out.htmlBody ?? "")).startsWith(letters(stripHtmlToText(html))), true, JSON.stringify([text, html, out]));
    if (!html) assertEquals(letters(out.textBody), letters(text));
  }
  for (const piece of [...pieces, "<", "<p ", "&"]) {
    const long = piece.repeat(Math.ceil(100_000 / piece.length));
    const before = performance.now();
    for (const html of [undefined, long, "Hi" + long + "x"]) splitCallerQuote(long, html);
    splitCallerQuote("Hi" + TEXT_QUOTE, long);
    assert(performance.now() - before < 4000, piece);
  }
});

// ── through the handlers ────────────────────────────────────────────────────

const GRAPH = "https://graph.microsoft.com/v1.0";
const KEY = { ...harness.API_KEY, scopes: [...harness.API_KEY.scopes, "manage:drafts"] };
const ORIGINAL = "Original line one.\n\nOriginal line two.";
const QUOTED_HTML = `<p>Sounds good.</p>${HTML_QUOTES.gmail_quote}`;
const CALLS: Record<string, Row> = {
  "no quote, text only": { body: "Sounds good." },
  "no quote, both parts": { body: "Sounds good.", html_body: "<p>Sounds good.</p>" },
  "quote in the text only": { body: "Sounds good." + TEXT_QUOTE },
  "quote in the text, HTML without": { body: "Sounds good." + TEXT_QUOTE, html_body: "<p>Sounds good.</p>" },
  "quote in the HTML only": { body: "Sounds good.", html_body: QUOTED_HTML },
  "quote in both": { body: "Sounds good." + TEXT_QUOTE, html_body: QUOTED_HTML },
};

function partsOf(raw: string) {
  const { text, html } = parseEmail(raw);
  return { text: (text ?? "").replace(/\r\n/g, "\n"), html: html ?? "" };
}

const source = {
  id: "src-1", threadId: "t-1", from: "Partner <partner@example.com>", to: "owner@gmail-harness.example", subject: "Plan", text: ORIGINAL,
} as harness.FakeGmailMessage;

/** What Gmail was given: a draft's or a sent message's raw. */
async function overGmail(tool: string, args: Row, key: Row = KEY, box: Row = {}) {
  const written: string[] = [];
  const inbox = await harness.inboxRow("gmail", { ...SIGNATURE, ...box });
  const { value, world } = await harness.runTool(inbox, (call) => {
    if (call.method === "POST") {
      const body = JSON.parse(call.body!);
      const raw = String(body.raw ?? body.message?.raw).replace(/-/g, "+").replace(/_/g, "/");
      written.push(new TextDecoder().decode(Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))));
      return harness.json({ id: "new-1", threadId: "t-1", message: { id: "new-1", threadId: "t-1" } });
    }
    return harness.json(call.url.includes("format=raw") ? harness.gmailRaw(source) : harness.gmailFull(source));
  }, () => server.dispatchExecutor(tool, { inbox_id: harness.INBOX_ID, message_id: "src-1", ...args }, key as typeof harness.API_KEY));
  return { written, value, world };
}

async function overOutlook(tool: string, args: Row, original: "html" | "text") {
  let stored = original === "html"
    ? { contentType: "html", content: `<html><body>${HTML_QUOTES.outlook}</body></html>` }
    : { contentType: "text", content: "\r\n________________________________________\r\nFrom: Partner\r\nSent: Monday\r\nSubject: Plan\r\n\r\nOriginal line one.\r\n\r\nOriginal line two.\r\n" };
  const deleted: string[] = [];
  const inbox = await harness.inboxRow("outlook", SIGNATURE);
  const { value } = await harness.runTool(inbox, (call) => {
    const path = call.url.slice(GRAPH.length);
    if (call.method === "PATCH") stored = JSON.parse(call.body!).body ?? stored;
    if (call.method === "DELETE") {
      deleted.push(path);
      return new Response(null, { status: 204 });
    }
    if (path.endsWith("/send")) return new Response(null, { status: 202 });
    if (path.includes("/attachments")) {
      return harness.json({ value: [{ id: "logo", name: "logo.png", isInline: true, size: 1, contentType: "image/png" }, { id: "file", name: "a.pdf", isInline: false, size: 1, contentType: "application/pdf" }] });
    }
    const person = { emailAddress: { name: "Partner", address: "partner@example.com" } };
    return harness.json({ id: "draft-1", isDraft: true, conversationId: "c", subject: "Re: Plan", body: stored, from: person, replyTo: [], toRecipients: [person], ccRecipients: [], bccRecipients: [] },
      call.method === "POST" ? 201 : 200);
  }, () => server.dispatchExecutor(tool, { inbox_id: harness.INBOX_ID, message_id: "orig-1", ...args }, KEY as typeof harness.API_KEY));
  return { stored, deleted, value };
}

for (const [name, args] of Object.entries(CALLS)) {
  Deno.test(`Gmail draft_reply and email_reply, ${name}: one quote in each part, under the signature`, async () => {
    for (const tool of ["draft_reply", "email_reply"]) {
      const { written, value } = await overGmail(tool, args);
      assertEquals([value?.logStatus, written.length], ["success", 1], JSON.stringify(value?.result));
      const { text, html } = partsOf(written[0]);
      once(text, `${tool} text`);
      once(html, `${tool} HTML`);
      assert(html.includes('href="https://example.com/x"'), "the signature keeps its link");
      assert(/\n> Original line one\.\n>\n> Original line two\.$/.test(text.trimEnd()), text);
    }
  });

  Deno.test(`Outlook draft_reply and email_reply, ${name}: one quote, under the signature`, async () => {
    for (const tool of ["draft_reply", "email_reply"]) {
      for (const original of ["html", "text"] as const) {
        const { stored, deleted, value } = await overOutlook(tool, args, original);
        assertEquals(value?.logStatus, "success", JSON.stringify(value?.result));
        assertEquals(stored.contentType, "HTML");
        once(stored.content, `${tool}, ${original} original`);
        // The pictures of a quote that is gone go too, files never.
        assertEquals(deleted.map((path) => path.split("/").at(-1)), name.startsWith("quote") ? ["logo"] : []);
      }
    }
  });

  Deno.test(`held email_reply, ${name}: what is approved goes out, with one quote in each part`, async () => {
    const held = heldReplyForwardArgs({ message_id: "src-1", ...args }, SIGNATURE, null, { html: "formatted" });
    assert(String(held.html_body).includes('href="https://example.com/x"'));
    const { written, value } = await overGmail("email_reply", held, { ...KEY, internalApprovalDispatch: true });
    assertEquals(value?.logStatus, "success", JSON.stringify(value?.result));
    const { text, html } = partsOf(written[0]);
    once(text, "text");
    once(html, "HTML");
    assert(text.startsWith(String(held.body)) && html.startsWith(String(held.html_body)), "the approved parts, unchanged");
    if (name.startsWith("quote")) assertEquals([text.trimEnd(), html.trimEnd()], [held.body, held.html_body]);
  });

  Deno.test(`IMAP draft_reply, ${name}: one quote in each part, under the signature`, async () => {
    const connect = ImapClient.connect;
    const saved: string[] = [];
    try {
      const message = fakeTextMessage(5, { body: ORIGINAL } as never);
      ImapClient.connect = () => {
        const client = new FakeImapServer({ mailboxes: [{ name: "INBOX", messages: [message] }, { name: "Drafts", attrs: ["\\Drafts"], messages: [] }] }).client();
        const fetchRaw = client.fetchMessageRaw.bind(client);
        client.fetchMessageRaw = async (...a: Parameters<typeof fetchRaw>) => {
          const found = await fetchRaw(...a);
          return found && { ...found, raw: `From: Partner <partner@example.com>\r\nTo: owner@example.com\r\nSubject: Plan\r\nMessage-ID: <m5@example.com>\r\nDate: Mon, 21 Dec 2026 10:00:00 +0000\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${ORIGINAL.replace(/\n/g, "\r\n")}` };
        };
        client.appendWithFlags = (_folder, mime) => {
          saved.push(typeof mime === "string" ? mime : new TextDecoder().decode(mime));
          return Promise.resolve({ ok: true, uid: 42 });
        };
        return Promise.resolve(client);
      };
      const inbox = await harness.inboxRow("gmail", { provider: "imap", email_address: "owner@example.com", imap_host: "imap.example.com", imap_port: 993, imap_security: "tls",
        imap_password: await harness.encryptToken("fake"), ...SIGNATURE });
      const { value } = await harness.runTool(inbox, () => {
        throw new Error("Unexpected provider request");
      }, () => harness.executeCreateReplyDraft({ message_id: "INBOX:5", ...args }, KEY));
      assertEquals([value?.logStatus, saved.length], ["success", 1], JSON.stringify(value?.result));
      const { text, html } = partsOf(saved[0]);
      once(text, "text");
      once(html, "HTML");
    } finally {
      ImapClient.connect = connect;
    }
  });
}

Deno.test("a reply whose signature is plain words stays a text message", async () => {
  const { written } = await overGmail("email_reply", { body: "Sounds good." }, KEY, { signature_html: "<p>Ann Example</p>" });
  const { text, html } = partsOf(written[0]);
  assertEquals([html, text.startsWith("Sounds good.\n\n-- \nAnn Example\n\nOn ")], ["", true]);
});

Deno.test("a scheduled reply is signed above the quote its caller wrote; other schedules as before", () => {
  const signed = heldSchedulePayload({ body: "Sounds good.", html_body: QUOTED_HTML, in_reply_to: "<m@example.com>" }, SIGNATURE);
  once(String(signed.body), "text");
  once(String(signed.html_body), "HTML");
  const other = heldSchedulePayload({ body: "Sounds good.", html_body: QUOTED_HTML }, SIGNATURE);
  assertEquals(other.html_body, `${QUOTED_HTML}\n<div class="mcpemails-signature">${LINKED}</div>`);
});
