// An email with its formatting, for the phone. A person approves what they see,
// so it is built anew from the parsed message with only the tags and styles
// listed here (formatted-style.ts), must say exactly what the text version says,
// and every word in it must be readable (formatted-check.ts). Anything else, and
// the text is what the person gets.
import { defaultTreeAdapter as tree, html as spec, type DefaultTreeAdapterTypes } from 'parse5';
import { sanitizeWithPolicy } from '@/lib/sanitizeSignatureHtmlServer';
import { neutralizeText } from '@/lib/textSafety';
import { ownWords } from '../../../../../supabase/functions/mcp-server/own-words.ts';
import { partOf, placedTreeOf } from './email-tree';
import { boxOf, isColumn, kindOf, markerOf, pictureOf, sizeIn, spacesOf, textOf, usualKind, type Kind } from './formatted-box';
import { allSeen, breaks, fromRight, numberIn, numbersOf, refuse, roomFor } from './formatted-check';
import { base, black, colorOf, least, legible, rgb, rulesOf, settled, sides, sizeOf, spend, styleOf, white, type Marks, type Raw, type Rgb, type Work } from './formatted-style';
import { reviewLabels } from './review-notes';
import { reviewText, wordsOf } from './review-text';

type Node = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;
export type Formatted = {
  /** Links go to "link:0" and so on, never to an address. Pictures are only the ones inside the email. */
  html: string;
  /** What each link says and where it goes, for the app to show before it opens one. */
  links: { text: string; href: string }[];
  /** The email chose colors of its own, or has pictures: it belongs on white. */
  colors: boolean;
  /** Pictures that are not shown: on the internet, or kept with the mailbox. */
  remote: number;
  missing: number;
};

const kept = new Set(['a', 'b', 'blockquote', 'br', 'caption', 'cite', 'code', 'dd', 'del', 'div', 'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'pre', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'table', 'tbody',
  'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul']);
const asBlock = new Set(['address', 'article', 'aside', 'body', 'center', 'details', 'fieldset', 'figcaption', 'figure', 'footer', 'header', 'html',
  'legend', 'main', 'nav', 'section', 'summary']);
/** Formatting on its own, whatever its style says. A paragraph, a link, a line or a quote is not. */
const shaped = new Set(['b', 'code', 'del', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'i', 'ins', 'kbd', 'li', 'mark', 'pre', 's', 'samp', 'strike',
  'strong', 'sub', 'sup', 'u']);
const ratio: Record<string, number> = { h1: 2, h2: 1.5, h3: 1.17, h5: 0.83, h6: 0.75, small: 0.83, sub: 0.83, sup: 0.83, code: 0.92, kbd: 0.92, pre: 0.92, samp: 0.92 };
const [blue, yellow]: Rgb[] = [[0, 0, 238], [255, 229, 138]];
const numbering: Record<string, string> = { 1: 'decimal', a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman' };
const most = { html: 1_000_000, links: 1000, work: 5_000_000 };
/** How much of its space an email keeps: the most between two things, the empty lines in a row, and whether its tables have
 * round corners. When the check says no, the next one is tried. */
const manners = [{ tall: 48, lines: 4, round: true }, { tall: 48, lines: 4, round: false }, { tall: 8, lines: 1, round: false }];

const above = (size: string, more: Raw = {}): Raw => ({ 'margin-top': size, 'margin-bottom': size, ...more });
/** What an email does not have to say. The app's page has none of it, so that nothing here can be another size there. */
const usual: Record<string, Raw> = {
  p: above('1em'), dl: above('1em'), pre: above('1em'), ul: above('1em'), ol: above('1em'), hr: above('1em'),
  blockquote: above('.8em', { 'padding-left': '12px' }),
  ...Object.fromEntries(['.67em', '.83em', '1em', '1.33em', '1.67em', '2.33em'].map((size, i) => ['h' + (i + 1), above(size, { 'line-height': '1.25' })])),
  ...Object.fromEntries(['td', 'th'].map(tag => [tag, Object.fromEntries(sides.map(side => ['padding-' + side, '1px']))])),
};

const policy = {
  label: 'formatted',
  allowedTags: kept,
  allowedAttr: new Set(['alt', 'class', 'colspan', 'dir', 'href', 'reversed', 'rowspan', 'src', 'start', 'style', 'value']),
  allowedStyleProps: new Set(['background-color', 'border', 'border-bottom', 'border-collapse', 'border-left', 'border-left-width', 'border-radius', 'border-right',
    'border-spacing', 'border-top', 'border-top-width', 'color', 'display', 'font-family', 'font-size', 'font-style', 'font-weight', 'height', 'line-height',
    'list-style-position', 'list-style-type', 'margin', 'max-width', 'min-height', 'min-width', 'overflow-wrap', 'padding', 'text-align', 'text-decoration',
    'text-transform', 'vertical-align', 'white-space', 'width']),
  isAllowedHref: (probe: string) => /^link:\d{1,4}$/.test(probe),
  isAllowedSrc: (probe: string) => /^data:image\/(?:png|gif|jpe?g|webp|bmp);base64,[a-z0-9+/=]+$/.test(probe),
  requireImgSrc: true,
  maxLength: most.html,
};

/** Style sheets that only have fonts. Any other one could change every word. */
const fonts = /^(?:https?:)?\/\/(?:fonts\.googleapis\.com|fonts\.bunny\.net|use\.typekit\.net)\//i;

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const squeeze = (text: string) => neutralizeText(text).replace(/\s+/g, ' ').trim();
const spread = (color: Rgb) => Math.max(...color) - Math.min(...color);
/** Gray to black, the color of ordinary text. */
const ordinary = (color: Rgb) => Math.max(...color) <= 130 && spread(color) <= 32;
const linkBlue = ([r, g, b]: Rgb) => b > g && b - r >= 60;
/** How far a cell reaches over others. Browsers do not agree on zero, and nothing has a hundred columns. */
const reach = (name: string, value: string | undefined) => {
  const cells = numberIn(value) ?? 1;
  return cells === 1 ? '' : cells > 1 && cells <= 100 ? ` ${name}="${cells}"` : refuse();
};

/** What an element is before anybody gives it a style: the browser's own values, and what its attributes say. */
function hints(tag: string, attr: (name: string) => string | undefined, cells: Raw, nested: boolean): Raw {
  const raw: Raw = { ...(nested && /^[ou]l$/.test(tag) ? {} : usual[tag]), ...(tag === 'td' || tag === 'th' ? cells : tag === 'center' ? { 'text-align': 'center' } : {}) };
  const set = (property: string, value?: string) => { if (value?.trim() && value.length < 200) raw[property] = value.trim(); };
  const color = (value?: string) => value?.trim().replace(/^(?=[0-9a-f]{6}$)/i, '#');
  const length = (value?: string) => value?.trim().replace(/^\d+$/, '$&px');
  const align = attr('align')?.toLowerCase();
  if (tag === 'table') {
    if (align === 'center') { raw['margin-left'] = 'auto'; raw['margin-right'] = 'auto'; }
    if (Number(attr('border')) > 0) raw['border-collapse'] = 'collapse';
    set('border-spacing', length(attr('cellspacing')));
  } else if (tag !== 'img') set('text-align', align);
  if (tag === 'font') {
    set('color', color(attr('color')));
    set('font-family', attr('face'));
    set('font-size', ['', 'x-small', 'small', 'medium', 'large', 'x-large', 'xx-large', 'xx-large'][Number(attr('size'))]);
  }
  if (/^(?:[ou]l|li)$/.test(tag)) set('list-style-type', numbering[attr('type')?.trim() ?? ''] ?? attr('type'));
  set('background-color', color(attr('bgcolor')));
  set('vertical-align', attr('valign')?.toLowerCase());
  set('width', length(attr('width')));
  set('height', length(attr('height')));
  return raw;
}

/** Everything that an element takes over from what it is in. */
type Here = {
  size: number;
  /** What the email wants, and what is written. Nothing while it is one of the app's own colors, which are made for its page. */
  color?: Rgb;
  shown?: Rgb;
  /** How strong the app's own color is. */
  tone: 'ink' | 'soft';
  background?: Rgb;
  /** That belongs to a line of text of this size, or to a block that a table can be wider than. */
  flat: number;
  loose: boolean;
  /** What is behind the table. Its caption stands on that. */
  outside?: Rgb;
  /** Its lines stay, or its blanks as well. */
  pre: '' | 'pre-line' | 'pre-wrap';
  /** From which side the words are read, once the email has said so. A block within a line takes that over, but the line itself
   * does not turn. */
  dir?: string;
  /** It is known from which side its lines are read. Otherwise the first letter says so, which can only be a surprise when some
   * of them are read from the right. */
  sided: boolean;
  right: boolean;
  link: boolean;
  struck: boolean;
  rtl: boolean;
  /** Nothing around it depends on how wide it is. */
  free: boolean;
  /** What is left to both sides together, and how much of the line it is in has gone to that. */
  wide: number;
  inset: number;
  cells: Raw;
  /** The list it is in: how much room there is in front of the items, and what they are marked with. */
  list?: { room: number; marker: string; numbers: ReturnType<typeof numbersOf> };
  own: boolean;
};

/** The colors of an element, so that its words can be read. `css`: what has to be written for that. */
function paint(raw: Raw, up: Here, { tag, kind, column, link, size, filled }: { tag: string; kind: Kind; column: boolean; link: boolean; size: number; filled: boolean }) {
  const outer = tag === 'caption' ? up.outside : up.background;
  const asked = colorOf(raw['background-color'], outer ?? white);
  // White on white says nothing, and would be a bright patch in a dark app.
  const own = asked && (outer || Math.min(...asked) < 250) ? settled(asked) : undefined;
  // Behind a line of text a background is only as high as that, and behind a block only as wide. What can be larger brings its own.
  const lifted = /^su[bp]$/.test(tag) || /^(?:top|middle|bottom|su)/i.test(raw['vertical-align'] ?? '');
  const larger = tag === 'caption' || (up.flat ? kind !== 'inline' || size > up.flat || lifted : up.loose && (kind === 'table' || column));
  const background = own ?? (tag === 'mark' ? yellow : filled && larger ? outer : undefined);
  const behind = background ?? outer;

  const given = colorOf(raw.color, behind ?? white);
  // The usual colors of text and links are left to the app, which has them for light and dark.
  const usually = !behind && given && (link ? linkBlue(given) : !up.shown && ordinary(given));
  const color = given ?? (link ? blue : up.color);
  const shown = behind ? legible(color ?? black, behind) : usually || (link && !given) ? undefined
    : given || up.background ? legible(color ?? black, white) : up.shown;
  const tone = usually && !link ? Math.max(...given!) < 85 ? 'ink' : 'soft' : tag === 'blockquote' && !shown ? 'soft' : up.tone;
  const css = [
    filled && shown && (link || String(shown) !== String(up.shown)) && 'color: ' + rgb(shown),
    background && 'background-color: ' + rgb(background),
  ].filter(one => typeof one === 'string');
  return { css, own, color, shown, background: behind, tone,
    flat: background ? kind === 'inline' ? size : 0 : kind === 'inline' ? up.flat : 0,
    loose: background ? kind === 'block' || kind === 'piece' : up.loose };
}

/** Words that only classic Outlook shows. */
const outlookOnly = (comment: string) => /^\[if[^\]]*\]>/i.test(comment) && (function spoken(node: Node): boolean {
  if (tree.isTextNode(node)) return /\S/.test(neutralizeText(node.value));
  return 'childNodes' in node && !(tree.isElementNode(node) && ['style', 'xml'].includes(node.tagName)) && node.childNodes.some(spoken);
})(partOf(comment.slice(comment.indexOf(']>') + 2)) as unknown as Node);

/** Invisible characters go, except for the ones that say in which order words are read and how letters join. */
const visible = (text: string) => text.replace(/[^\u200c-\u200f\u202a-\u202c\u2066-\u2069]+/g, part => neutralizeText(part));
/** Of blanks that are kept in a row, as many as two tabs. */
function shorter(blanks: string) {
  let room = 16;
  return [...blanks.slice(0, room)].filter(sign => (room -= sign === '\t' ? 8 : 1) >= 0).join('');
}
const spoken = (node: Node): string => tree.isTextNode(node) ? node.value : !tree.isElementNode(node) ? '' : node.tagName === 'img'
  ? ' ' + (node.attrs.find(({ name }) => name === 'alt')?.value ?? '') + ' ' : node.childNodes.map(spoken).join('');
/** The first letter says from which side an element is read. The parts that say it themselves do not count. */
function firstLetter(node: Node, work: Work): string | undefined {
  if (tree.isTextNode(node)) { spend(work, node.value.length); return /[\p{L}\u200e\u200f]/u.exec(node.value)?.[0]; }
  for (const child of tree.isElementNode(node) ? node.childNodes : []) {
    if (tree.isElementNode(child) && (child.tagName === 'bdi' || child.attrs.some(({ name }) => name === 'dir'))) continue;
    const letter = firstLetter(child, work);
    if (letter) return letter;
  }
}
/** Whether a column has a word so long that it would be wider than a phone. */
function endless(column: Node, work: Work) {
  let run = 0;
  return (function look(node: Node): boolean {
    if (tree.isTextNode(node)) {
      spend(work, node.value.length);
      return node.value.split(breaks).some((word, i) => (run = (i ? 0 : run) + word.length) > 20);
    }
    if (!tree.isElementNode(node) || node.tagName === 'table') return false;
    if (node.tagName === 'br' || asBlock.has(node.tagName) || usualKind(node.tagName) !== 'inline') run = 0;
    return node.childNodes.some(look);
  })(column);
}

/** Null for a message that cannot be shown faithfully this way. */
function build(html: string, image: string, { tall, lines, round }: typeof manners[number]): (Formatted & { real: boolean }) | null {
  if (html.length > most.html) return null;
  const document = placedTreeOf(html);
  const sheets: string[] = [];
  const [worded, filled, pictured, tables, leftward] = [new Set<Node>(), new Set<Node>(), new Set<Node>(), new Set<Node>(), new Set<Node>()];
  let swapped = false;
  (function look(node: Node): void {
    if (tree.isTextNode(node) && /\S/.test(neutralizeText(node.value))) worded.add(node);
    if (tree.isTextNode(node) && fromRight.test(node.value)) leftward.add(node);
    if (tree.isCommentNode(node) && outlookOnly(node.data)) refuse();
    if (!('childNodes' in node)) return;
    const name = tree.isElementNode(node) ? node.tagName : '';
    const attr = (key: string) => tree.isElementNode(node) ? node.attrs.find(attribute => attribute.name === key)?.value.trim() ?? '' : '';
    if (name === 'area' || (name === 'link' && /stylesheet/i.test(attr('rel')) && !fonts.test(attr('href')))) refuse();
    swapped ||= !!attr('srcset');
    if (name === 'style') sheets.push(node.childNodes.map(child => tree.isTextNode(child) ? child.value : '').join(''));
    if (['script', 'style', 'title'].includes(name)) return;
    for (const child of node.childNodes) {
      look(child);
      if (worded.has(child)) worded.add(node);
      if (worded.has(child) || filled.has(child)) filled.add(node);
      if (pictured.has(child)) pictured.add(node);
      if (tables.has(child)) tables.add(node);
      if (leftward.has(child)) leftward.add(node);
    }
    if (name === 'img' || name === 'hr' || name === 'svg') filled.add(node);
    if (name === 'img' || name === 'svg' || attr('background')) pictured.add(node);
    if (name === 'table') tables.add(node);
  })(document as unknown as Node);
  const rules = rulesOf(sheets.join('\n'));

  const end = ownWords(html)?.keptAt ?? html.length;
  const links: Formatted['links'] = [];
  const path: Marks[] = [];
  const work = { left: most.work };
  let [real, colors, remote, missing, blank] = [false, false, 0, 0, 0];

  function absent(source: string, alt: string) {
    const place = /^https?:/i.test(source) && URL.canParse(source) ? new URL(source).hostname : '';
    if (/^cid:/i.test(source)) missing++; else remote++;
    blank = 0;
    return '<span class="picture">' + escape([image, [squeeze(alt), place].filter(Boolean).join(', ')].filter(Boolean).join(': ')) + '</span>';
  }

  /** Makes room in front of the items for what they are marked with. */
  function listOf(node: Element, raw: Raw, { rtl, wide, size }: { rtl: boolean; wide: number; size: number }): Here['list'] {
    const [marker, numbers] = [markerOf(raw) ?? (node.tagName === 'ul' ? 'disc' : 'decimal'), numbersOf(node)];
    if (marker === 'none') return { room: 0, marker, numbers };
    const need = [...numbers.values()].reduce((need, number) => Math.max(need, roomFor(marker, number)), 1.5);
    // Four digits and more, and letters that count as numbers, stand in front of the words of their item instead.
    const room = need < 3.2 && need * size <= wide ? need * size : 0;
    for (const side of ['margin-left', 'margin-right', 'padding-left', 'padding-right']) raw[side] = '0';
    raw[rtl ? 'padding-right' : 'padding-left'] = room ? need + 'em' : '12px';
    return { room, marker, numbers };
  }

  function write(node: Node, up: Here): string {
    if (tree.isTextNode(node)) {
      if (worded.has(node)) blank = 0;
      // Enough blanks in a row, or empty lines, push the rest of a message out of sight.
      const text = visible(node.value).replace(/(?:\u00a0[ \t\r\n]*){41,}/g, '\u00a0'.repeat(40))
        // These reach over the end of a line as well, and there they are never taken away.
        .replace((up.flat || up.struck) && !up.free ? /[\u1680\u2000-\u2006\u2008-\u200a\u205f\u3000]/g : /$^/, ' ');
      return escape(up.pre ? text.replace(/(?:\n[ \t\r]*){5,}(?=\n)/g, '\n'.repeat(lines)).replace(/[ \t]{3,}/g, shorter) : text);
    }
    if (tree.isElementNode(node) && node.tagName === 'svg') return absent('cid:', '');
    if (!tree.isElementNode(node) || node.namespaceURI !== spec.NS.HTML || ['col', 'colgroup', 'head', 'script', 'style', 'title'].includes(node.tagName)) return '';
    const tag = node.tagName;
    const has = filled.has(node);
    if ((tag === 'br' || (!has && (asBlock.has(tag) || /^(?:p|div|h\d|ul|ol|blockquote|pre|table)$/.test(tag)))) && ++blank > lines) return '';
    if (tag === 'br') return '<br>';
    const attr = (name: string) => node.attrs.find(attribute => attribute.name === name)?.value;
    path.push({ tag, marks: new Set([...(attr('class')?.split(/\s+/).filter(Boolean).map(name => '.' + name) ?? []), ...(attr('id') ? ['#' + attr('id')!.trim()] : [])]) });
    const raw = styleOf(rules, path, hints(tag, attr, up.cells, !!up.list), attr('style') ?? '', work);
    const own = node.sourceCodeLocation ? node.sourceCodeLocation.startOffset < end : up.own;
    const out = tag === 'img' ? drawing(node, attr, raw, up, own) : element(node, attr, raw, up, own);
    path.pop();
    return out;
  }

  function drawing(node: Element, attr: (name: string) => string | undefined, raw: Raw, up: Here, own: boolean) {
    const source = attr('src')?.trim() ?? '';
    real ||= own && !!source;
    if (!/^data:image\/(?:png|gif|jpe?g|webp|bmp);base64,/i.test(source)) return source ? absent(source, attr('alt') ?? '') : '';
    // Another picture could be shown in place of this one.
    if (swapped) refuse();
    [blank, colors] = [0, true];
    const css = pictureOf(raw, up.size, tall).join('; ');
    return `<img src="${escape(source.replace(/\s+/g, ''))}" alt="${escape(squeeze(attr('alt') ?? ''))}"${css && ` style="${css}"`}>`;
  }

  function element(node: Element, attr: (name: string) => string | undefined, raw: Raw, up: Here, own: boolean) {
    const tag = node.tagName;
    const href = tag === 'a' ? attr('href')?.trim() : undefined;
    const link = !!href && !href.startsWith('#');
    if ((link && up.link) || raw.counter) refuse();
    // In an old kind of page a paragraph can have a table in it. The app's page would end it there.
    const name = asBlock.has(tag) || (tag === 'p' && tables.has(node)) ? 'div' : tag === 'a' && !link ? 'span' : kept.has(tag) ? tag : 'span';
    const has = filled.has(node);
    const given = sizeOf(raw['font-size'], up.size);
    const size = given ?? Math.min(40, Math.max(least.size, up.size * (ratio[tag] ?? 1)));
    const kind = kindOf(name, raw, size, has && !!colorOf(raw['background-color'], white));

    const css = textOf(raw, size, link || up.link);
    const inline = kind === 'inline';
    const struck = up.struck || /^(?:s|del|strike)$/.test(tag);
    if (up.struck && kind === 'piece') refuse();
    // Blanks are kept only where it is known from which side a line is read, and never where they would show. They reach over
    // the end of a line: there they could push its words out on the other side, or lie over the words beside it.
    const wanted = spacesOf(raw) ?? (tag === 'pre' ? 'pre-wrap' : up.pre);
    const shows = !up.free && (struck || (inline && (up.flat || tag === 'mark' || colorOf(raw['background-color'], white))));
    const pre = wanted && (shows || (inline && up.right && !up.sided)) ? 'pre-line' : wanted;
    if (pre !== (tag === 'pre' ? 'pre-wrap' : up.pre)) css.push('white-space: ' + (pre || 'normal'));
    const unsided = pre && !up.dir && !up.sided && !inline;
    const asked = [attr('dir'), raw.direction, tag === 'bdi' || (unsided && leftward.has(node)) ? 'auto' : ''].map(one => one?.trim().toLowerCase() ?? '')
      .find(one => /^(?:ltr|rtl|auto)$/.test(one));
    const written = asked === 'auto' ? fromRight.test(firstLetter(node, work) ?? '') ? 'rtl' : 'ltr' : asked;
    const dir = written ?? up.dir;
    const rtl = inline ? up.rtl : dir === 'rtl';
    const free = up.free && !rtl && kind !== 'cell' && kind !== 'piece';
    if (tag === 'dd') raw[rtl ? 'margin-right' : 'margin-left'] ??= '24px';

    // Read from the right, one that is too wide would be cut off on the left.
    const column = !rtl && !up.rtl && (up.sided || !up.right) && !up.inset && isColumn(raw, kind, has) && !endless(node, work);
    const colored = paint(raw, up, { tag, kind, column, link, size, filled: has });
    if (size !== up.size) css.push('font-size: ' + sizeIn(size));
    css.push(...colored.css);
    // The line of a link ends at a piece in it.
    if (up.link && kind === 'piece') css.push('text-decoration: underline');
    const list = tag === 'ul' || tag === 'ol' ? listOf(node, raw, { rtl, wide: up.wide, size }) : up.list;
    const box = boxOf(raw, { size, background: colored.background ?? white, kind, filled: has, tall,
      // Room within a line would make it longer than there is room for, and its background with it. A picture in it can be as wide as the line.
      wide: inline && (rtl || up.right || up.flat || pictured.has(node) || !worded.has(node)) ? 0 : up.wide + (kind === 'piece' ? 40 : 0), inset: up.inset, round, list: tag === 'ul' || tag === 'ol', free, column });
    css.push(...box.css);
    const usualPlace = usualKind(name);
    if (kind !== usualPlace || (tag === 'li' && raw.display)) css.push('display: ' + (kind === 'piece' ? 'inline-block' : kind));
    const bare = !css.some(one => /^border(?:-(?:top|right|bottom|left))?: /.test(one));
    if (tag === 'hr' && bare) css.push('border-top-width: 1px');
    const quoted = tag === 'blockquote' && bare && up.wide >= 16;
    if (quoted) css.push('border-left-width: 3px');
    const marker = markerOf(raw);
    if (marker && (list !== up.list || tag === 'li')) css.push('list-style-type: ' + marker);
    if (tag === 'li') {
      const number = up.list?.numbers.get(node);
      if (number === undefined || rtl !== up.rtl || roomFor(marker ?? up.list!.marker, number) * size > up.list!.room || colored.own) css.push('list-style-position: inside');
    }
    if (kind === 'cell' && endless(node, work)) css.push('overflow-wrap: anywhere', 'min-width: 9rem');
    // Read from the right, a table that is too wide would be cut off on the left.
    if (rtl && !up.rtl && kind === 'block' && tables.has(node)) css.push('min-width: min-content');

    // The color of the page behind everything says nothing about the words.
    const painted = colored.own && (Math.min(...colored.own) < 235 || spread(colored.own) > 8);
    if (own && worded.has(node) && (shaped.has(tag) || painted || (colored.shown && !colored.background && !link) || size >= Math.max(19, up.size * 1.25) ||
        css.includes('font-weight: bold') || css.includes('font-style: italic') || (!link && css.includes('text-decoration: underline')) ||
        (tag === 'tr' && node.childNodes.filter(cell => worded.has(cell)).length > 1))) real = true;
    colors ||= !!colored.own || (!!colored.shown && !colored.background);

    const { css: _, own: _own, ...look } = colored;
    const here: Here = {
      ...look, size, outside: kind === 'table' ? up.background : up.outside, link: up.link || link, rtl, free, own, list,
      wide: Math.max(0, up.wide - box.across - (quoted ? 3 : 0)),
      inset: inline ? up.inset + box.across : 0,
      cells: tag !== 'table' ? up.cells : Object.fromEntries(sides.flatMap(side => [
        ...(Number(attr('border')) > 0 ? [['border-' + side, '1px solid #ccc']] : []),
        ...(/^\d+$/.test(attr('cellpadding') ?? '') ? [['padding-' + side, attr('cellpadding') + 'px']] : [])])),
      pre, dir, sided: up.sided || !!unsided || (!!dir && !inline), right: inline ? up.right : leftward.has(node), struck,
    };
    const index = link ? links.push({ text: squeeze(spoken(node)).slice(0, 300), href: href.slice(0, 8001) }) - 1 : 0;
    const picture = attr('background')?.trim();
    const inside = (picture ? absent(picture, '') : '') + node.childNodes.map(child => write(child, here)).join('');
    const more = [
      link && ` href="link:${index}"`,
      written && ` dir="${written}"`,
      ...(kind === 'cell' ? ['colspan', 'rowspan'] : []).map(name => reach(name, attr(name))),
      ...(tag === 'ol' ? ['start'] : tag === 'li' ? ['value'] : []).map(name => numberIn(attr(name)) !== undefined && ` ${name}="${numberIn(attr(name))}"`),
      tag === 'ol' && attr('reversed') !== undefined && ' reversed=""',
      colored.tone !== up.tone && ` class="${colored.tone}"`,
      css.length && ` style="${css.join('; ')}"`,
    ].filter(Boolean).join('');
    if (name === 'hr') { blank = 0; return `<hr${more}>`; }
    return !more && (name === 'span' || tag === 'html' || tag === 'body') ? inside : `<${name}${more}>${inside}</${name}>`;
  }

  const here: Here = { size: base, tone: 'ink', flat: 0, loose: false, pre: '', struck: false, sided: false, right: leftward.has(document as unknown as Node), link: false, rtl: false, free: true, wide: 80, inset: 0, cells: {}, own: true };
  const out = document.childNodes.map(child => write(child, here)).join('');
  return links.length > most.links ? null : { html: out, links, colors, remote, missing, real };
}

/** Whether a message has formatting that its words alone do not show. Its signature and what it quotes do not count. */
export function hasFormatting(html: string) {
  try { return !!build(html, '', manners[0])?.real; } catch { return false; }
}

/** The message with its formatting, or null when that would not say the same as its text, or not so that everybody can read it. */
export function formatted(html: string, image: string): Formatted | null {
  let words: string | undefined;
  for (const manner of manners) {
    try {
      const built = build(html, image, manner);
      if (!built?.real || built.html.length > most.html) return null;
      const { real: _, ...message } = built;
      const clean = sanitizeWithPolicy(message.html, policy);
      words ??= wordsOf(html);
      // Our own words in place of a picture have no tags in them.
      if (wordsOf(clean.replace(/<span class="picture">[^<]*<\/span>/g, '')) !== words) return null;
      if (allSeen(clean, message.links.length, message.colors)) return { ...message, html: clean };
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  return null;
}

/**
 * What the app shows instead of `body`, the text of the review. That starts with
 * notes and can end with a differing text part: both stay, as text.
 */
export function formattedReview({ html, text }: { html: string; text: string }, body: string, language?: string) {
  const labels = reviewLabels(language);
  const message = formatted(html, labels.image);
  const all = reviewText(html, text, labels);
  if (!message || !body.endsWith(all)) return null;
  return { ...message, before: body.slice(0, -all.length).trim(), after: all.slice(reviewText(html, '', labels).length).trim() };
}
