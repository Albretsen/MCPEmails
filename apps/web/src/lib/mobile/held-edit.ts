// Splits a held message into the words a person may rewrite and the part an edit
// must carry over untouched: the signature and, in a reply draft, the quoted
// original. The phone edits plain text, so anything else in the HTML (a list, a
// link, bold) has no split, and the message stays read-only.
import { quotedHtmlStart, splitQuotedText } from '../../../../../supabase/functions/mcp-server/quoted-reply.ts';
import { reviewText } from './review-text';

export type HeldSplit = {
  /** The person's own words. LF line endings, nothing after the last word. */
  body: string;
  /** What follows them in the text part, byte for byte. */
  tail: string;
  /** The HTML around them, byte for byte. `block` starts at the signature or the quote. */
  html?: { before: string; after: string; block: boolean };
  /** The kept part, as the review shows it. */
  signature?: string;
  quote?: string;
};

// Same conversion as signature-compose.ts#plainTextBodyToHtml. A plain edit
// cannot leave behind a different HTML message for the recipient.
export function plainHtml(body: string) {
  return body.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/\n/g, '<br>\n');
}

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: '\u00a0' };
const decode = (html: string) => html.replace(/<br\s*\/?>(?:\r?\n)?/gi, '\n')
  .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => entities[name]);
const signatureOpen = '<div class="mcpemails-signature">';
const lf = (text: string) => text.replace(/\r\n/g, '\n');

/** Where the signature or the quoted original starts in a text part. */
function textCut(text: string) {
  const own = splitQuotedText(text)?.head ?? text;
  return [...own.matchAll(/(?:\r?\n){2}-- \r?\n/g)].at(-1)?.index ?? own.length;
}

function textTail(tail: string) {
  const parts = splitQuotedText(tail);
  const signature = (parts?.head ?? tail).trim().replace(/^--(?: ?\r?\n|$)/, '').trim();
  return { ...(signature ? { signature } : {}), ...(parts ? { quote: parts.quote.trim() } : {}) };
}

/** The HTML from the first tag that is not a line break, and the plain words before it. */
function htmlHead(html: string) {
  // Exchange wraps a stored draft in a whole document.
  const start = /^\s*<html\b[^<>]*>[\s\S]*?<body\b[^<>]*>\s*/i.exec(html)?.[0].length ?? 0;
  const token = /[^<>&\r\n]+|&(?:amp|lt|gt|quot|#39|nbsp);|<br\s*\/?>(?:\r?\n)?/giy;
  token.lastIndex = start;
  let end = start;
  while (token.exec(html)) end = token.lastIndex;
  // Blank lines at the end belong to what follows.
  let words = html.slice(start, end).trimEnd();
  for (let br; (br = /<br\s{0,9}\/?>$/i.exec(words.slice(-14)));) words = words.slice(0, -br[0].length).trimEnd();
  return { before: html.slice(0, start), words: decode(words), after: html.slice(start + words.length) };
}

/** Where `words` end in `text`, whitespace aside, or -1 when it starts with something else. */
function endOf(words: string, text: string) {
  let at = 0;
  for (const char of words.replace(/\s+/g, '')) {
    while (at < text.length && /\s/.test(text[at])) at++;
    if (!text.startsWith(char, at)) return -1;
    at += char.length;
  }
  return at;
}

// The words of a text, without the marks a text version puts around them.
const wordsOf = (text: string) => text.replace(/\[(?:image|cid):/gi, ' ').split(/\s+/)
  .map(word => word.replace(/^[>()[\]{}<"'“”‘’*_~|•·,;:]+|[()[\]{}<>"'“”‘’*_~|•·,;:.]+$/g, '')).filter(word => /[\p{L}\p{N}]/u.test(word));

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
  const { before, words, after } = htmlHead(html);
  const rest = after.replace(/^(?:\s|<br\s*\/?>)+/i, '');
  const at = html.length - rest.length;
  if (!rest || /^<\/body>\s*<\/html>\s*$/i.test(rest)) {
    // Plain words to the end. Both parts must say the same.
    const end = endOf(words, text);
    if (end < 0 || text.slice(end).trim()) return null;
    const body = words.slice(0, textCut(words)).trimEnd();
    const tail = words.slice(body.length);
    return { body, tail, html: { before, after: rest, block: false }, ...textTail(tail) };
  }
  const quoteAt = quotedHtmlStart(html);
  if (!rest.startsWith(signatureOpen) && quoteAt !== at) return null;
  const end = endOf(words, text);
  const tail = text.slice(end);
  if (end < 0 || (tail && !/^\s/.test(tail) && words)) return null;
  // The recipient sees the HTML, so what is kept is read from there.
  function show(part: string) {
    if (!part.trim()) return '';
    // Text cannot show a signature that is only a picture.
    try { return reviewText(part, '', labels); } catch { return '[' + labels.image + ']'; }
  }
  const quoted = quoteAt >= at ? quoteAt : html.length;
  const signature = show(html.slice(at, quoted));
  const quote = show(html.slice(quoted));
  // An edit carries the text part's end along. Its reader must not get more than is shown as kept.
  if (!covers(signature + '\n' + quote, tail)) return null;
  return {
    body: words, tail, html: { before, after, block: true },
    ...(signature ? { signature } : {}), ...(quote ? { quote } : {}),
  };
}

/** The message with new words in front of exactly what was there. */
export function composeHeld({ tail, html }: HeldSplit, body: string) {
  return {
    text: body + tail,
    html: html ? html.before + plainHtml(html.block ? body : body + lf(tail)) + html.after : null,
  };
}
