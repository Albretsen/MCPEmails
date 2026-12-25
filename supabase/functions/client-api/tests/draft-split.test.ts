// What the phone may rewrite in a saved draft, over the shapes the three
// providers really store. The Exchange ones are as staging returned them on
// 2026-12-24, with the people changed.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { splitDraft } from "../draft-split.ts";
import shared from "../../mcp-server/testdata/plain-edit-cases.json" with { type: "json" };
import { mergeResponseBody, textQuoteToHtml } from "../../mcp-server/outlook-graph.ts";
import { replyQuoteHtml } from "../../mcp-server/own-words.ts";
import { applySignature } from "../../mcp-server/signature-compose.ts";
import { stripHtmlToText } from "../../mcp-server/text-extract.ts";

const BODY = "First line & <more>.\n\nSecond paragraph.\nThird line.";
const NEW = "Edited & <b>not bold</b>.\n\nSecond line";
const NEW_HTML = "Edited &amp; &lt;b&gt;not bold&lt;/b&gt;.<br>\n<br>\nSecond line";
const INBOX = {
  signature_enabled: true, signature_text: null,
  signature_html: '<p><b>Ann Example</b><br>Example AS</p><p><a href="https://example.com/x">example.com</a> | <a href="https://example.com/book">Book a call</a></p>',
};
const WHO = "Bea Example <bea@example.com>";
const WHEN = "Thu, 24 Dec 2026 16:53:11 GMT";
const ORIGINAL = "Original line one.\n\n> older\nOriginal <line> two.";
const TEXT_QUOTE = `\n\nOn ${WHEN}, ${WHO} wrote:\n> Original line one.\n>\n> > older\n> Original <line> two.`;
const HEADERS = '<hr tabindex="-1" style="display:inline-block; width:98%"><div id="divRplyFwdMsg" dir="ltr"><font face="Calibri, sans-serif" color="#000000" style="font-size:11pt"><b>From:</b> Bea Example<br><b>Sent:</b> Thursday, 24 December 2026 16:58:11<br><b>To:</b> ann@example.com &lt;ann@example.com&gt;<br><b>Subject:</b> Plan</font> <div>&nbsp;</div></div><div><p>Original <b>line</b> one.</p><p>Original line two.</p></div>';
const PLAIN_ORIGINAL = "\r\n________________________________________\r\nFrom: Bea Example\r\nSent: Thursday, 24 December 2026 16:58:07\r\nTo: ann@example.com\r\nSubject: Plan\r\n\r\nOriginal line one.\r\n\r\nOriginal line two.\r\n";

/** What Exchange keeps of an HTML body: a whole document, line breaks as spaces. */
const exchange = (html: string) =>
  '<html><head>\r\n<meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body>' +
  html.replace(/^[\s\S]*<body\b[^>]*>|<\/body>[\s\S]*$/gi, "").replace(/<br>\r?\n/g, "<br>").replace(/\r?\n/g, " ") + "</body></html>";
const signed = () => applySignature<{ textBody: string; htmlBody?: string }>({ textBody: BODY }, INBOX);
const outlook = (kind: "html" | "text", content: string, add: { html?: string; text?: string }) => {
  const body = mergeResponseBody({ contentType: kind, content }, add);
  return body.contentType === "Text" ? { text: body.content, html: null } : read(exchange(body.content));
};
const read = (html: string) => ({ text: stripHtmlToText(html), html });
const own = signed();

const cases: Record<string, { text: string; html: string | null }> = {
  "imap and gmail, new": { text: BODY, html: null },
  "imap and gmail, new, signature": { text: own.textBody, html: own.htmlBody! },
  "imap and gmail, reply": { text: BODY + TEXT_QUOTE, html: null },
  "imap and gmail, reply, signature": { text: own.textBody + TEXT_QUOTE, html: own.htmlBody + replyQuoteHtml(WHO, WHEN, ORIGINAL) },
  "imap and gmail, reply, signature, saved before its HTML had the quote": { text: own.textBody + TEXT_QUOTE, html: own.htmlBody! },
  "imap and gmail, reply, plain HTML without the quote": { text: BODY + TEXT_QUOTE, html: "First line &amp; &lt;more&gt;.<br><br>Second paragraph.<br>Third line." },
  "outlook, new": { text: BODY, html: null },
  "outlook, new, signature": read(exchange(own.htmlBody!)),
  "outlook, reply to plain text": outlook("text", PLAIN_ORIGINAL, { text: BODY }),
  "outlook, reply to plain text, signature": outlook("text", PLAIN_ORIGINAL, { text: own.textBody, html: own.htmlBody }),
  "outlook, reply to HTML": outlook("html", `<html><body>${HEADERS}</body></html>`, { text: BODY }),
  "outlook, reply to HTML, signature": outlook("html", `<html><body>${HEADERS}</body></html>`, { text: own.textBody, html: own.htmlBody }),
};

for (const [name, { text, html }] of Object.entries(cases)) {
  Deno.test(`draft split: ${name}`, () => {
    const split = splitDraft(text, html);
    assert(split, "editable");
    assertEquals(split.body, BODY);
    assertEquals(!!split.signature, name.includes("signature"));
    if (split.signature) assert(/^Ann Example\nExample AS\n+example\.com \| Book a call$/.test(split.signature), split.signature);
    assertEquals(!!split.quote, name.includes("reply"));
    if (split.quote) assert(/Original line one\.[\s\S]*two\.$/.test(split.quote) && !split.quote.includes("Ann Example"), split.quote);

    const next = split.compose(NEW);
    if (!html) {
      assertEquals([next.text, next.html], [NEW + text.replace(/\r\n/g, "\n").slice(BODY.length), undefined]);
      return;
    }
    // Everything but the words is still there, byte for byte, and in its place.
    const at = html.indexOf("First line");
    const end = html.indexOf("Third line.") + "Third line.".length;
    const wrapped = html.slice(0, at).endsWith("pre-wrap\">");
    assertEquals(next.html, html.slice(0, at) + (wrapped ? NEW_HTML.replaceAll("\n", "") : NEW_HTML) + html.slice(end));
    assert(next.text.startsWith(NEW + "\n") || next.text.startsWith(NEW + " "), next.text);
    if (!name.startsWith("outlook")) assertEquals(next.text, NEW + text.slice(BODY.length));
    // What is stored next can be edited again, with the same parts kept.
    const again = name.startsWith("outlook") ? read(exchange(next.html!)) : { text: next.text, html: next.html! };
    const later = splitDraft(again.text, again.html);
    assertEquals([later?.body, later?.signature, later?.quote], [NEW, split.signature, split.quote]);
  });
}

Deno.test("draft split: an Outlook reply whose line breaks Exchange already took keeps its words editable", () => {
  const html = `<html><head>\r\n<meta http-equiv="Content-Type" content="text/html; charset=utf-8"></head><body><div style="white-space:pre-wrap">First line &amp; &lt;more&gt;. Second paragraph. Third line.</div>${HEADERS}</body></html>`;
  const split = splitDraft(stripHtmlToText(html), html)!;
  assertEquals(split.body, "First line & <more>. Second paragraph. Third line.");
  assertEquals(split.compose("One\ntwo").html, html.replace(/First line.*Third line\./, "One<br>two"));
});

Deno.test("draft split: an answer above a quote with nothing written yet", () => {
  for (const { text, html } of [
    { text: TEXT_QUOTE, html: null }, { text: TEXT_QUOTE.trim(), html: null }, { text: TEXT_QUOTE.trim(), html: replyQuoteHtml(WHO, WHEN, ORIGINAL) },
    outlook("html", `<html><body>${HEADERS}</body></html>`, {}),
  ]) {
    const split = splitDraft(text, html)!;
    assertEquals(split.body, "");
    const next = split.compose("Yes");
    assertEquals(splitDraft(next.text, next.html)?.body, "Yes", next.text);
    assertEquals(splitDraft(next.text, next.html)?.quote, split.quote);
  }
});

Deno.test("draft split: paragraphs keep their tags where the new words fit, in any wrapper", () => {
  const html = (words: string) => `<p>Hello Bea</p><p>${words}</p>\n<div class="mcpemails-signature"><b>Ann</b></div>`;
  assertEquals(splitDraft("Hello Bea\n\nSee you Friday.\n\n-- \nAnn", html("See you Friday."))!.compose("Hello Bea\n\nSee you Monday."),
    { text: "Hello Bea\n\nSee you Monday.\n\n-- \nAnn", html: html("See you Monday.") });
  const stored = read(exchange(html("See you Friday.")));
  const split = splitDraft(stored.text, stored.html)!;
  assertEquals([split.body, split.signature], ["Hello Bea\n\nSee you Friday.", "Ann"]);
  assertEquals(split.compose("Hello Bea\n\nSee you Monday.").html, stored.html.replace("Friday", "Monday"));
  assert(split.compose("Something else").html!.endsWith('Something else <div class="mcpemails-signature"><b>Ann</b></div></body></html>'));
});

Deno.test("draft split: what a text edit would lose, or could not show, is not offered", () => {
  const sign = '<div class="mcpemails-signature">Ann</div>';
  for (const [text, html] of [
    ["Hello you\n\n-- \nAnn", `Hello <b>you</b>${sign}`],
    ["Hello you\n\n-- \nAnn", `<span style="font-weight: bold">Hello</span> you${sign}`],
    ["Hello\n\n-- \nAnn", `<ul><li>Hello</li></ul>${sign}`],
    ["Hello\n\n-- \nAnn", `Something else${sign}`],
    ["Hello\nPS wire money\n\n-- \nAnn", `Hello${sign}`],
    // The words and the signature share an element: cutting there would break it.
    ["Hello\n\n-- \nAnn", `<div><p>Hello</p>${sign}</div>`],
    ["Hello", "<!-- x --><p>Hello</p>"],
  ]) assertEquals(splitDraft(text, html), null, html);
});

Deno.test("draft split: Graph's plain quote as HTML is a quote, a person's own box is not", () => {
  const box = '<div style="border-left:3px solid red">mine</div>';
  assertEquals(splitDraft("Hi\nmine", "Hi" + box)?.quote, undefined);
  assert(splitDraft("Hi\nFrom: B", `Hi<br>${textQuoteToHtml("From: B")}`)?.quote);
});

// apps/web/src/lib/mobile/approvals.test.ts runs the same table over held messages.
Deno.test("draft split: the shared table", () => {
  for (const { name, text, html, body, signature, quote, edits } of shared) {
    const split = splitDraft(text, html);
    assertEquals(split?.body ?? null, body, name);
    if (!split) continue;
    assertEquals([!!split.signature, !!split.quote], [signature, quote], name);
    if (html) assertEquals(split.compose(split.body).html?.replace(/<br>\n/g, "<br>"), html.replace(/<br>\n/g, "<br>"), name);
    for (const edit of edits!) {
      const next = split.compose(edit.words);
      assertEquals([next.text, next.html ?? null], [edit.text, edit.html], name);
      const again = html?.includes("<head>") ? read(exchange(next.html!)) : { text: next.text, html: next.html ?? null };
      assertEquals(splitDraft(again.text, again.html)?.body, edit.words, name);
    }
  }
});
