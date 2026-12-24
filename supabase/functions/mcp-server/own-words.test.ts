// The readers of user text behind every edit: they lose nothing, always finish,
// and do not slow down with the square of the length.

import { assert, assertEquals } from "jsr:@std/assert@1";
import { htmlHasFormatting, hasMarkdownSyntax, mergeTextEditIntoHtml, textPartMatchingHtml } from "./html-text-merge.ts";
import { endOf, ownWords, plainWords, replyQuoteHtml, sourceOf, textCut, wordsToHtml } from "./own-words.ts";
import { attributionSender, bodyKeepingQuote, comparableQuote, quotedHtmlStart, splitQuotedText } from "./quoted-reply.ts";
import { applyReplyForwardSignature, applySignature, heldReplyForwardArgs, plainTextBodyToHtml, rebuildHtmlKeepingSignature, storedSignatureBlockOf } from "./signature-compose.ts";
import { textToHtmlFragment } from "./outlook-graph.ts";
import { normalizePreview, stripHtmlToText } from "./text-extract.ts";
import { splitDraft } from "../client-api/draft-split.ts";

const INBOX = { signature_enabled: true, signature_text: "Ann\nExample AS", signature_html: "<p>Ann<br>Example AS</p>" };
const PIECES = ["\n", "\r\n", "\r", " ", "\t", "\u00a0", ">", "> ", "-- ", "\n\n-- \n", "--", "Ann", "Hello there", "é🎄", "&", "&amp;", "&#39;", "&nbsp;",
  "On Mon, 7 Sep 2026 17:32, Bea <bea@example.com> wrote:", "Den 7. sep. 2026 kl. 17:32 skrev Bea:", "On Monday", " wrote:", "-----Original Message-----",
  "________________", "From: Bea", "Sent: Monday", "Subject: Plan", "<", "<br>", "<br/>\n", "<p>", "</p>", "<div>", "</div>", "<a href=\"https://example.com\">", "</a>",
  '<div class="mcpemails-signature">', '<div class="gmail_quote">', '<blockquote type="cite">', "</blockquote>", '<div style="white-space:pre-wrap">',
  '<hr tabindex="-1">', '<div id="divRplyFwdMsg">', "<html><head></head><body>", "</body></html>", "<!--", "-->", "<style>", "</style>", "<b", '"', "'", "https://example.com", "(", ")", "[", "."];

/** Same numbers every run. */
function random(seed: number) {
  return (n: number) => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
    return ((seed ^ (seed >>> 13)) >>> 0) % n;
  };
}

function everyReader(text: string, html: string) {
  for (const part of [text, html]) {
    const split = splitQuotedText(part);
    if (split) assertEquals(split.head + split.quote, part);
    quotedHtmlStart(part);
    comparableQuote(part);
    attributionSender(part);
    assert(textCut(part) <= part.length);
    htmlHasFormatting(part);
    hasMarkdownSyntax(part);
    storedSignatureBlockOf(part);
    const own = ownWords(part);
    if (own) {
      assert(own.from <= own.to && own.to <= own.keptAt && own.keptAt <= part.length, JSON.stringify([part, own]));
      const plain = plainWords(part.slice(own.from, own.to));
      if (plain !== null) {
        const words = part.slice(own.from, own.to);
        for (const n of [0, plain.length >> 1, plain.length]) {
          const at = sourceOf(words, n);
          assertEquals((plainWords(words.slice(0, at)) ?? "") + (plainWords(words.slice(at)) ?? ""), plain);
        }
      }
    }
  }
  normalizePreview(text);
  stripHtmlToText(html);
  endOf(text, html);
  textPartMatchingHtml(text, html);
  mergeTextEditIntoHtml(html, text, "New " + text);
  rebuildHtmlKeepingSignature(text, INBOX, html, text);
  bodyKeepingQuote(text, undefined, { text: html, html }, (p) => applySignature(p, INBOX), plainTextBodyToHtml);
  const draft = splitDraft(text, html);
  if (draft) {
    const next = draft.compose("New");
    assert((next.html ?? next.text).includes("New"));
    // An HTML part is never dropped, only an empty one is none.
    assertEquals(next.html !== undefined, html !== "", JSON.stringify([text, html]));
  }
  splitDraft(text, null)!.compose("New");
}

Deno.test("random text and HTML: nothing is lost and every reader finishes", () => {
  const pick = random(20261224);
  const started = performance.now();
  for (let i = 0; i < 6000; i++) {
    const make = () => Array.from({ length: pick(14) }, () => PIECES[pick(PIECES.length)]).join("");
    const text = make();
    const before = performance.now();
    everyReader(text, pick(3) ? make() : wordsToHtml(text) + make());
    assert(performance.now() - before < 1000, "slow: " + JSON.stringify(text));
  }
  assert(performance.now() - started < 60_000);
});

Deno.test("a long run of any one thing is read in a moment", () => {
  const more = ["<a ", '<a "', "<a \"'", "<title></title>", '<div class="mcpemails-signature"><div ', "<p><br>", "<!--x-->", "<body ", '<div class="', "a.", ").", "[", "\n>", "\n> a\nb", "\n\n",
    "\n-----Original Message-----\n", "\nFrom: a", "On a wrote:", "Ann\nExample AS\n", "\n\n-- \n", '<a href="https://example.com/1">View</a> '];
  for (const piece of [...PIECES, ...more]) {
    for (const [first, last] of [["", ""], ["Hi", "end"], [">", '"\'>']]) {
      const long = first + piece.repeat(Math.ceil(60_000 / piece.length)) + last;
      const before = performance.now();
      everyReader(long, long);
      const ms = performance.now() - before;
      assert(ms < 4000, `${JSON.stringify(piece)} took ${Math.round(ms)} ms`);
    }
  }
});

Deno.test("a reply's HTML quote says what its text quote says, and is known as one", () => {
  const html = "Hi" + replyQuoteHtml("Bea <bea@example.com>", "Mon, 7 Sep 2026", "One & <two>\r\n\r\nThree");
  assertEquals(html.slice(quotedHtmlStart(html)),
    '<div class="moz-cite-prefix">On Mon, 7 Sep 2026, Bea &lt;bea@example.com&gt; wrote:</div>\n' +
      '<blockquote type="cite" style="margin:0 0 0 0.8ex;border-left:1px solid #ccc;padding-left:1ex">One &amp; &lt;two&gt;<br>\n<br>\nThree</blockquote>');
  assertEquals(html.slice(0, ownWords(html)!.to), "Hi");
});

Deno.test("text for Exchange has line breaks of its own", () => {
  assertEquals(textToHtmlFragment("a\nb\r\n\r\n<c>  d"), '<div style="white-space:pre-wrap">a<br>b<br><br>&lt;c&gt;  d</div>');
});

Deno.test("an Outlook reply keeps a formatted signature; other text-only replies stay text", () => {
  const link = { ...INBOX, signature_html: '<p>Ann <a href="https://example.com/x">Site</a></p>', signature_text: null, signature_reply_mode: "always" as const };
  const held = heldReplyForwardArgs({ message_id: "m", body: "Hi\n<you>" }, link, null, { html: true });
  assertEquals([held.body, held.html_body],
    ["Hi\n<you>\n\n-- \nAnn Site", 'Hi<br>\n&lt;you&gt;\n<div class="mcpemails-signature"><p>Ann <a href="https://example.com/x">Site</a></p></div>']);
  assertEquals("html_body" in heldReplyForwardArgs({ message_id: "m", body: "Hi" }, link, null), false);
  // Nothing formatted to keep, and an opt-out.
  assertEquals(applyReplyForwardSignature({ body: "Hi" }, { ...link, signature_html: null, signature_text: "Ann" }, { html: true }), { body: "Hi\n\n-- \nAnn" });
  assertEquals(applyReplyForwardSignature({ body: "Hi" }, link, { html: true, include_signature: false }), { body: "Hi" });
  assertEquals(applyReplyForwardSignature({ body: "Hi", htmlBody: "<p>Hi</p>" }, link, { html: true }).htmlBody!.startsWith("<p>Hi</p>\n<div"), true);
});
