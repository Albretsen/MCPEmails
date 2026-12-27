// The last word on a formatted email. A person approves what they see, so every
// word in it has to be readable where the app draws it: large enough, in a color
// that stands out from what is really behind it, never under something else, and
// without a long empty stretch in front of it. This walks the finished page once,
// the way it will be drawn, and says no as soon as one word is not. It also says
// no to every tag, attribute, style and value it does not know, so whatever
// formatted.ts learns to write is refused until it is understood here.
//
// The app's own styles (apps/mobile/src/message/document.ts) have no size and no
// distance for an email, and its tests hold them to that. Where the place of a
// word depends on the phone, the worst case counts.
import { defaultTreeAdapter as tree, html as spec, type DefaultTreeAdapterTypes } from 'parse5';
import { partOf } from './email-tree';
import { phone, roundest, usualKind, type Kind } from './formatted-box';
import { base, contrast, least, spread, white, type Rgb } from './formatted-style';

type Node = DefaultTreeAdapterTypes.ChildNode;
type Element = DefaultTreeAdapterTypes.Element;

const most = {
  /** Pixels without a word, half of a small phone. */
  empty: 320,
  /** To both sides of a word together. */
  across: 136,
  /** A page is as wide as its widest table and is drawn whole. Measured in the size of its smallest words: on a phone, they
   * are then still 7 pixels high before anybody makes them larger. */
  wide: 48,
  columns: 100,
};
/** The least room for a word. */
const narrow = phone - most.across;
/** What most phones have for an email. */
const screen = 329;
/** Two things have a line around them in the app. A picture counts as empty, but nobody takes its frame for the end of
 * the email. The label in the place of one that is left out has a least width. */
const [picture, label] = [75, 68];

/** What leaves ink. Some signs that are blank or all white count as letters or symbols in Unicode. */
const ink = /[^\s\p{Z}\p{C}\p{DI}\p{M}\u25fd\u26aa\u2800\u2b1c\ufffc\u{13441}-\u{13446}\u{1d159}\u{1f5b1}\u{1f90d}]+/u;
const eastern = '[\\u3041-\\u3096\\u30a1-\\u30fa\\u3400-\\u4dbf\\u4e00-\\u9fff\\uac00-\\ud7a3\\uf900-\\ufaff\\u{20000}-\\u{3ffff}]';
/** Where a line can break: at an ordinary blank, and between two signs of Chinese, Japanese or Korean. Not before the small ones.
 * In a cell, wider blanks belong to the word in front of them. */
export const breaks = new RegExp('[ \\t\\n\\r\\f\\u200b]+|' +
  `(?<=${eastern})(?![ぁぃぅぇぉっゃゅょゎゕゖァィゥェォッャュョヮヵヶ])(?=${eastern})`, 'u');
const right = '\\u0590-\\u08ff\\u200f\\ufb1d-\\ufdff\\ufe70-\\ufefc\\u{10800}-\\u{10fff}\\u{1e800}-\\u{1efff}';
/** Hebrew, Arabic and the others that are read from the right, and the sign that says so. Numbers are not, wherever they stand. */
export const fromRight = new RegExp(`[${right}]`, 'u');
const allFromRight = new RegExp(`^(?:(?!\\p{N})[${right}])+$`, 'u');
/** A letter can be put together from many signs. No line breaks inside one, and marks on top of each other cover the lines around it. */
const letters = new Intl.Segmenter('en', { granularity: 'grapheme' });
const endlessLetter = (letter: string) => letter.length > 20 || /\p{M}(?:\p{Cf}*\p{M}){4}/u.test(letter);
/** How wide a sign can be, in "em": as wide as the widest of its kind in any font. */
const widths: [signs: RegExp, em: number][] = [
  [/[a-ln-vx-z\u00a0 .,:;!'()-]/, 0.66], [/\d/, 0.7], [/[A-LN-VX-Z]/, 0.8], [/[\u200b-\u200f\ufe0e\ufe0f]/, 0],
  // Latin, Greek, Cyrillic, Hebrew, Chinese, Japanese and Korean, and the marks that go with them.
  [new RegExp(`[\\0-\\u01c3\\u01cd-\\u01f0\\u01f4-\\u024f\\u0370-\\u045f\\u0590-\\u05ff\\u1e00-\\u1eff\\u2000-\\u2027\\u20ac\\u3000-\\u3029\\u3030-\\u30ff\\uff00-\\uffee]|${eastern}`, 'u'), 1.2],
  // Arabic, the scripts of northern India, Thai, Lao, symbols and emoji.
  [/[\u061b-\u06ff\u0900-\u0aff\u0e00-\u0eff\u20a0-\u20bf\u2190-\u23ff\u2500-\u27bf\u{1f000}-\u{1faff}]/u, 1.5],
  // Whole words in one sign: an Arabic phrase, and the oldest writing there is.
  [/[\ufdfa-\ufdfd\u{12000}-\u{1254f}]/u, 10],
];
const lengthIn = (word: string) => [...word].reduce((em, sign) => em + (widths.find(([signs]) => signs.test(sign))?.[1] ?? 2.8), 0);

export const refuse = (): never => { throw new RangeError('Not every word would be seen'); };

/** A number in an attribute, as a browser reads it. */
export const numberIn = (value: string | undefined) => { const digits = /^\s*([-+]?\d+)/.exec(value ?? '')?.[1]; return digits === undefined ? undefined : +digits; };
/** The numbers of a list's items, as a browser counts them. */
export function numbersOf(list: Element): Map<Node, number> {
  const given = (element: Element, name: string) => numberIn(element.attrs.find(attribute => attribute.name === name)?.value);
  const items = list.childNodes.filter((node): node is Element => tree.isElementNode(node) && node.tagName === 'li');
  const step = list.attrs.some(({ name }) => name === 'reversed') ? -1 : 1;
  let next = given(list, 'start') ?? (step < 0 ? items.length : 1);
  return new Map(items.map(item => {
    const number = given(item, 'value') ?? next;
    // Browsers do not agree on much larger ones.
    if (Math.abs(number) > 999_999) refuse();
    next = number + step;
    return [item, number];
  }));
}
/** The room in "em" that the mark of an item needs, in any font. */
export const roomFor = (marker: string, number: number) => marker === 'none' ? 0 : /roman/.test(marker) ? 11
  : /decimal|alpha|latin/.test(marker) ? String(number).length * 0.65 + 1.2 : 1.42;

const color = (value: string | undefined): Rgb | undefined => {
  if (value === undefined) return;
  const [, r, g, b] = /^rgb\((\d{1,3}), (\d{1,3}), (\d{1,3})\)$/.exec(value) ?? refuse();
  return [+r, +g, +b];
};
const tags = /^(?:a|b|blockquote|caption|cite|code|d[dlt]|del|div|em|h[1-6r]|i|img|ins|kbd|li|mark|[ou]l|p|pre|q|s|samp|small|span|strike|strong|su[bp]|t[dhr]|table|tbody|tfoot|thead|u)$/;
/** Nothing here depends on these. */
const harmless = { 'font-weight': /^(?:bold|normal)$/, 'font-style': /^(?:italic|normal)$/, 'font-family': /^(?:monospace|sans-serif|serif)$/,
  'text-align': /^(?:left|right|center|start|end)$/ };

/** An element as it was written: everything that says something about its place, its size or its color. */
function read(node: Element, parent: { size: number; spread: number }) {
  const tag = node.tagName;
  if (node.namespaceURI !== spec.NS.HTML || !tags.test(tag)) refuse();
  const attrs = new Map(node.attrs.map(({ name, value }) => [name, value]));
  const styles = new Map((attrs.get('style') ?? '').split('; ').filter(Boolean).map(one => one.split(': ') as [string, string]));
  attrs.delete('style');
  // What nobody has taken in the end is unknown.
  const from = (all: Map<string, string>) => (name: string, values: RegExp) => {
    const value = all.get(name);
    all.delete(name);
    return value === undefined || values.test(value) ? value : refuse();
  };
  const [attr, style] = [from(attrs), from(styles)];
  for (const [name, values] of Object.entries(harmless)) style(name, values);

  const size = parseFloat(style('font-size', /^\d+(?:\.\d+)?rem$/) ?? parent.size / base + 'rem') * base;
  const spread = +(style('line-height', /^\d(?:\.\d+)?$/) ?? parent.spread);
  if (!(size >= least.size && size < 41 && spread >= least.line && spread <= 2.4)) refuse();
  const px = (value = '0') => parseFloat(value) * (value.endsWith('rem') ? base : value.endsWith('em') ? size : 1);
  const length = (name: string) => px(style(name, /^\d+(?:\.\d+)?px$/));
  /** Above, right, below, left. */
  const four = (name: string, values: RegExp) => {
    const [top, right = top, bottom = top, left = right] = (style(name, values) ?? '0').split(' ').map(value => value === 'auto' ? 0 : px(value));
    return [top, right, bottom, left];
  };
  const border = /^\d(?:\.\d)?px (?:solid|dashed|dotted|double) (?:currentcolor|rgb\([\d, ]+\))$/;
  const all = style('border', border);
  const lines = ['top', 'right', 'bottom', 'left'].map(side => px((style('border-' + side, border) ?? all)?.split(' ')[0]));
  // In the app's own color.
  for (const [i, side] of [[0, 'top'], [3, 'left']] as const) {
    const plain = length(`border-${side}-width`);
    if (plain) lines[i] = lines.some(Boolean) ? refuse() : plain;
  }

  const widest = style('max-width', /^(?:\d+px|100%|calc\(100% - \d+px\))$/);
  const usual = usualKind(tag);
  const display = style('display', /^(?:block|inline|inline-block)$/);
  if (display && usual !== 'block' && usual !== 'inline') refuse();
  const kind: Kind = !display ? usual : display === 'inline-block' ? 'piece' : display === 'block' ? 'block' : 'inline';
  const round = style('border-radius', /^\d+(?:\.\d+)?(?:px|%)$/);
  const place = style('vertical-align', /^(?:top|middle|bottom|baseline|sub|super)$/);
  const look = {
    tag, kind, size, spread, lines,
    padding: four('padding', /^(?:0|[\d.]+(?:px|em))(?: (?:0|[\d.]+(?:px|em))){0,3}$/),
    margin: four('margin', /^(?:0|[\d.]+(?:px|em))(?: (?:0|auto|[\d.]+(?:px|em))){0,3}$/),
    radius: round?.endsWith('%') ? Infinity : px(round),
    between: length('border-spacing'), collapsed: style('border-collapse', /^(?:collapse|separate)$/) === 'collapse',
    /** Only of what has no words in it. */
    height: length(kind === 'cell' ? 'height' : 'min-height'),
    width: style('width', /^\d+(?:\.\d+)?(?:px|%)$/),
    narrowest: style('min-width', /^(?:\d+px|9rem|min-content)$/),
    widest: widest?.endsWith('px') ? parseFloat(widest) : undefined,
    /** This much narrower than what holds it. */
    less: !widest || widest.endsWith('px') ? undefined : +(/ - (\d+)px/.exec(widest)?.[1] ?? 0),
    wrap: style('overflow-wrap', /^(?:anywhere|break-word)$/),
    color: color(style('color', /^/)), background: color(style('background-color', /^/)),
    lifted: kind === 'inline' && (place ? place !== 'baseline' : /^su[bp]$/.test(tag)),
    underline: !!style('text-decoration', /^underline$/),
    space: style('white-space', /^(?:normal|pre-line|pre-wrap)$/)?.replace('normal', '') as Here['pre'] | undefined,
    marker: style('list-style-type', /^(?:none|disc|circle|square|decimal|(?:lower|upper)-(?:alpha|latin|roman))$/) ?? (tag === 'ul' ? 'disc' : tag === 'ol' ? 'decimal' : undefined),
    inside: !!style('list-style-position', /^inside$/),
    letters: style('text-transform', /^(?:uppercase|lowercase|capitalize|none)$/),
    /** A list item with a style of its own for that has no mark. */
    marked: tag === 'li' && !display,
    of: attr('class', /^(?:ink|soft|picture)$/), dir: attr('dir', /^(?:ltr|rtl)$/),
    href: tag === 'a' ? attr('href', /^link:\d+$/) ?? refuse() : undefined,
    src: tag === 'img' ? attr('src', /^data:image\//) ?? refuse() : undefined,
    spans: kind === 'cell' ? ['colspan', 'rowspan'].map(name => +(attr(name, /^(?:[1-9]\d?|100)$/) ?? 1)) : [],
  };
  if (tag === 'img') attr('alt', /^/);
  // Read with the list they are in.
  if (tag === 'ol') { attr('start', /^/); attr('reversed', /^/); }
  if (tag === 'li') attr('value', /^/);
  if (attrs.size || styles.size) refuse();
  return look;
}

/** Corners that are cut off, and how far from the edges we are. */
type Corner = { radius: number; x: number; y: number };
type Here = {
  size: number;
  spread: number;
  /** How high a line becomes with this in it. */
  high: number;
  /** Its line breaks are kept, or its blanks as well. */
  pre: '' | 'pre-line' | 'pre-wrap';
  /** From which side the words here are read, once somebody has said so. A block within a line takes that over. The line it is
   * in does not turn, and knows it (`sided`) only from the block that holds it. */
  dir: string | undefined;
  sided: boolean;
  /** Null: one of the app's own colors, which are made for its own page and for nothing else. */
  color: Rgb | null;
  /** Null: not the same everywhere. */
  behind: Rgb | 'page' | null;
  /** The background belongs to a line of text of this size, or to a block that a table can be wider than. */
  flat: number;
  loose: boolean;
  corners: readonly Corner[];
  link: boolean;
  underline: boolean;
  struck: boolean;
  /** Its words are drawn in capital letters, or start with one. */
  capitals: boolean;
  /** Something else can stand beside it. */
  beside: boolean;
  across: number;
  /** As much as that has gone from the line we are in. */
  inset: number;
  /** A cell or a column is as wide as it has to be, and that is as wide as its longest word, unless words may be split. */
  cell: boolean;
  splits: boolean;
  /** Read from the right, something wide sticks out on the left, where nobody can get to it. Unless what holds it grows with it, as a cell does. */
  rtl: boolean;
  grows: boolean;
  /** What marks the items of a list, and whether that stands in front of their words instead of beside them. */
  marker: string;
  inside: boolean;
  list: { room: number; numbers: Map<Node, number> };
};

/** `html`: what the app will draw. `links`: how many there are. `colors`: it is drawn on white. */
export function allSeen(html: string, links: number, colors: boolean): boolean {
  /** Pixels since the last word, the most there were in front of one, and how many words there have been. */
  let [empty, stretch, words] = [0, 0, 0];
  /** How much of the line we are in has been counted, and how high it is with all that is in it. */
  let [line, high] = [0, 0];
  /** How wide the page has to be at least, how much of the line cannot be parted from what comes next, and its last letter. */
  let [width, run, last] = [0, 0, ''];
  /** Pixels of kept blanks since the last word, and how far a line can reach over the edge without a word in it. */
  let [blanks, over] = [0, 0];
  /** For the blanks since the last word: nothing is in their line yet, one of them can have a line to itself, and a line can
   * break in front of the next one. */
  let [free, alone, parted] = [true, false, false];
  /** The side has changed from which we read: in the word we are in, and anywhere in this text. */
  let [mixed, turned] = [false, false];
  /** About the block we are in: something in it keeps its blanks, something has room to its sides, something is as wide as it has
   * to be, and something is read from the right. */
  let block = { kept: false, spaced: false, column: false, leftward: false };
  let [smallest, next] = [Infinity, 0];
  let grid: { columns: number[]; taken: number[]; between: number } = { columns: [], taken: [], between: 0 };

  const add = (px: number) => { empty += px; if (!(empty <= most.empty)) refuse(); };
  const begin = () => { if (high > line) { add(high - line); line = high; } };
  const apart = () => { [run, mixed, last, parted] = [0, false, '', true]; };
  /** Stays in one line with what is right before it. */
  const joined = (px: number) => { run += px; width = Math.max(width, run); };
  const fresh = (here: Here) => { [line, high, blanks, free, alone] = [0, here.high, 0, true, false]; };
  const wrap = (here: Here) => { fresh(here); apart(); };
  /** Something is drawn here. */
  const drawn = () => { [blanks, free, alone, parted] = [0, false, false, false]; };
  const seen = () => { [empty, stretch] = [0, Math.max(stretch, empty)]; words++; drawn(); };

  function check({ size, color, behind, corners, link, underline, cell, across }: Here) {
    if (!behind) refuse();
    if (behind === 'page' ? color && (!colors || contrast(color, white) < least.contrast) : !color || contrast(color, behind!) < least.contrast) refuse();
    if (corners.some(({ radius, x, y }) => radius > roundest(x, y))) refuse();
    if ((link && !underline) || (!cell && across > most.across)) refuse();
    smallest = Math.min(smallest, size);
  }

  /** Read from the right, a line that is too long goes on to the left, where nobody can get to it. The room beside its words
   * makes it so. Unless somebody has said from which side it is read, its first letter says so, and then the blanks at its end do
   * as well, and one of several side by side. */
  function fits({ rtl, sided, grows }: Here) {
    if (block.spaced && (rtl || block.leftward) || (block.kept || (block.column && !grows)) && block.leftward && !sided) refuse();
  }

  function text(said: string, here: Here) {
    const value = here.capitals ? said.toUpperCase() : said;
    block.kept ||= here.pre === 'pre-wrap';
    block.leftward ||= fromRight.test(value);
    fits(here);
    let widest = 1.2;
    if (/[^\0-\u02ff]/.test(value)) for (const { segment } of letters.segment(last + value)) {
      if (endlessLetter(segment)) refuse();
      widest = Math.max(widest, lengthIn(segment));
      last = segment;
    }
    const between = value.split(ink);
    if (between.length > 1) check(here);
    between.forEach((blank, i) => {
      for (const sign of blank) {
        const plain = /[ \t\n\r\f\u200b]/.test(sign);
        parted ||= plain;
        if (plain && (!here.pre || sign === '\u200b')) continue;
        begin();
        if (/[\n\u2028\u2029]/.test(sign)) { fresh(here); continue; }
        // As wide as they are where every letter has the same width.
        const em = /[\p{Cf}\p{M}]/u.test(sign) ? 0 : /[ \r\u00a0\u2007\u202f]/.test(sign) ? 0.61 : sign === '\t' ? 4.9 : 1.5;
        // Any other than these can have a line to itself, in a narrow column every time, and one without a width as well.
        // Elsewhere they fill their lines, but for the room that is too short for the next one. With that, a small one takes as
        // much as a wide one.
        const own = !plain && parted;
        if (own && !free && (!alone || here.cell || here.across > most.across)) add(here.high);
        add((plain ? em : em || own ? 1.5 : 0) * here.size / narrow * here.high);
        if (!plain) [free, alone, parted] = [false, alone || free || own, em === 1.5];
        // At the end of a line these reach over its edge. The page can get wider by as much, and a background or a line through
        // them would lie over the words beside it.
        if (!(here.pre === 'pre-wrap' ? /[^\S\u00a0\u2007\u202f]/ : /[\u1680\u2000-\u2006\u2008-\u200a\u205f\u3000]/).test(sign)) continue;
        if ((here.flat || here.struck) && here.beside) refuse();
        over = Math.max(over, blanks += em * here.size);
      }
      if (i < between.length - 1) { begin(); seen(); }
    });
    value.split(breaks).forEach((word, i) => {
      if (i) [run, mixed] = [0, false];
      if (!word) return;
      const sided = fromRight.test(word);
      // Among words from the right, a number in front of a word is read from another side than the word.
      mixed ||= sided ? !allFromRight.test(word) : (turned || here.rtl) && (run > 0 || /^\P{L}/u.test(word));
      turned ||= sided;
      // Where words may be split, every letter can have a line to itself. An iPhone still keeps everything together that comes
      // after such a change.
      const split = here.splits && !mixed;
      joined((split ? widest : lengthIn(word)) * here.size);
      if (split) run = widest * here.size;
    });
  }

  function children(node: Element, here: Here, up: Here) {
    const elements = (kinds: string) => node.childNodes.filter((child): child is Element => {
      if (tree.isTextNode(child) && !child.value.trim()) return false;
      return (tree.isElementNode(child) && kinds.split(' ').includes(child.tagName)) || refuse();
    });
    if (node.tagName === 'table') {
      const parts = elements('caption thead tbody tfoot');
      // Browsers draw these in this order, wherever they are written.
      if (!/^(?:caption )?(?:thead )?(?:tbody )*(?:tfoot )?$/.test(parts.map(part => part.tagName + ' ').join(''))) refuse();
      let caption = 0;
      for (const part of parts) {
        element(part, part.tagName !== 'caption' ? here
          // It stands on what is behind the table.
          : { ...here, behind: up.behind, flat: up.flat, loose: up.loose, corners: up.corners });
        if (part.tagName === 'caption') caption = width;
      }
      add(grid.between);
      width = Math.max(caption, grid.columns.reduce((sum, column) => sum + column + grid.between, grid.between));
    } else if (/^t(?:head|body|foot)$/.test(node.tagName)) {
      grid.taken = [];
      for (const row of elements('tr')) element(row, here);
    } else if (node.tagName === 'tr') cells(elements('td th'), here);
    else for (const child of node.childNodes) {
      if (tree.isTextNode(child)) text(child.value, here);
      else if (tree.isElementNode(child)) element(child, here);
      else refuse();
    }
  }

  /** Side by side, all of them start where the row does. */
  function cells(all: Element[], here: Here) {
    const { columns, taken, between } = grid;
    add(between);
    const [start, before] = [empty, stretch];
    let [column, longest, blank, end] = [0, 0, 0, -1];
    for (const cell of all) {
      while (taken[column]) column++;
      const [across, down] = read(cell, here).spans;
      if (column + across > most.columns) refuse();
      // Two in the same place would lie on top of each other.
      for (let i = column; i < column + across; i++) taken[i] = taken[i] ? refuse() : down;
      const count = words;
      [empty, stretch, width] = [start, 0, 0];
      element(cell, here);
      if (words > count) {
        longest = Math.max(longest, stretch);
        // In a cell that goes on, a word can stand at the bottom of the rows that follow as well.
        end = Math.max(end, empty, down > 1 ? stretch : 0);
      } else blank = Math.max(blank, empty - start);
      const have = columns.slice(column, column + across).reduce((sum, one) => sum + one, 0);
      columns[column + across - 1] = Math.max(0, width - have) + (columns[column + across - 1] ?? 0);
      column += across;
    }
    for (let i = 0; i < taken.length; i++) taken[i] = Math.max(0, (taken[i] ?? 0) - 1);
    if (end < 0) { [empty, stretch] = [start, before]; return add(blank); }
    // And at the top, in the middle or at the bottom of a high row.
    if (longest + blank > most.empty) refuse();
    [empty, stretch] = [Math.max(end, blank), Math.max(before, longest + blank)];
  }

  function element(node: Element, up: Here) {
    if (node.tagName === 'br' && !node.attrs.length) { begin(); return wrap(up); }
    const look = read(node, up);
    const { tag, kind, size, padding, lines, margin, background, radius, underline } = look;
    if (look.of === 'picture') {
      // "Image: …" in the app's own colors, on a background of its own.
      if (tag !== 'span' || node.attrs.length > 1 || !node.childNodes.every(tree.isTextNode) || up.inset) refuse();
      // It can end up on a line of its own.
      add(up.high);
      joined(label);
      seen();
      return apart();
    }
    const [top, right, bottom, left] = [0, 1, 2, 3].map(i => padding[i] + margin[i] + lines[i]);
    // A share of what holds it, and the app keeps pictures to that as well. With more room beside it than that leaves, it would
    // reach under the words of the next cell, or over them.
    if ((tag === 'img' || look.width?.endsWith('%')) && (look.less ?? 0) < margin[1] + margin[3] + up.inset) refuse();
    if (tag === 'img') {
      if (lines.some(Boolean) || padding.some(Boolean) || background || look.widest || look.narrowest) refuse();
      // In a narrow column nothing is left of it but its lines.
      joined(2 + left + right);
      drawn();
      apart();
      return add(picture + top + bottom);
    }
    const inline = kind === 'inline';
    // The background of a line would go on behind the room beside a word, over the edge of what it is in.
    if (inline && (left || right) && (up.flat || (background && (padding[1] || padding[3])))) refuse();
    // Has no meaning, and an iPhone still counts it.
    if (look.collapsed && padding.some(Boolean)) refuse();
    // Nobody would see that it is struck through.
    if (kind === 'piece' && up.struck) refuse();
    if (inline && (top || bottom) || kind === 'rows' && [...padding, ...margin].some(Boolean) || kind === 'cell' && margin.some(Boolean)) refuse();

    // One of several side by side. Like a cell, it is never narrower than what is in it, so what is around it can be.
    const column = kind === 'piece' && look.narrowest === 'min-content';
    // As wide as its longest word.
    const own = kind === 'cell' || column || tag === 'caption';
    // Behind a line of text a background is only as high as that, and behind a block only as wide. What can be larger needs its own.
    const larger = up.flat ? !inline || size > up.flat || look.lifted : up.loose && (kind === 'table' || column || tag === 'caption');
    const dir = look.dir ?? up.dir;
    const [rtl, sided] = inline ? [up.rtl, up.sided] : [dir === 'rtl', !!dir];
    const grows = kind === 'cell' || column || up.grows || (look.narrowest === 'min-content' && kind === 'block');
    if (look.href && (up.link || look.href !== 'link:' + next++)) refuse();
    const splits = kind === 'cell' && look.wrap === 'anywhere';
    if (splits !== (look.narrowest === '9rem') || look.wrap !== (splits ? 'anywhere' : column ? 'break-word' : undefined)) refuse();
    if (look.narrowest?.endsWith('px') && (kind !== 'piece' || parseFloat(look.narrowest) > narrow)) refuse();
    // Not less than a phone has. What is wider in it still makes it wider, which a table always does.
    if (look.widest && (look.widest < phone || !(kind === 'table' || (kind === 'block' && look.narrowest === 'min-content')) || up.cell || rtl)) refuse();
    const beside = tag === 'ul' || tag === 'ol' ? 0 : Math.min(left, right);
    const here: Here = {
      size, spread: look.spread, high: Math.max(inline ? up.high : 0, size * look.spread + (look.lifted ? up.high : 0)),
      pre: look.space ?? (tag === 'pre' ? 'pre-wrap' : up.pre),
      dir, sided,
      color: look.color ?? (look.href || look.of ? null : up.color),
      behind: background ?? (larger ? null : up.behind),
      flat: background ? inline ? size : 0 : inline ? up.flat : 0,
      loose: background ? kind === 'block' || kind === 'piece' : up.loose,
      corners: [...up.corners.map(({ radius, x, y }) => ({ radius, x: x + beside, y: y + Math.min(top, bottom) })),
        ...(radius > roundest(0, 0) ? [{ radius, x: Math.min(padding[1], padding[3]), y: Math.min(padding[0], padding[2]) }] : [])],
      link: up.link || !!look.href,
      // A piece does not take over the line from what is around it.
      underline: !!look.href || underline || (up.underline && kind !== 'piece'),
      struck: up.struck || /^(?:s|del|strike)$/.test(tag),
      capitals: look.letters ? /^[uc]/.test(look.letters) : up.capitals,
      beside: up.beside || kind === 'cell' || kind === 'piece',
      across: up.across + left + right,
      inset: inline ? up.inset + left + right : 0,
      cell: up.cell || own,
      splits: own ? splits : up.splits,
      rtl, grows,
      marker: look.marker ?? up.marker, inside: look.inside || up.inside,
      list: tag === 'ul' || tag === 'ol' ? { room: padding[rtl ? 1 : 3], numbers: numbersOf(node) } : up.list,
    };

    const count = words;
    if (inline) {
      block.spaced ||= left + right > 0;
      fits(up);
      high = Math.max(high, here.high);
      const turns = () => { mixed ||= !!look.dir && run > 0; turned ||= look.dir === 'rtl'; };
      // The marks around a quote are not in its words, and each of them can end up on a line of its own.
      const mark = () => { if (tag === 'q') { begin(); add(here.high); joined(lengthIn('\'') * size); drawn(); } };
      // Room beside words makes a line, also when none of them is in it.
      if (line || left) begin();
      turns();
      joined(left);
      mark();
      children(node, here, up);
      mark();
      if (right) begin();
      joined(right);
      // The room after the last word of a line never goes to the next one.
      if (right) over = Math.max(over, here.inset + blanks);
      turns();
      // Behind a link the app can say where it really goes.
      if (look.href) width = Math.max(width, label);
      // Many of them, one below the other.
      if (words === count && left + right) refuse();
      return;
    }
    const [outside, around, before, outer] = [width, grid, turned, block];
    // A piece can stay together with what is right before it.
    const beforeIt = kind === 'piece' ? run : 0;
    turned = false;
    block = { kept: false, spaced: false, column: false, leftward: false };
    if (kind === 'table') grid = { columns: [], taken: [], between: look.between };
    // So can this.
    if (kind === 'piece') add(up.high);
    width = 0;
    wrap(here);
    add(top);
    if (look.marked && here.marker !== 'none') {
      // It has the color of its item. In front of that, it stands on what is behind the list.
      check(here.inside ? here : { ...here, behind: up.behind, corners: up.corners });
      const number = up.list.numbers.get(node);
      const room = roomFor(here.marker, number ?? 999_999) * size;
      begin();
      // In front of a long word, it has the line to itself.
      if (here.inside) { add(here.high); [width, free] = [room, false]; }
      else if (number === undefined || rtl !== up.rtl || room > up.list.room + 0.5) refuse();
    }
    children(node, here, up);
    const filled = words > count;
    add(bottom + (filled ? 0 : look.height));
    // Around words nothing has a size of its own, except for what grows with them.
    if (filled && (look.height || (look.width && !(kind === 'cell' || (look.width.endsWith('%') && (kind === 'table' || column)))))) refuse();
    // A piece fits into its line, also when that starts further in. Read from the right, the end of it would be cut off.
    if (filled && kind === 'piece' && (column ? up.inset > 0 : !(look.less! >= up.inset))) refuse();
    const asked = kind === 'cell' ? [] : [filled ? undefined : look.width, look.narrowest];
    width = Math.max(width + left + right, ...asked.map(one => one?.endsWith('px') ? parseFloat(one) + margin[1] + margin[3] : 0));
    if (splits) width = Math.max(width, 9 * base);
    if ((kind === 'table' || column) && filled && up.rtl && (!up.grows || (look.width && margin[1] + margin[3]))) refuse();
    width = Math.max(outside, beforeIt + width);
    grid = around;
    turned = kind === 'piece' && before;
    block = outer;
    block.column ||= column && filled;
    fits(up);
    wrap(up);
  }

  try {
    const page = partOf('<main>' + html + '</main>').childNodes;
    if (page.length !== 1 || !tree.isElementNode(page[0]) || page[0].tagName !== 'main') return false;
    const here: Here = { size: base, spread, high: base * spread, pre: '', dir: undefined, sided: false, color: null, behind: 'page', flat: 0, loose: false, corners: [], link: false, underline: false, struck: false, capitals: false, beside: false,
      across: 0, inset: 0, cell: false, splits: true, rtl: false, grows: false, marker: 'disc', inside: false, list: { room: 0, numbers: new Map() } };
    wrap(here);
    children(page[0], here, here);
    return words > 0 && next === links && Math.max(width, screen) + over <= most.wide * smallest;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}
