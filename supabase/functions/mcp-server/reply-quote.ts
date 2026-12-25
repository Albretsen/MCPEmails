// ---------------------------------------------------------------------------
// reply-quote: the quoted original an assistant writes into its own reply
// ---------------------------------------------------------------------------
//
// WHY THIS EXISTS (staging, 2026-12-24). Every reply path adds the quoted
// original itself, and none looked whether the caller's `html_body` or `body`
// already had it. So the recipient got the original twice, and the signature,
// put at the end of the caller's part, landed under the first copy.
//
// The rule: a quote the caller wrote is kept as it is and no second one is
// added. It is only taken off while the signature goes in, so that ends up
// above it. Nothing the caller wrote is ever dropped, because a "quote" may be
// something else they meant to say. When only one part has the quote, the other
// gets the same one, so both parts say the same.
//
// PURE: string work only. Every scan moves in one direction over the message.
// ---------------------------------------------------------------------------

import { htmlHasFormatting } from "./html-text-merge.ts";
import { quoteBlockStart, quoteHtml, replyQuoteHtml } from "./own-words.ts";
import { attributionLines, quotedTextLine, splitQuotedText } from "./quoted-reply.ts";
import { EMAIL_HTML_MAX_LENGTH } from "./signature-sanitizer.ts";
import { stripHtmlToText } from "./text-extract.ts";

export interface CallerReply {
  /** The parts without the caller's quote. */
  text: string;
  html?: string;
  /** The quote for each part, or null when the caller wrote none and the server adds its own. */
  quote: { text: string; html: string } | null;
}

const BARE = /[\s\u00a0>]+/g;
const bare = (text: string) => text.replace(BARE, "");
const withoutLeadingBlanks = (text: string) => text.replace(/^(?:[ \t]*\r?\n)+/, "");
const showsNothing = (html: string) => !/<(?:img|hr|table)\b/i.test(html) && !bare(stripHtmlToText(html));

/** The end of the element that opens at `at`, or -1 when it never closes. */
function elementEnd(html: string, at: number): number {
  const name = /^<([a-z][a-z0-9]*)/i.exec(html.slice(at, at + 20))?.[1];
  if (!name) return -1;
  const tag = new RegExp(`<(/?)${name}\\b[^<>]*>`, "gi");
  tag.lastIndex = at;
  let depth = 0;
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return tag.lastIndex;
  }
  return -1;
}

/**
 * "On <date>, <name> wrote:" as the last line before `at`: where it starts, its
 * own markup, and the tag that closes an element the message shares with it.
 */
function attributionBefore(html: string, at: number): { from: number; inner: string; close: string } | null {
  const base = Math.max(0, at - 1500);
  let part = html.slice(base, at);
  const drop = () => {
    const m = /(?:\s|<br\s{0,3}\/?>)$/i.exec(part.slice(-12));
    if (m) part = part.slice(0, -m[0].length);
    return !!m;
  };
  while (drop());
  const close = /<\/(p|div)>$/i.exec(part)?.[0];
  if (close) part = part.slice(0, -close.length);
  while (drop());
  let opened = 0;
  let inside = 0;
  for (const m of part.matchAll(/<(\/?)(p|div|br|blockquote|td|li|body)\b[^<>]*>/gi)) {
    opened = m[1] || !/^(?:p|div)$/i.test(m[2]) ? -1 : m.index;
    inside = m.index + m[0].length;
  }
  const inner = part.slice(inside);
  const line = stripHtmlToText(inner).replace(/\s+/g, " ").trim();
  if (!line || attributionLines([line]) !== 1) return null;
  // Its whole element, when that opens and closes here.
  return close && opened >= 0
    ? { from: base + opened, inner, close: "" }
    : { from: base + inside, inner, close: close ?? "" };
}

interface HtmlQuote {
  head: string;
  quote: string;
  /** Closing tags around the quote. */
  after: string;
}

/** The quote that ends an HTML part, or what the first one says when more of the message is below it. */
function splitHtmlQuote(html: string): HtmlQuote | { inline: string } | null {
  let at = quoteBlockStart(html);
  let plain = false;
  if (at < 0) {
    // A model often writes a plain <blockquote> under "On ... wrote:".
    let tries = 0;
    for (const m of html.matchAll(/<blockquote\b[^<>]*>/gi)) {
      if (++tries > 50) break;
      if (!attributionBefore(html, m.index)) continue;
      at = m.index;
      plain = true;
      break;
    }
    if (at < 0) return null;
  }
  // Outlook's header block is not around the original but above it.
  const above = /^<hr\b|^<div\b[^<>]*\bid\s*=\s*["']?(?:divRplyFwdMsg|appendonsend)\b/i.test(html.slice(at, at + 400));
  let end = above ? -1 : elementEnd(html, at);
  if (end >= 0 && /^<div\b[^<>]*\bmoz-cite-prefix\b/i.test(html.slice(at, at + 400))) {
    const next = /^(?:\s|<br\s{0,3}\/?>){0,20}(?=<blockquote\b)/i.exec(html.slice(end, end + 400));
    if (next) end = elementEnd(html, end + next[0].length);
  }
  if (end < 0) end = html.search(/<\/body>\s*(?:<\/html>\s*)?$/i);
  if (end < at) end = html.length;
  const after = html.slice(end);
  if (!showsNothing(after)) return { inline: stripHtmlToText(html.slice(at, end)) };
  let quote = html.slice(at, end);
  if (plain) quote = quote.replace(/^<blockquote\b/i, '<blockquote type="cite"');
  const line = attributionBefore(html, at);
  return {
    head: line ? html.slice(0, line.from) + line.close : html.slice(0, at),
    // The wrapper mail apps know the line by, so an edit of the reply does too.
    quote: line ? `<div class="moz-cite-prefix">${line.inner}</div>\n${quote}` : quote,
    after,
  };
}

/** Where HTML whose visible text ends in `said` starts to say it, at a tag, or -1. */
function htmlTail(html: string, said: string): number {
  const pieces = [...html.matchAll(/<[^<>]*>|[^<]+|</g)];
  let length = 0;
  let at = -1;
  for (let i = pieces.length - 1; i >= 0; i--) {
    const [piece] = pieces[i];
    if (piece[0] !== "<" || piece === "<") {
      length += bare(stripHtmlToText(piece)).length;
      if (length > said.length) break;
    } else if (length === said.length && /^<(?:p|div|blockquote|br)\b/i.test(piece)) {
      at = pieces[i].index;
    } else if (length === said.length && at >= 0 && piece[1] === "/") break;
  }
  return at >= 0 && bare(stripHtmlToText(html.slice(at))) === said ? at : -1;
}

/** Where `text` starts to say `said`, its end, or -1. Only from the start of a line. */
function textTail(text: string, said: string): number {
  let at = text.length;
  for (let i = said.length; i > 0;) {
    if (at === 0) return -1;
    const c = text[--at];
    if (!bare(c)) continue;
    if (c !== said[--i]) return -1;
  }
  while (at > 0 && /[ \t>]/.test(text[at - 1])) at--;
  return said && (at === 0 || text[at - 1] === "\n") ? at : -1;
}

/** A quote as a text part shows one: "> " before each line under the attribution. */
function marked(quote: string): string {
  const text = withoutLeadingBlanks(quote.replace(/\r\n?/g, "\n")).trimEnd();
  if (quotedTextLine(text) === 0) return text;
  const lines = text.split("\n");
  const own = attributionLines(lines);
  while (own && lines[own] === "") lines.splice(own, 1);
  return lines.map((line, i) => i < own ? line : line ? `> ${line}` : ">").join("\n");
}

/** The same quote for an HTML part. */
function asHtml(quote: string): string {
  const lines = withoutLeadingBlanks(quote.replace(/\r\n?/g, "\n")).trimEnd().split("\n");
  const own = attributionLines(lines);
  return quoteHtml(lines.slice(0, own).join(" "), lines.slice(own).map((line) => line.replace(/^\s?>[ \t]?/, "")).join("\n"));
}

/** Where the text part starts to say a quote the HTML part has, or -1. */
function textQuoteAt(text: string, quote: string): number {
  const lines = quote.split("\n");
  let top = attributionLines(lines);
  // Outlook's "From: ... Sent: ... Subject: ..." says the same in more lines.
  if (!top) while (top < 8 && /^\*?[^\s:][^:]{0,20}:/.test(lines[top] ?? "")) top++;
  const original = bare(lines.slice(top).join("\n"));
  const own = text.split("\n");
  for (let i = 0, at = 0; i < own.length; at += own[i++].length + 1) {
    const n = own[i].trim() ? attributionLines(own.slice(i, i + 2)) : 0;
    // The same mail's: the person's own words can hold such a line too.
    if (n && original && bare(own.slice(i + n).join("\n")).startsWith(original.slice(0, 40))) return at;
  }
  const at = textTail(text, bare(quote));
  return at >= 0 ? at : textTail(text, original);
}

/** The caller's reply with the quote it wrote, if any, apart from its words. */
export function splitCallerQuote(text: string, html: string | undefined): CallerReply {
  const inHtml = html ? splitHtmlQuote(html) : null;
  if (html && inHtml && "inline" in inHtml) {
    // Answers between or under the quoted lines: theirs to lay out, in both parts.
    const said = /^\s*>/m.test(text) || bare(text).includes(bare(inHtml.inline));
    return { text: said ? text : stripHtmlToText(html), html, quote: { text: "", html: "" } };
  }
  const found = splitQuotedText(text);
  if (inHtml && !("inline" in inHtml)) {
    const said = stripHtmlToText(inHtml.quote);
    const at = found ? found.head.length : textQuoteAt(text, said);
    return {
      text: found ? found.head : at < 0 ? text : text.slice(0, at).trimEnd(),
      html: inHtml.head,
      quote: {
        text: found ? found.quote : `\n\n${marked(at < 0 ? said : text.slice(at))}`,
        html: inHtml.quote + inHtml.after,
      },
    };
  }
  const own = withoutLeadingBlanks(found?.quote ?? "");
  // "You asked:" with a few "> " lines right under it is part of the message.
  // The original still belongs below that.
  if (!found || (/^\s*>/.test(own) && (!/^(?:[ \t]*\r?\n){2}/.test(found.quote) || /:\s*$/.test(found.head)))) {
    return { text, ...(html !== undefined ? { html } : {}), quote: null };
  }
  if (!html) return { text: found.head, quote: { text: found.quote, html: asHtml(found.quote) } };
  // In the HTML too, without a wrapper that says so.
  const at = htmlTail(html, bare(own));
  const has = at >= 0 || bare(stripHtmlToText(html)).includes(bare(own.split("\n").slice(attributionLines(own.split("\n"))).join("\n")));
  return {
    text: found.head,
    html: at >= 0 ? html.slice(0, at) : html,
    quote: { text: found.quote, html: at >= 0 ? html.slice(at) : has ? "" : asHtml(found.quote) },
  };
}

/**
 * A reply as it is sent or saved: the caller's words, signed by `sign`, above
 * the quote it came with. When it came with none, the original is added after
 * this (`buildReplyTextBody`, `htmlWithOriginal`, or Outlook's own).
 */
export function signAboveQuote(
  reply: CallerReply,
  sign: (parts: { textBody: string; htmlBody?: string }) => { textBody: string; htmlBody?: string },
): { textBody: string; htmlBody?: string } {
  const { quote } = reply;
  const signed = sign({ textBody: reply.text, ...(reply.html !== undefined ? { htmlBody: reply.html } : {}) });
  if (!quote) return signed;
  const text = !quote.text
    ? signed.textBody
    : signed.textBody !== reply.text || !/^\s/.test(quote.text)
    ? [signed.textBody, withoutLeadingBlanks(quote.text)].filter(Boolean).join("\n\n")
    : signed.textBody + quote.text;
  const html = signed.htmlBody === undefined ? undefined : signed.htmlBody + quote.html;
  return { textBody: text, ...(html ? { htmlBody: html } : {}) };
}

/** The HTML part with the original quoted below, unless it would grow past what an edit can write back. */
export function htmlWithOriginal(html: string | undefined, from: string, date: string, original: string): string | undefined {
  if (!html?.trim()) return html;
  const next = html + replyQuoteHtml(from, date, original);
  return next.length <= EMAIL_HTML_MAX_LENGTH ? next : html;
}

/** Does a signature lose something as plain text: a link, a logo, bold, a color? */
export const needsHtml = (signature: string | null | undefined): boolean =>
  htmlHasFormatting(signature) || /<[^<>]*\sstyle\s*=/i.test(signature ?? "");
