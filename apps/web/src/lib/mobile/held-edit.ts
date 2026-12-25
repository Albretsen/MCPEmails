// Splits a held message into the words a person may rewrite and the part an edit
// must carry over untouched: the signature and, in a reply draft, the quoted
// original. The phone edits plain text, so formatting in the words (a list, a
// link, bold) has no split, and the message stays read-only. What counts as
// that is decided in own-words.ts, for saved drafts too.
import { endOf, ownWords, plainWords, sourceOf, textCut, wordBlocks, wordsAndTail, wordsToHtml } from '../../../../../supabase/functions/mcp-server/own-words.ts';
import { splitQuotedText } from '../../../../../supabase/functions/mcp-server/quoted-reply.ts';
import { reviewText } from './review-text';

export type HeldSplit = {
  /** The person's own words. LF line endings, nothing after the last word. */
  body: string;
  /** What follows them in the text part, byte for byte. */
  tail: string;
  /** The HTML around them, byte for byte. `block`: `after` has a signature or quote of its own, not plain words. */
  html?: { before: string; after: string; block: boolean; write: (words: string) => string };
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
  if (!at) return null;
  const { preWrap } = at;
  const plain = plainWords(part);
  let blocks: ReturnType<typeof wordBlocks> = null;
  // Words the review itself refuses to show are not edited either.
  try { if (plain === null) blocks = wordBlocks(part, preWrap, shown => reviewText(shown, '', labels)); } catch { return null; }
  const words = plain ?? blocks?.words;
  if (words === undefined) return null;
  const before = html.slice(0, at.from);
  const after = html.slice(at.to);
  let write = (next: string) => wordsToHtml(next, preWrap);
  let body = words;
  // A signature typed as words of their own, which paragraphs do not set apart.
  let typed = '';
  if (blocks) {
    if (at.kept !== 'signature') {
      const own = text.slice(0, textCut(text)).trimEnd();
      const mine = endOf(own, words);
      const end = endOf(words, text);
      if (mine >= 0 && end > own.length) {
        body = words.slice(0, mine);
        typed = lf(text.slice(own.length, end));
      }
    }
    write = next => blocks.write(body + typed, next + typed);
  }
  if (!at.kept) {
    // Words to the end. Both parts must say the same, save for a quote only
    // the text part has: replies were once saved that way. It is kept and shown.
    const end = endOf(words, text);
    const extra = end < 0 ? '' : text.slice(end);
    if (end < 0 || (extra.trim() && splitQuotedText(extra)?.head.trim() !== '')) return null;
    if (blocks) {
      const tail = typed + extra.trimEnd();
      return { body, tail, html: { before, after, block: false, write }, ...textTail(tail) };
    }
    body = words.slice(0, textCut(words)).trimEnd();
    const tail = words.slice(body.length) + extra.trimEnd();
    return { body, tail, html: { before, after: html.slice(at.from + sourceOf(part, body.length)), block: false, write }, ...textTail(tail) };
  }
  const end = endOf(words, text);
  const tail = text.slice(end);
  if (end < 0) return null;
  // The recipient sees the HTML, so what is kept is read from there.
  function show(part: string) {
    if (!part.trim()) return '';
    // Text cannot show a signature that is only a picture.
    try { return reviewText(part, '', labels); } catch { return '[' + labels.image + ']'; }
  }
  const quoted = at.quoteAt >= 0 ? at.quoteAt : html.length;
  const signature = textTail(typed).signature ?? show(html.slice(at.keptAt, quoted));
  const quote = show(html.slice(quoted)) || splitQuotedText(tail)?.quote.trim() || '';
  // An edit carries the text part's end along. Its reader must not get more than is shown as kept.
  if (!covers(signature + '\n' + quote, tail)) return null;
  // Text made from the HTML can run the last word into the kept part. Anything else there is another word.
  const next = /^\S+/.exec(tail)?.[0];
  if (words && next && !(signature + '\n' + quote).trimStart().startsWith(next.slice(0, 200))) return null;
  return {
    body, tail: typed + tail, html: { before, after, block: true, write },
    ...(signature ? { signature } : {}), ...(quote ? { quote } : {}),
  };
}

/** The message with new words in front of exactly what was there. */
export function composeHeld({ tail, html }: HeldSplit, body: string) {
  return {
    text: wordsAndTail(body, tail),
    html: html ? html.before + html.write(body) + html.after : null,
  };
}
