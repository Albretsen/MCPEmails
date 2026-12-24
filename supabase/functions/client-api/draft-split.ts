// What a phone may change in a saved draft's words, and what it must carry over.
//
// The phone edits plain text. The person's own words are offered for editing;
// the signature and a reply's quoted original are not, and go back unchanged.
// Where the message has formatting of its own (bold, a list, a link), or its
// two versions say different things, no plain-text edit can keep it, so none is
// offered. Whether the kept parts really survive is asked of the function that
// will write them (mcp-app-drafts.ts#htmlForEditedText), not assumed.

import { htmlForEditedText } from "../mcp-server/mcp-app-drafts.ts";
import { htmlHasFormatting } from "../mcp-server/html-text-merge.ts";
import { quotedHtmlStart, splitQuotedText } from "../mcp-server/quoted-reply.ts";
import { SIGNATURE_HTML_CLASS, SIGNATURE_TEXT_DELIMITER, type SignatureInbox } from "../mcp-server/signature-compose.ts";
import { stripHtmlToText } from "../mcp-server/text-extract.ts";

export interface DraftSplit {
  /** The person's own words. LF line endings, nothing after the last word. */
  body: string;
  /** What follows them in the text part. */
  tail: string;
  signature?: string;
  quote?: string;
}

const lf = (text: string) => text.replace(/\r\n?/g, "\n");
const words = (text: string) => text.replace(/[\s\u00a0]+/g, "");
const block = `<div class="${SIGNATURE_HTML_CLASS}">`;

/** Did the HTML written for an edit keep the stored signature block and quote? */
export function keepsTheRest(stored: string, next: string | undefined): boolean {
  if (next === undefined) return false;
  const at = quotedHtmlStart(stored);
  const own = at < 0 ? stored : stored.slice(0, at);
  if (own.includes(block) && !next.includes(block)) return false;
  return at < 0 || next.includes(stored.slice(at).trim());
}

export function splitDraft(
  textPart: string | null | undefined,
  htmlPart: string | null | undefined,
  inbox: SignatureInbox,
): DraftSplit | null {
  const text = lf(textPart ?? "");
  const html = htmlPart || null;
  if (html && !text.trim()) return null;
  const quoted = splitQuotedText(text);
  const own = quoted ? quoted.head : text;
  const sign = own.lastIndexOf(SIGNATURE_TEXT_DELIMITER);
  const body = (sign < 0 ? own : own.slice(0, sign)).trimEnd();
  const tail = text.slice(body.length);
  const signature = sign < 0 ? "" : own.slice(sign + SIGNATURE_TEXT_DELIMITER.length).trim();
  const quote = quoted ? quoted.quote.trim() : "";
  if (html) {
    const at = quotedHtmlStart(html);
    // The text shows a quote the HTML has no block for, or the other way round.
    if ((at >= 0) !== Boolean(quote)) return null;
    const head = at < 0 ? html : html.slice(0, at);
    const mark = head.lastIndexOf(block);
    const mine = mark < 0 ? head : head.slice(0, mark);
    if (htmlHasFormatting(mine)) return null;
    // Without a block the signature is ordinary words in the HTML too.
    if (words(stripHtmlToText(mine)) !== words(mark < 0 ? own : body)) return null;
    const probe = htmlForEditedText("Completely different words" + tail, inbox, textPart ?? null, html);
    if (probe.formattingRemoved || !keepsTheRest(html, probe.html)) return null;
  }
  return { body, tail, ...(signature ? { signature } : {}), ...(quote ? { quote } : {}) };
}
