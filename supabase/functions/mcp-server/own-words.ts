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

import { htmlHasFormatting, mergeTextEditIntoHtml } from "./html-text-merge.ts";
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

/** Bold, italic or a line through the words, written as a style. */
const STYLED = /font-weight\s*:\s*(?:bold|[6-9]00)|font-style\s*:\s*italic|text-decoration/i;
/** A style that changes how words look, not only the space around them. */
const LOOK = /(?:^|[;\s"'])(?:color|background|font|text|letter|line|border|direction)[a-z-]*\s*:/i;
const LOOK_ATTRIBUTE = /\s(style|align|dir)\s*=\s*("[^"<>]*"|'[^'<>]*'|[^\s"'<>]+)/gi;

export interface WordBlocks {
  words: string;
  /** The HTML with `next` in place of `was`, the same words in the text part's lines. */
  write(was: string, next: string): string;
}

/**
 * The words of HTML that is only paragraphs, `<div>`s and spans of text, or null
 * when new words could lose something: formatting, a look that only some of the
 * words have, elements cut off at either end, or a part that is not shown.
 * `read` is the caller's own HTML to text.
 */
export function wordBlocks(part: string, preWrap: boolean, read: (html: string) => string): WordBlocks | null {
  if (htmlHasFormatting(part) || STYLED.test(part) || /<(?:!|style\b|script\b|title\b)/i.test(part)) return null;
  const open: { tag: string; look: string }[] = [];
  let look: string | undefined;
  let at = 0;
  // Whether the words up to `to` look like those before them.
  const alike = (to: number) => {
    const blank = !part.slice(at, to).replace(/&nbsp;/gi, "").trim();
    const here = open.at(-1)?.look ?? "";
    if (!blank) look ??= here;
    return blank || look === here;
  };
  for (const match of part.matchAll(/<(\/?)([a-z][a-z0-9:-]*)\b([^<>]*?)(\/?)>/gi)) {
    if (!alike(match.index)) return null;
    at = match.index + match[0].length;
    const [, close, name, attributes, end] = match;
    const tag = name.toLowerCase();
    if (tag === "br" || tag === "wbr" || end) continue;
    if (close) {
      if (open.pop()?.tag !== tag) return null;
      continue;
    }
    const own = [...attributes.matchAll(LOOK_ATTRIBUTE)].filter(([, key, value]) =>
      key.toLowerCase() === "style" ? LOOK.test(value) : key.toLowerCase() === "align" || /rtl/i.test(value)
    ).map(([raw]) => raw).join("");
    open.push({ tag, look: (open.at(-1)?.look ?? "") + (own ? `<div${own}>` : "") });
  }
  if (open.length || !alike(part.length)) return null;
  const around = look ?? "";
  return {
    // Outside pre-wrap a raw line break is shown as a space.
    words: look === undefined ? "" : read(part.replace(/\r\n?|\n/g, preWrap ? "<br>" : " ")),
    // Same words, same bytes: the merge gives up on an entity it does not know.
    write: (was, next) => was === next ? part : mergeTextEditIntoHtml(part, was, next) ??
        (next ? around + wordsToHtml(next, preWrap) + "</div>".repeat(around.split("<div").length - 1) : ""),
  };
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
