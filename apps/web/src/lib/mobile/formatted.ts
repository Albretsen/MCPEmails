// An email with its formatting, for the phone. A person approves what they see,
// so it is built anew from the parsed message with only the tags and styles
// listed here (formatted-style.ts), and must say exactly what the text version
// says. Anything else, and the text is what the person gets.
import { defaultTreeAdapter as tree, html as spec, parse, type DefaultTreeAdapterTypes } from 'parse5';
import { sanitizeWithPolicy } from '@/lib/sanitizeSignatureHtmlServer';
import { neutralizeText } from '@/lib/textSafety';
import { ownWords } from '../../../../../supabase/functions/mcp-server/own-words.ts';
import { colorOf, contrast, lengthOf, rgb, rulesOf, shapeOf, sizeOf, styleOf, type Marks, type Raw, type Rgb, type Rule } from './formatted-style';
import { reviewLabels } from './review-notes';
import { reviewText, wordsOf } from './review-text';

type Node = DefaultTreeAdapterTypes.ChildNode;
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
const inline = new Set(['a', 'span', 'font', 'b', 'strong', 'i', 'em', 'u', 'small', 'code']);
const ratio: Record<string, number> = { h1: 2, h2: 1.5, h3: 1.17, h5: 0.83, h6: 0.75, small: 0.83, sub: 0.83, sup: 0.83 };
const white: Rgb = [255, 255, 255];
const black: Rgb = [0, 0, 0];
const blue: Rgb = [0, 0, 238];
/** The size of text without one of its own, and what every size is written as a share of: the app's
 * page starts from the same, times the size of text the person chose (src/message/document.ts). */
const base = 17;
const most = { html: 1_000_000, links: 1000, rules: 500, work: 5_000_000 };

const policy = {
  label: 'formatted',
  allowedTags: kept,
  allowedAttr: new Set(['alt', 'class', 'colspan', 'dir', 'href', 'rowspan', 'src', 'start', 'style']),
  allowedStyleProps: new Set(['background-color', 'border-collapse', 'border-radius', 'border-spacing', 'color', 'display', 'font-family', 'font-size',
    'font-style', 'font-weight', 'height', 'line-height', 'list-style-type', 'max-width', 'min-height', 'text-align', 'text-decoration', 'text-transform',
    'vertical-align', 'white-space', 'width', ...['border', 'margin', 'padding'].flatMap(name => [name, name + '-top', name + '-right', name + '-bottom', name + '-left'])]),
  isAllowedHref: (probe: string) => /^link:\d{1,4}$/.test(probe),
  isAllowedSrc: (probe: string) => /^data:image\/(?:png|gif|jpe?g|webp|bmp);base64,[a-z0-9+/=]+$/.test(probe),
  requireImgSrc: true,
  maxLength: most.html,
};

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const squeeze = (text: string) => neutralizeText(text).replace(/\s+/g, ' ').trim();
const spread = (color: Rgb) => Math.max(...color) - Math.min(...color);
/** Gray to black, the color of ordinary text. */
const ordinary = (color: Rgb) => Math.max(...color) <= 130 && spread(color) <= 32;
const linkBlue = ([r, g, b]: Rgb) => b > g && b - r >= 60;

function hints(tag: string, attr: (name: string) => string | undefined, cells: Raw): Raw {
  const raw: Raw = tag === 'td' || tag === 'th' ? { ...cells } : tag === 'center' ? { 'text-align': 'center' } : {};
  const set = (property: string, value?: string) => { if (value?.trim()) raw[property] = value.trim(); };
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
  set('background-color', color(attr('bgcolor')));
  set('vertical-align', attr('valign')?.toLowerCase());
  set('width', length(attr('width')));
  set('height', length(attr('height')));
  return raw;
}

/** How wide, in a page that is only as wide as a phone. */
function widthOf(tag: string, raw: Raw, size: number): string[] {
  const share = Number(/^(\d{1,3})(?:\.\d+)?%$/.exec(raw.width ?? '')?.[1]);
  const [width, limit] = [lengthOf(raw.width, size), lengthOf(raw['max-width'], size)];
  if (share > 0 && share <= 100) return ['width: ' + share + '%', ...(limit && limit > 160 ? ['max-width: ' + Math.round(limit) + 'px'] : [])];
  if (tag === 'img') return width || limit ? ['width: ' + Math.round(Math.min(width ?? limit!, limit ?? width!)) + 'px'] : [];
  const cell = tag === 'td' || tag === 'th';
  const wide = limit ?? width;
  if (!wide || wide < 1) return [];
  if (wide <= 160) return ['width: ' + Math.round(wide) + 'px'];
  // A page laid out for a computer gives its room up. On a wider screen it keeps its shape.
  return cell ? [] : ['max-width: ' + Math.round(wide) + 'px', ...(tag === 'table' ? ['width: 100%'] : [])];
}

/** `tone`: how strong the app's own text color is there, as long as the email has not chosen another. */
type Here = { size: number; color?: Rgb; colored: boolean; tone: 'ink' | 'soft'; background?: Rgb; pre: boolean; cells: Raw; own: boolean };

/** Null for a message that cannot be shown faithfully this way. */
function build(html: string, image: string): (Formatted & { real: boolean }) | null {
  if (html.length > most.html) return null;
  const document = parse(html, { scriptingEnabled: false, sourceCodeLocationInfo: true });
  const sheets: string[] = [];
  const worded = new Set<Node>();
  const filled = new Set<Node>();
  let [elements, faithful] = [0, true];
  (function look(node: Node): void {
    if (tree.isTextNode(node) && /\S/.test(neutralizeText(node.value))) worded.add(node);
    // Classic Outlook shows the words in these, and only Outlook does.
    if (tree.isCommentNode(node) && /^\[if[^\]]*\]>/i.test(node.data) && (node.data.length > 20_000 || /[^\s<>]/.test(node.data
      .replace(/^\[if[^\]]*\]>|<!\[endif\]$/gi, '').replace(/<(style|xml)\b[^<>]*>[\s\S]*?<\/\1>|<[^<>]*>|&nbsp;/gi, '')))) faithful = false;
    if (!('childNodes' in node)) return;
    const name = tree.isElementNode(node) ? node.tagName : '';
    elements++;
    if (name === 'style') sheets.push(node.childNodes.map(child => tree.isTextNode(child) ? child.value : '').join(''));
    if (['script', 'style', 'title'].includes(name)) return;
    for (const child of node.childNodes) {
      look(child);
      if (worded.has(child)) worded.add(node);
      if (worded.has(child) || filled.has(child)) filled.add(node);
    }
    if (name === 'img' || name === 'hr') filled.add(node);
  })(document as unknown as Node);
  const rules: Rule[] = rulesOf(sheets.join('\n'));
  if (!faithful || rules.length > most.rules || rules.length * elements > most.work) return null;

  const end = ownWords(html)?.keptAt ?? html.length;
  const links: Formatted['links'] = [];
  const path: Marks[] = [];
  let [real, colors, remote, missing, blank] = [false, false, 0, 0, 0];

  function absent(source: string, alt: string) {
    const place = /^https?:/i.test(source) && URL.canParse(source) ? new URL(source).hostname : '';
    if (/^cid:/i.test(source)) missing++; else remote++;
    blank = 0;
    return '<span class="picture">' + escape([image, [squeeze(alt), place].filter(Boolean).join(', ')].filter(Boolean).join(': ')) + '</span>';
  }
  const said = (node: Node): string => tree.isTextNode(node) ? node.value : !tree.isElementNode(node) ? '' : node.tagName === 'img'
    ? ' ' + (node.attrs.find(({ name }) => name === 'alt')?.value ?? '') + ' ' : node.childNodes.map(said).join('');

  function write(node: Node, up: Here): string {
    if (tree.isTextNode(node)) {
      const text = escape(neutralizeText(node.value));
      if (!worded.has(node)) return text;
      blank = 0;
      const behind = up.background ?? white;
      // Words in nearly the color behind them would be approved without having been read.
      if (contrast(up.color ?? black, behind) >= 2.3) return text;
      return `<span style="color: ${rgb(contrast(black, behind) > contrast(white, behind) ? black : white)}">${text}</span>`;
    }
    if (!tree.isElementNode(node) || node.namespaceURI !== spec.NS.HTML || ['head', 'script', 'style', 'title'].includes(node.tagName)) return '';
    const tag = node.tagName;
    const attr = (name: string) => node.attrs.find(attribute => attribute.name === name)?.value;
    const [has, block] = [filled.has(node), asBlock.has(tag) || /^(?:p|div|h\d|li|ul|ol|blockquote|pre|table)$/.test(tag)];
    // Enough empty lines push the rest of a message out of sight.
    if ((tag === 'br' || (block && !has)) && ++blank > 4) return '';
    if (tag === 'br') return '<br>';
    path.push({ tag, marks: new Set([...(attr('class')?.split(/\s+/).filter(Boolean).map(name => '.' + name) ?? []), ...(attr('id') ? ['#' + attr('id')!.trim()] : [])]) });
    const raw = styleOf(rules, path, hints(tag, attr, up.cells), attr('style') ?? '');
    const own = node.sourceCodeLocation ? node.sourceCodeLocation.startOffset < end : up.own;
    const size = sizeOf(raw['font-size'], up.size) ?? up.size * (ratio[tag] ?? 1);

    let out: string;
    const source = attr('src')?.trim() ?? '';
    if (tag === 'img' && /^data:image\/(?:png|gif|jpe?g|webp|bmp);base64,/i.test(source)) {
      out = `<img src="${escape(source.replace(/\s+/g, ''))}" alt="${escape(squeeze(attr('alt') ?? ''))}" style="${[...shapeOf(raw, { size, background: white, pre: false, inline: false, cell: false, empty: false }), ...widthOf(tag, raw, size)].join('; ')}">`;
      [blank, colors] = [0, true];
      real ||= own;
    } else if (tag === 'img') {
      out = source ? absent(source, attr('alt') ?? '') : '';
      real ||= own && !!source;
    } else {
      const href = tag === 'a' ? attr('href')?.trim() : undefined;
      const link = !!href && !href.startsWith('#');
      const under = up.background ?? white;
      let background = colorOf(raw['background-color'], under);
      // White on white says nothing, and would be a bright patch in a dark app.
      if (background && !up.background && Math.min(...background) >= 250) background = undefined;
      const behind = background ?? up.background;
      const color = colorOf(raw.color, behind ?? white);
      // The usual colors of text and links are left to the app, which has them for light and dark.
      const usual = color && !behind && (link ? linkBlue(color) : !up.colored && ordinary(color));
      const shown = color && !usual;
      const tone = usual && !link ? Math.max(...color) < 85 ? 'ink' : 'soft' : up.tone;
      colors ||= !!background || !!shown;

      const css = shapeOf(raw, { size, background: behind ?? white, pre: up.pre, inline: inline.has(tag), cell: tag === 'td' || tag === 'th', empty: !has });
      if (sizeOf(raw['font-size'], up.size)) css.push('font-size: ' + Math.round(size / base * 1000) / 1000 + 'rem');
      if (shown) css.push('color: ' + rgb(color));
      if (background) css.push('background-color: ' + rgb(background));
      css.push(...widthOf(tag, raw, size));
      const display = /^(?:inline-)?(?:block|flex)$|^inline$/.exec(raw.display?.toLowerCase() ?? '')?.[0].replace('flex', 'block');
      if (display) css.push('display: ' + display);
      // Its edges would lie over the lines above and below.
      else if (inline.has(tag) && background && css.some(one => one.startsWith('padding'))) css.push('display: inline-block');

      // The color of the page behind everything says nothing about the words.
      const box = background && (Math.min(...background) < 235 || spread(background) > 8);
      if (own && worded.has(node) && (shaped.has(tag) || box || (shown && !link) || size >= Math.max(19, up.size * 1.25) ||
          css.includes('font-weight: bold') || css.includes('font-style: italic') || (!link && css.includes('text-decoration: underline')) ||
          (tag === 'tr' && node.childNodes.filter(cell => worded.has(cell)).length > 1))) real = true;

      const cells: Raw = tag !== 'table' ? up.cells : Object.fromEntries(['top', 'right', 'bottom', 'left'].flatMap(side => [
        ...(Number(attr('border')) > 0 ? [['border-' + side, '1px solid #ccc']] : []),
        ...(/^\d+$/.test(attr('cellpadding') ?? '') ? [['padding-' + side, attr('cellpadding') + 'px']] : [])]));
      const here: Here = { size, color: color ?? (link ? blue : up.color), colored: up.colored || !!shown, tone, background: behind, own, cells,
        pre: tag === 'pre' || css.includes('white-space: pre-wrap') || css.includes('white-space: pre-line') || (up.pre && !css.includes('white-space: normal')) };
      const picture = attr('background')?.trim();
      const inside = (picture ? absent(picture, '') : '') + node.childNodes.map(child => write(child, here)).join('');

      const name = asBlock.has(tag) ? 'div' : tag === 'a' && !link ? 'span' : kept.has(tag) ? tag : 'span';
      const more = [
        link && ` href="link:${links.push({ text: squeeze(said(node)).slice(0, 300), href: href.slice(0, 8001) }) - 1}"`,
        /^(?:ltr|rtl|auto)$/i.test(attr('dir') ?? '') && ` dir="${attr('dir')!.toLowerCase()}"`,
        ...['colspan', 'rowspan', 'start'].map(key => /^\d{1,3}$/.test(attr(key) ?? '') && kept.has(tag) && ` ${key}="${attr(key)}"`),
        tone !== up.tone && ` class="${tone}"`,
        css.length && ` style="${css.join('; ')}"`,
      ].filter(Boolean).join('');
      out = name === 'hr' ? `<hr${more}>` : !more && (name === 'span' || tag === 'html' || tag === 'body') ? inside : `<${name}${more}>${inside}</${name}>`;
      if (name === 'hr') blank = 0;
    }
    path.pop();
    return out;
  }

  const here: Here = { size: base, colored: false, tone: 'ink', pre: false, cells: {}, own: true };
  const out = document.childNodes.map(child => write(child, here)).join('');
  return links.length > most.links ? null : { html: out, links, colors, remote, missing, real };
}

/** Whether a message has formatting that its words alone do not show. Its signature and what it quotes do not count. */
export function hasFormatting(html: string) {
  try { return !!build(html, '')?.real; } catch { return false; }
}

/** The message with its formatting, or null when that would not say the same as its text. */
export function formatted(html: string, image: string): Formatted | null {
  const built = build(html, image);
  if (!built?.real) return null;
  const { real: _, ...message } = built;
  const clean = sanitizeWithPolicy(message.html, policy);
  // Our own words in place of a picture have no tags in them.
  if (clean.length > most.html || wordsOf(clean.replace(/<span class="picture">[^<]*<\/span>/g, '')) !== wordsOf(html)) return null;
  return { ...message, html: clean };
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
