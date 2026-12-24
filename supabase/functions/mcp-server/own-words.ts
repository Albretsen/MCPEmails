// ---------------------------------------------------------------------------
// own-words: where the words a person may rewrite are in a message's HTML, and
// where the parts an edit must carry over (our signature block, the quoted
// original) start.
//
// Shared by the two places the phone edits text: a saved draft
// (client-api/draft-split.ts) and a message waiting for approval
// (apps/web/src/lib/mobile/held-edit.ts). An edit replaces only the characters
// between `from` and `to`, so everything around them keeps every byte.
//
// PURE: string work only. Every scan here moves forward and is linear.
// ---------------------------------------------------------------------------

import { quotedHtmlStart, splitQuotedText } from "./quoted-reply.ts";

export const SIGNATURE_OPEN = '<div class="mcpemails-signature">';

/** Exchange wraps a stored draft in a whole document. */
const DOCUMENT = /^\s*(?:<!doctype\b[^<>]*>\s*)?<html\b[^<>]*>[\s\S]*?<body\b[^<>]*>\s*/i;
/** outlook-graph.ts#textToHtmlFragment, as written and as Exchange returns it. */
const PRE_WRAP = /^<div style="white-space:\s?pre-wrap;?">/i;
/** outlook-graph.ts#textQuoteToHtml, likewise. */
const OUR_QUOTE = /<div style="border-left:\s?2px solid #ccc;\s?padding-left:\s?8px;\s?margin-left:\s?4px;?">/i;

export interface OwnWords {
  from: number;
  /** Before any blank lines at the end: those belong to what follows. */
  to: number;
  /** Where the kept part starts, or the end of the content. */
  keptAt: number;
  kept: "signature" | "quote" | null;
  /** Where the quoted original starts, or -1. */
  quoteAt: number;
  /** Inside an element that shows a raw line break as one. */
  preWrap: boolean;
}

export function quoteBlockStart(html: string): number {
  let at = quotedHtmlStart(html);
  // Outlook draws a rule above its header block.
  if (at >= 0) at -= /<hr\b[^<>]*>\s*$/i.exec(html.slice(Math.max(0, at - 300), at))?.[0].length ?? 0;
  const ours = html.search(OUR_QUOTE);
  return ours >= 0 && (at < 0 || ours < at) ? ours : at;
}

/** `to` without the line breaks and blanks just before it. */
function beforeBreaks(html: string, from: number, to: number): number {
  while (to > from) {
    const br = /\s$/.test(html[to - 1]) ? 1 : /<br\s{0,9}\/?>$/i.exec(html.slice(Math.max(from, to - 14), to))?.[0].length;
    if (!br) break;
    to -= br;
  }
  return to;
}

export function ownWords(html: string): OwnWords | null {
  let from = DOCUMENT.exec(html)?.[0].length ?? 0;
  const quoteAt = quoteBlockStart(html);
  const end = quoteAt >= 0 ? quoteAt : /<\/body>\s*<\/html>\s*$/i.exec(html)?.index ?? html.length;
  if (end < from) return null;
  const sign = html.slice(from, end).lastIndexOf(SIGNATURE_OPEN);
  const keptAt = sign < 0 ? end : from + sign;
  let to = beforeBreaks(html, from, keptAt);
  const open = PRE_WRAP.exec(html.slice(from, to))?.[0].length ?? 0;
  if (open) {
    if (!html.slice(from, to).endsWith("</div>")) return null;
    from += open;
    to = beforeBreaks(html, from, to - "</div>".length);
  }
  return { from, to, keptAt, kept: sign >= 0 ? "signature" : quoteAt >= 0 ? "quote" : null, quoteAt, preWrap: open > 0 };
}

const TOKEN = /[^<>&\r\n]+|&(?:amp|lt|gt|quot|#39|nbsp);|<br\s*\/?>(?:\r?\n)?/giy;
const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&nbsp;": "\u00a0" };

function* tokens(part: string): Generator<{ said: string; from: number; to: number }> {
  const token = new RegExp(TOKEN);
  for (let from = 0; from < part.length;) {
    const [raw] = token.exec(part) ?? [];
    if (!raw) return;
    yield { said: raw[0] === "<" ? "\n" : raw[0] === "&" ? ENTITIES[raw.toLowerCase()] : raw, from, to: token.lastIndex };
    from = token.lastIndex;
  }
}

/** The words of HTML that is only text and line breaks, or null when it is more. */
export function plainWords(part: string): string | null {
  const said: string[] = [];
  let end = 0;
  for (const token of tokens(part)) {
    said.push(token.said);
    end = token.to;
  }
  return end === part.length ? said.join("") : null;
}

/** Where character `n` of `plainWords(part)` is in `part`. */
export function sourceOf(part: string, n: number): number {
  let at = 0;
  for (const { said, from, to } of tokens(part)) {
    if (n <= at) return from;
    if (n < at + said.length) return from + n - at;
    at += said.length;
    if (n === at) return to;
  }
  return part.length;
}

// Same conversion as signature-compose.ts#plainTextBodyToHtml. A plain edit
// cannot leave behind a different HTML message for the recipient.
export function wordsToHtml(words: string, preWrap = false): string {
  return words.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;").replace(/\n/g, preWrap ? "<br>" : "<br>\n");
}

/** Where the signature or the quoted original starts in a text. */
export function textCut(text: string): number {
  const own = splitQuotedText(text)?.head ?? text;
  let cut = own.length;
  for (const match of own.matchAll(/(?:\r?\n){2}-- \r?\n/g)) cut = match.index;
  return cut;
}

/** Where `words` end in `text`, whitespace aside, or -1 when it starts with something else. */
export function endOf(words: string, text: string): number {
  let at = 0;
  for (const char of words.replace(/\s+/g, "")) {
    while (at < text.length && /\s/.test(text[at])) at++;
    if (!text.startsWith(char, at)) return -1;
    at += char.length;
  }
  return at;
}

/** New words in front of what is kept. A reply can have had nothing above its quote. */
export function wordsAndTail(words: string, tail: string): string {
  return words && tail && !/^\s/.test(tail) ? `${words}\n\n${tail}` : words + tail;
}

/**
 * The quoted original for a reply's HTML part, saying what
 * index.ts#buildReplyTextBody writes in the text part. The wrappers are
 * Thunderbird's: mail apps fold them, and quotedHtmlStart knows them.
 */
export function replyQuoteHtml(from: string, date: string, original: string): string {
  return quoteHtml(`On ${date}, ${from} wrote:`, original);
}

/** The same for a quote whose attribution line, if any, is already written. */
export function quoteHtml(attribution: string, original: string): string {
  return `\n<br>\n${attribution ? `<div class="moz-cite-prefix">${wordsToHtml(attribution)}</div>\n` : ""}` +
    '<blockquote type="cite" style="margin:0 0 0 0.8ex;border-left:1px solid #ccc;padding-left:1ex">' +
    `${wordsToHtml(original.replace(/\r\n?/g, "\n"))}</blockquote>`;
}
