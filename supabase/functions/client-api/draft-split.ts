// What a phone may change in a saved draft's words, and what it must carry over.
//
// The phone edits plain text. The person's own words are offered for editing;
// the signature and a reply's quoted original are not, and keep every byte.
// Where the words have formatting of their own (bold, a list, a link), or the
// message's two versions say different things, no plain-text edit can keep it,
// so none is offered.

import { htmlHasFormatting, mergeTextEditIntoHtml } from "../mcp-server/html-text-merge.ts";
import { endOf, ownWords, plainWords, sourceOf, textCut, wordsAndTail, wordsToHtml } from "../mcp-server/own-words.ts";
import { splitQuotedText } from "../mcp-server/quoted-reply.ts";
import { SIGNATURE_TEXT_DELIMITER } from "../mcp-server/signature-compose.ts";
import { stripHtmlToText } from "../mcp-server/text-extract.ts";

export interface DraftSplit {
  /** The person's own words. LF line endings, nothing after the last word. */
  body: string;
  signature?: string;
  quote?: string;
  /** The whole message with other words in their place. No `html`: there is no HTML version. */
  compose(words: string): { text: string; html?: string };
}

const lf = (text: string) => text.replace(/\r\n?/g, "\n");
const letters = (text: string) => text.replace(/[\s\u00a0]+/g, "");
/** Bold, italic or a line through the words, written as a style. */
const STYLED = /font-weight\s*:\s*(?:bold|[6-9]00)|font-style\s*:\s*italic|text-decoration/i;

/** Elements that open and close within the part, and nothing that is not shown. */
function replaceable(part: string): boolean {
  if (htmlHasFormatting(part) || STYLED.test(part) || /<(?:!|style\b|script\b|title\b)/i.test(part)) return false;
  const open: string[] = [];
  for (const [, close, name, end] of part.matchAll(/<(\/?)([a-z][a-z0-9:-]*)\b[^<>]*?(\/?)>/gi)) {
    const tag = name.toLowerCase();
    if (tag === "br" || tag === "wbr" || end) continue;
    if (!close) open.push(tag);
    else if (open.pop() !== tag) return false;
  }
  return open.length === 0;
}

function split(textPart: string, html: string | null): DraftSplit | null {
  const text = lf(textPart);
  const quoted = splitQuotedText(text);
  const own = quoted ? quoted.head : text;
  const sign = own.lastIndexOf(SIGNATURE_TEXT_DELIMITER);
  let body = (sign < 0 ? own : own.slice(0, sign)).trimEnd();
  let kept = body.length;
  let signature = sign < 0 ? "" : own.slice(sign + SIGNATURE_TEXT_DELIMITER.length).trim();
  let quote = quoted ? quoted.quote.trim() : "";
  let write: ((words: string) => string) | undefined;
  if (html) {
    const at = ownWords(html);
    if (!at) return null;
    const part = html.slice(at.from, at.to);
    // Outlook keeps no text version: its text is this reading of the HTML.
    const same = letters(stripHtmlToText(html)) === letters(text);
    const plain = plainWords(part);
    const before = html.slice(0, at.from);
    if (plain !== null) {
      // Without a block, the signature and the quote are plain words too.
      const mine = plain.slice(0, at.kept ? plain.length : textCut(plain)).trimEnd();
      const end = endOf(mine, text);
      if (end < 0 || !(same || letters(mine) === letters(body))) return null;
      kept = end;
      body = same ? mine : text.slice(0, end);
      const after = html.slice(at.from + sourceOf(part, mine.length));
      write = (words) => before + wordsToHtml(words, at.preWrap) + after;
    } else {
      if (!replaceable(part)) return null;
      const mine = stripHtmlToText(part);
      let rest = at.kept === "signature" ? "" : own.slice(body.length);
      if (letters(mine) !== letters(body + rest)) {
        const end = endOf(mine, text);
        if (!same || end < 0) return null;
        kept = end;
        body = text.slice(0, end);
        rest = "";
      }
      const was = body + rest;
      const after = html.slice(at.to);
      write = (words) =>
        before + (mergeTextEditIntoHtml(part, was, words + rest) ?? wordsToHtml(words + rest, at.preWrap)) + after;
    }
    // The text does not say where these start when it was made from the HTML.
    if (!signature && at.kept === "signature") {
      signature = stripHtmlToText(html.slice(at.keptAt, at.quoteAt < 0 ? html.length : at.quoteAt));
    }
    if (!quote && at.quoteAt >= 0) quote = stripHtmlToText(html.slice(at.quoteAt));
  }
  const tail = text.slice(kept);
  return {
    body,
    ...(signature ? { signature } : {}),
    ...(quote ? { quote } : {}),
    compose: (words) => ({ text: wordsAndTail(words, tail), ...(write ? { html: write(words) } : {}) }),
  };
}

/** Null when the words cannot be edited here. Never throws: one odd draft must not hide itself or the others. */
export function splitDraft(textPart: string | null | undefined, htmlPart: string | null | undefined): DraftSplit | null {
  try {
    return split(textPart ?? "", htmlPart || null);
  } catch {
    return null;
  }
}
