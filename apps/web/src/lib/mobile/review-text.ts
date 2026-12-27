// The app shows plain text. For an HTML message this must be the words the
// recipient will get from the HTML itself, never the caller's separate text
// part, or an approval could cover something nobody has read. Link targets,
// image addresses and Outlook-only blocks are written out. Markup that plain
// text cannot represent faithfully (hidden or generated text, forms, frames,
// a message that is only pictures) throws, and the request stays closed.
import { defaultTreeAdapter as tree, html as spec, type DefaultTreeAdapterTypes } from 'parse5';
import { neutralizeText } from '@/lib/textSafety';
import { quotedHtmlStart, splitQuotedText } from '../../../../../supabase/functions/mcp-server/quoted-reply.ts';
import { treeOf } from './email-tree';

type Node = DefaultTreeAdapterTypes.ChildNode;
const block = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'center', 'dd', 'div', 'dl', 'dt', 'fieldset',
  'figure', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'option', 'p',
  'pre', 'section', 'table', 'td', 'th', 'tr', 'ul']);
const refused = new Set(['form', 'input', 'textarea', 'select', 'button', 'iframe', 'object', 'embed', 'template', 'bdo', 'video', 'audio']);
// A backslash can spell any of these words another way.
const css = /\\|content\s*:|display\s*:\s*none|visibility\s*:|\bfont\s*:\s*0|opacity\s*:\s*0(?![\d.]*[1-9])|line-through|unicode-bidi|direction\s*:\s*rtl|mso-hide|url\s*\(|text-indent\s*:\s*-/i;
// Words that only the style sheet has: another mark for the items of a list, other quotation marks, or a style sheet somewhere else.
const added = /@(?:import|counter-style)|image-set\s*\(|(?:list-style(?:-type)?|quotes|hyphenate-character|text-emphasis(?:-style)?|text-overflow)\s*:[^:;}"']*(?:["']|var\s*\()/i;
// Zero-size boxes are common spacers. Only words left at that size are hidden,
// and a relative size inside one is still zero.
const zero = /font-size\s*:\s*0(?![\d.]*[1-9])/i;
const sized = /font-size\s*:\s*(?=[\d.]*[1-9])[\d.]+\s*(?:px|pt|pc|cm|mm|in|rem)/i;
const separator = '\n\n-- \n';
const signature = '\n<div class="mcpemails-signature">';
const maxHtml = 1_000_000;
const maxDepth = 400;

const refuse = (): never => { throw new RangeError('Cannot show this message as text'); };
const squeeze = (s: string) => neutralizeText(s).replace(/\s+/g, ' ').trim();
/** A comment can stand between any two parts of a style, and inside a string it is none. */
const has = (style: string, ...patterns: RegExp[]) => (style.includes('/*') ? [style, style.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, ' ')] : [style])
  .some(one => patterns.some(pattern => pattern.test(one)));

/** `plain`: the words alone, with each link's address after its words between two NULs. */
function render(html: string, imageLabel: string, plain: boolean, nested = false): string {
  if (html.length > maxHtml || /[\u202d\u202e]/.test(html)) refuse();
  const out: string[] = [];
  let last = '\n';
  let words = false;
  const add = (s: string) => { if (s) { out.push(s); last = s[s.length - 1]; } };
  const line = () => { if (last !== '\n') add('\n'); };
  function walk(node: Node, depth: number, tiny = false) {
    if (depth > maxDepth) refuse();
    if (tree.isTextNode(node)) {
      if (/[\u202d\u202e]/.test(node.value)) refuse();
      const text = neutralizeText(node.value).replace(/\s+/g, ' ');
      if (tiny && text.trim()) refuse();
      words ||= !!text.trim();
      add(/\s/.test(last) ? text.trimStart() : text);
      return;
    }
    if (tree.isCommentNode(node)) {
      // Classic Outlook renders these. One level only: re-reading nested
      // blocks costs the square of their number.
      const inner = /^\[if[^\]]*\]>([\s\S]*?)(?:<!\[endif\])?$/i.exec(node.data)?.[1];
      if (!inner || plain) return;
      if (nested || /<!--/.test(inner)) refuse();
      line();
      add(render(inner, imageLabel, plain, true));
      line();
      return;
    }
    if (!tree.isElementNode(node)) return;
    const name = node.tagName;
    if (node.namespaceURI === spec.NS.HTML && (name === 'script' || name === 'title')) return;
    if (name === 'style') {
      if (node.namespaceURI !== spec.NS.HTML || node.childNodes.some(c => tree.isTextNode(c) && has(c.value, css, added, zero))) refuse();
      return;
    }
    if (refused.has(name)) refuse();
    const raw = (key: string) => node.attrs.find(a => a.name === key)?.value;
    const attr = (key: string) => squeeze(raw(key) ?? '');
    const style = raw('style') ?? '';
    // Some browsers show the label of an option and not what is in it.
    if (raw('hidden') !== undefined || (/^opt(?:ion|group)$/.test(name) && raw('label') !== undefined) || has(style, css, added)) refuse();
    const small = has(style, zero) || (tiny && !sized.test(style));
    if (name === 'br') { add('\n'); return; }
    const picture = name === 'img' ? attr('src') : attr('background');
    if (!plain && (name === 'img' || picture)) {
      let place = /^https?:/i.test(picture) ? picture : '';
      const alt = attr('alt');
      if (alt && place) { try { place = new URL(place).hostname; } catch { /* Show it as written. */ } }
      add('[' + [imageLabel, [alt, place].filter(Boolean).join(', ')].filter(Boolean).join(': ') + ']');
    }
    if (name === 'img') return;
    const breaks = block.has(name);
    if (breaks) line();
    const start = out.length;
    const struck = !plain && (name === 's' || name === 'del' || name === 'strike');
    if (!plain && name === 'li') add('• ');
    if (!plain && name === 'sup') add('^');
    if (struck) add('~~');
    for (const child of node.childNodes) walk(child, depth + 1, small);
    if (struck) add('~~');
    const href = attr('href');
    if (href && plain && !href.startsWith('#')) add('\0' + href + '\0');
    else if (href && !plain && !href.startsWith('#')) {
      const label = out.slice(start).join('').trim();
      if (label !== href && label !== href.replace(/^(?:mailto|tel):/i, '')) add((label ? ' ' : '') + '(' + href + ')');
    }
    if (breaks) line();
    if (name === 'p') add('\n');
  }
  for (const child of treeOf(html).childNodes) walk(child, 0);
  if (!words && !nested && !plain) refuse();
  return out.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Every word of a message and nothing else, to compare two versions of it. */
export const wordsOf = (html: string) => render(html, '', true).split('\0').filter((_, n) => n % 2 === 0).join('').replace(/\s+/g, '');

/** A text part marks the quoted original with "> ", its HTML with a line beside it. */
function unmarked(text: string) {
  const parts = splitQuotedText(text);
  return parts ? parts.head + parts.quote.replace(/^>[ \t]?/gm, '') : text;
}

/** The same words in both. After a link's words the text may also give that link's own address, in any brackets. */
function same(html: string, text: string) {
  const said = neutralizeText(text).replace(/\s+/g, '');
  let at = 0;
  return render(html, '', true).replace(/\s+/g, '').split('\0').every((part, n) => {
    if (n % 2 === 0) {
      const found = said.startsWith(part, at);
      at += part.length;
      return found;
    }
    const open = /[(<[:]/.test(said.charAt(at)) ? 1 : 0;
    const address = [part, part.replace(/^(?:mailto|tel):/i, '')].find(form => said.startsWith(form, at + open));
    if (address) at += open + address.length + (open && /[)>\]]/.test(said.charAt(at + open + address.length)) ? 1 : 0);
    return true;
  }) && at === said.length;
}

// Some recipients read the text part instead of the HTML. Show whatever it
// says differently, down to the punctuation, since 1.00 is not 100.
export function reviewText(html: string, text: string, labels: { image: string; textVersion: string }) {
  const shown = render(html, labels.image, false);
  let other = neutralizeText(text).trim();
  const words = unmarked(text);
  const cut = (splitQuotedText(text)?.head ?? text).lastIndexOf(separator);
  if (!other || same(html, words) || (cut >= 0 && same(html, words.slice(0, cut) + words.slice(cut + separator.length)))) return shown;
  // Our own signature often has separately written text and HTML versions.
  const sign = html.lastIndexOf(signature);
  if (cut >= 0 && sign >= 0 && same(html.slice(0, sign), words.slice(0, cut))) {
    const quote = splitQuotedText(text)?.quote ?? '';
    const quoteAt = quote ? quotedHtmlStart(html) : -1;
    const own = quoteAt > sign && same(html.slice(quoteAt), unmarked(quote)) ? text.slice(0, -quote.length) : text;
    other = neutralizeText(own.slice(cut)).trim();
  }
  return [shown, labels.textVersion + '\n' + other].join('\n\n');
}
