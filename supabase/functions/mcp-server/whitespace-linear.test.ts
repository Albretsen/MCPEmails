// ---------------------------------------------------------------------------
// Text a sender controls is trimmed in linear time.
//
// `/[ \\t]+$/` and its relatives are retried from every position of a blank run
// that does not end the string, so an 82 KB mail of spaces cost two seconds of
// CPU. Each case here took seconds to minutes before 2026-12-22. The bound is
// generous so a busy CI machine cannot fail it, and far below the old cost.
//
// Run: deno test --allow-read --allow-env supabase/functions/mcp-server/whitespace-linear.test.ts
// ---------------------------------------------------------------------------

import { assert, assertEquals } from "jsr:@std/assert@1";
import { vcfToText } from "./extract/calendar.ts";
import { tidyText } from "./extract/types.ts";
import { decodeEncodedWords, parseEmailJoined, trimChars } from "./mime.ts";
import { comparableQuote, quotedHtmlStart, quotedTextLine } from "./quoted-reply.ts";
import { stripHtmlToText } from "./text-extract.ts";

const RUN = 200_000;
const LIMIT_MS = 1_500;

function timed<T>(name: string, fn: () => T): T {
  const start = performance.now();
  const value = fn();
  const ms = performance.now() - start;
  assert(ms < LIMIT_MS, `${name} took ${Math.round(ms)} ms`);
  return value;
}

Deno.test("trimChars trims only the given characters, at both ends", () => {
  assertEquals(trimChars("  a b\t ", " \t"), "a b");
  assertEquals(trimChars("\u00a0a\u00a0", " \t"), "\u00a0a\u00a0");
  assertEquals(trimChars("   ", " "), "");
  assertEquals(trimChars("", " "), "");
  assertEquals(trimChars("a", " "), "a");
});

Deno.test("a mail body and headers with a long blank run parse in linear time", () => {
  const blanks = " ".repeat(RUN);
  const part = `Content-Type: text/plain\r\n\r\n${blanks}x\r\n`;
  const mail = `From: a@example.com\r\nX-Pad: a${blanks}b\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n` +
    `--b\r\n${part}--b\r\n${part}--b--\r\n`;
  const parsed = timed("parseEmailJoined", () => parseEmailJoined(mail, stripHtmlToText));
  assert(JSON.stringify(parsed).includes("x"));
});

Deno.test("tidyText is linear and still collapses", () => {
  assertEquals(tidyText("a  \t| b \t\n\n\n\nc  "), "a | b\n\nc");
  assertEquals(tidyText("a |  \nb"), "a\nb");
  timed("tidyText", () => tidyText(`a${" ".repeat(RUN)}b`));
});

Deno.test("a vCard file of N lines is scanned once", () => {
  const card = (names: string) => `BEGIN:VCARD\r\n${names}END:VCARD\r\n`;
  assert(vcfToText(card("N:Doe;Jo\r\n"), 10_000).text.includes("Name: Jo Doe"));
  assert(!vcfToText(card("N:Doe;Jo\r\nFN:Jo D\r\n"), 10_000).text.includes("Jo Doe"));
  timed("vcfToText", () => vcfToText(card("N:;\r\n".repeat(60_000)), 10_000));
});

Deno.test("quotedTextLine is linear and finds the same quote", () => {
  assertEquals(quotedTextLine("Hi\n\n> a\n>\n\n> b\n"), 2);
  assertEquals(quotedTextLine("Hi\n> a\nnot quoted"), -1);
  assertEquals(quotedTextLine("Hi\nOn Monday, Jo wrote:\n> a"), 1);
  assertEquals(quotedTextLine("> a\nmine\n> b"), 2);
  assertEquals(quotedTextLine("Hi\n\n"), -1);
  assertEquals(timed("quotedTextLine", () => quotedTextLine("> a\n".repeat(60_000) + "end")), -1);
  timed("comparableQuote", () => comparableQuote(`a${" ".repeat(RUN)}b`));
});

Deno.test("encoded words with a long blank run decode in linear time", () => {
  assertEquals(decodeEncodedWords("=?utf-8?Q?a?=\r\n =?utf-8?Q?b?= \t=?utf-8?Q?c?= d"), "abc d");
  timed("decodeEncodedWords", () => decodeEncodedWords(`=?utf-8?Q?a?=${" ".repeat(RUN)}b`));
});

Deno.test("a quote marker is found, and unclosed tags do not make the search quadratic", () => {
  assertEquals(quotedHtmlStart('<p>Hi</p><div dir="ltr" class="x gmail_quote">'), 9);
  assertEquals(quotedHtmlStart('<blockquote type="cite">'), 0);
  assertEquals(timed("quotedHtmlStart", () => quotedHtmlStart("<div ".repeat(50_000))), -1);
  timed("comparableQuote newlines", () => comparableQuote(`a${"\n".repeat(RUN)}b`));
});
