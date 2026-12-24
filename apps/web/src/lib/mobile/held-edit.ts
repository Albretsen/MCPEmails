// Splits a held message into the words a person may rewrite and the part an edit
// must carry over untouched: the signature and, in a reply draft, the quoted
// original. The phone edits plain text, so anything else in the HTML (a list, a
// link, bold) has no split, and the message stays read-only.
import { endOf, ownWords, plainWords, sourceOf, textCut, wordsAndTail, wordsToHtml } from '../../../../../supabase/functions/mcp-server/own-words.ts';
import { splitQuotedText } from '../../../../../supabase/functions/mcp-server/quoted-reply.ts';
import { reviewText } from './review-text';

export type HeldSplit = {
  /** The person's own words. LF line endings, nothing after the last word. */
  body: string;
  /** What follows them in the text part, byte for byte. */
  tail: string;
  /** The HTML around them, byte for byte. `block`: `after` has a signature or quote of its own, not plain words. */
  html?: { before: string; after: string; block: boolean; preWrap: boolean };
  /** The kept part, as the review shows it. */
  signature?: string;
  quote?: string;
};

export const plainHtml = (body: string) => wordsToHtml(body);

const lf = (text: string) => text.replace(/\r\n/g, '\n');

function textTail(tail: string) {
  const parts = splitQuotedText(tail);
  const signature = (parts?.head ?? tail).trim().replace(/^--(?: ?\r?\n|$)/, '').trim();
  return { ...(signature ? { signature } : {}), ...(parts ? { quote: parts.quote.trim() } : {}) };
}

// The words of a text, without the marks a text version puts around them.
// A run of marks is tried once, from its start.
const wordsOf = (text: string) => text.replace(/\[(?:image|cid):/gi, ' ').split(/\s+/)
  .map(word => word.replace(/^[>()[\]{}<"'“”‘’*_~|•·,;:]+|(?<![()[\]{}<>"'“”‘’*_~|•·,;:.])[()[\]{}<>"'“”‘’*_~|•·,;:.]+$/g, '')).filter(word => /[\p{L}\p{N}]/u.test(word));

/** Whether `shown` has all words of `text`, in that order. */
function covers(shown: string, text: string) {
  const all = wordsOf(shown);
  let at = 0;
  return wordsOf(text).every(word => (at = all.indexOf(word, at) + 1) > 0);
}

export function splitHeld(text: string, html: unknown, labels: { image: string; textVersion: string }): HeldSplit | null {
  if (html === undefined || html === null || html === '') {
    const body = text.slice(0, textCut(text)).trimEnd();
    const tail = text.slice(body.length);
    return { body: lf(body), tail, ...textTail(tail) };
  }
  if (typeof html !== 'string') return null;
  const at = ownWords(html);
  const part = at ? html.slice(at.from, at.to) : '';
  const words = plainWords(part);
  if (!at || words === null) return null;
  const before = html.slice(0, at.from);
  const { preWrap } = at;
  if (!at.kept) {
    // Plain words to the end. Both parts must say the same, save for a quote only
    // the text part has: replies were once saved that way. It is kept and shown.
    const end = endOf(words, text);
    const extra = end < 0 ? '' : text.slice(end);
    if (end < 0 || (extra.trim() && splitQuotedText(extra)?.head.trim() !== '')) return null;
    const body = words.slice(0, textCut(words)).trimEnd();
    const tail = words.slice(body.length) + extra.trimEnd();
    return { body, tail, html: { before, after: html.slice(at.from + sourceOf(part, body.length)), block: false, preWrap }, ...textTail(tail) };
  }
  const after = html.slice(at.to);
  const end = endOf(words, text);
  const tail = text.slice(end);
  if (end < 0 || (tail && !/^\s/.test(tail) && words)) return null;
  // The recipient sees the HTML, so what is kept is read from there.
  function show(part: string) {
    if (!part.trim()) return '';
    // Text cannot show a signature that is only a picture.
    try { return reviewText(part, '', labels); } catch { return '[' + labels.image + ']'; }
  }
  const quoted = at.quoteAt >= 0 ? at.quoteAt : html.length;
  const signature = show(html.slice(at.keptAt, quoted));
  const quote = show(html.slice(quoted)) || splitQuotedText(tail)?.quote.trim() || '';
  // An edit carries the text part's end along. Its reader must not get more than is shown as kept.
  if (!covers(signature + '\n' + quote, tail)) return null;
  return {
    body: words, tail, html: { before, after, block: true, preWrap },
    ...(signature ? { signature } : {}), ...(quote ? { quote } : {}),
  };
}

/** The message with new words in front of exactly what was there. */
export function composeHeld({ tail, html }: HeldSplit, body: string) {
  return {
    text: wordsAndTail(body, tail),
    html: html ? html.before + wordsToHtml(body, html.preWrap) + html.after : null,
  };
}
