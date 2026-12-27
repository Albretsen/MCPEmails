// How an element of an email looks, read from its style sheet, its attributes
// and its own style. All of that can come from a stranger and is read again for
// every snapshot: values have a length, rules a number, and no pattern here can
// match the same characters in two ways.

export type Rgb = readonly [number, number, number];
/** Text without a style of its own, as the app's page has it (apps/mobile/src/message/document.ts): pixels, and lines this
 * far apart. Every size is written as a share of that. The page has it times the size of text that the person chose. */
export const [base, spread] = [17, 1.45];
/** What a word needs to be read: pixels, contrast with what is behind it, and lines this far apart (in "em"). */
export const least = { size: 11, contrast: 3, line: 1.25 };
/** Property to value, as the email writes them. Shorthands are taken apart. */
export type Raw = Record<string, string>;

const names = new Map(Object.entries({
  black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', blue: '0000ff', yellow: 'ffff00', orange: 'ffa500', purple: '800080',
  gray: '808080', grey: '808080', silver: 'c0c0c0', maroon: '800000', navy: '000080', olive: '808000', lime: '00ff00', aqua: '00ffff',
  cyan: '00ffff', teal: '008080', fuchsia: 'ff00ff', magenta: 'ff00ff', pink: 'ffc0cb', brown: 'a52a2a', gold: 'ffd700', crimson: 'dc143c',
  tomato: 'ff6347', coral: 'ff7f50', indigo: '4b0082', violet: 'ee82ee', darkred: '8b0000', darkgreen: '006400', darkblue: '00008b',
  darkorange: 'ff8c00', steelblue: '4682b4', royalblue: '4169e1', dodgerblue: '1e90ff', lightblue: 'add8e6', lightgreen: '90ee90',
  lightyellow: 'ffffe0', lightgray: 'd3d3d3', lightgrey: 'd3d3d3', darkgray: 'a9a9a9', darkgrey: 'a9a9a9', dimgray: '696969', dimgrey: '696969',
  whitesmoke: 'f5f5f5', gainsboro: 'dcdcdc', beige: 'f5f5dc', ivory: 'fffff0', khaki: 'f0e68c', salmon: 'fa8072', tan: 'd2b48c',
}));
const colors = /#[0-9a-f]{3,8}\b|rgba?\([\d\s.,%/]{5,60}\)|\b[a-z]+\b/gi;

/** The first color in a value, over what is behind it. A gradient counts as its first color. */
export function colorOf(value: string | undefined, behind: Rgb): Rgb | undefined {
  for (const [found] of value?.toLowerCase().matchAll(colors) ?? []) {
    const hex = names.get(found) ?? /^#(.*)/.exec(found)?.[1];
    let parts: number[] | undefined;
    if (hex) {
      if (hex.length === 5 || hex.length === 7) return;
      parts = (hex.length < 5 ? [...hex].map(char => char + char) : hex.match(/../g)!).map(pair => parseInt(pair, 16));
      if (parts.length === 4) parts[3] /= 255;
    } else if (found.startsWith('rgb')) {
      parts = found.replace(/^rgba?\(|\)$/g, '').split(/[\s,/]+/).filter(Boolean)
        .map((part, index) => part.endsWith('%') ? parseFloat(part) * (index < 3 ? 2.55 : 0.01) : +part);
    }
    if (!parts || parts.length < 3 || parts.some(part => !Number.isFinite(part))) continue;
    const alpha = Math.min(1, parts[3] ?? 1);
    if (alpha < 0.02) return;
    const [r, g, b] = [0, 1, 2].map(i => Math.round(Math.min(255, parts[i]) * alpha + behind[i] * (1 - alpha)));
    return [r, g, b];
  }
}

function brightness(color: Rgb) {
  const [r, g, b] = color.map(value => value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** From 1 (the same color) to 21, as in the WCAG. */
export function contrast(one: Rgb, other: Rgb) {
  const [high, low] = [brightness(one), brightness(other)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

export const [white, black]: Rgb[] = [[255, 255, 255], [0, 0, 0]];
const toward = (color: Rgb, end: Rgb, share: number): Rgb => {
  const [r, g, b] = color.map((value, i) => Math.round(value + (end[i] - value) * share));
  return [r, g, b];
};

/** The color, or its nearest shade that can be read there. One that hides its words becomes black or white, whichever is clearer. */
export function legible(color: Rgb, behind: Rgb): Rgb {
  const now = contrast(color, behind);
  if (now >= least.contrast) return color;
  const clearest = contrast(black, behind) > contrast(white, behind) ? black : white;
  if (now < 1.5) return clearest;
  const further = brightness(color) > brightness(behind) ? white : black;
  const end = contrast(further, behind) >= least.contrast ? further : clearest;
  for (let share = 0.1; share < 1; share += 0.1) {
    const shade = toward(color, end, share);
    if (contrast(shade, behind) >= least.contrast) return shade;
  }
  return end;
}

/** A background that is a little too light for the white words of a button, a little darker. Lighter ones are made for dark words. */
export function settled(background: Rgb): Rgb {
  if (contrast(white, background) < 1.9) return background;
  let shade = background;
  for (let share = 0.02; contrast(white, shade) < least.contrast; share += 0.02) shade = toward(background, black, share);
  return shade;
}

export const sides = ['top', 'right', 'bottom', 'left'] as const;
/** Everything that is read, after `apart`. */
const known = new Set(['background-color', 'border-collapse', 'border-radius', 'border-spacing', 'color', 'direction', 'display', 'font-family', 'font-size',
  'font-style', 'font-weight', 'height', 'line-height', 'list-style-type', 'max-width', 'text-align', 'text-decoration-line', 'text-transform', 'vertical-align',
  'white-space', 'width', 'counter',
  ...['border', 'border-width', 'border-style', 'border-color', 'margin', 'padding'].flatMap(name => sides.map(side => name + '-' + side))]);
/** Longer than any value that is read here. A very long list of fonts is no loss. */
const longest = 200;

function apart(property: string, value: string): [string, string][] {
  switch (property) {
    case 'background': return [['background-color', value]];
    case 'text-decoration': return [['text-decoration-line', value]];
    case 'list-style': return [['list-style-type', value]];
    case 'border': return sides.map(side => ['border-' + side, value]);
    case 'margin':
    case 'padding':
    case 'border-width':
    case 'border-style':
    case 'border-color': {
      const [top, right = top, bottom = top, left = right] = value.includes('(') ? [value] : value.split(/\s+/);
      return [top, right, bottom, left].map((part, i) => [property + '-' + sides[i], part]);
    }
    case 'font': {
      const [, before, size, line, family] = /^((?:[a-z0-9-]+\s+){0,4})((?:\d+(?:\.\d+)?|\.\d+)(?:px|pt|rem|em|%))(?:\s*\/\s*([\d.]+(?:px|pt|em|%)?))?\s+(.+)$/i.exec(value) ?? [];
      return size ? [['font-weight', before], ['font-style', before], ['font-size', size], ['line-height', line ?? ''], ['font-family', family]] : [];
    }
  }
  return [[property, value]];
}

type Said = [property: string, value: string, important: boolean];
function declarations(style: string): Said[] {
  const said = new Map<string, Said>();
  for (const one of style.split(';')) {
    const colon = one.indexOf(':');
    const [name, value] = [one.slice(0, colon).trim().toLowerCase(), one.slice(colon + 1).trim()];
    // The numbers of a list, which are then not the ones its items have.
    if (name.startsWith('counter-') && value.includes('list-item')) said.set('counter', ['counter', 'list-item', true]);
    if (colon < 0 || value.length > longest) continue;
    const important = /!\s*important$/i.test(value);
    for (const [property, part] of apart(name, important ? value.slice(0, value.lastIndexOf('!')).trim() : value))
      // The last one counts, so a million of them are no more work for an element than one.
      if (known.has(property)) said.set(property + important, [property, part, important]);
  }
  return [...said.values()];
}

type Step = { tag: string; marks: string[]; child: boolean };
export type Rule = { steps: Step[]; weight: number; says: Said[] };
/** An element as a selector sees it: its tag, its classes with a dot and its id with a "#". */
export type Marks = { tag: string; marks: Set<string> };

/** Tags, classes, ids and what is inside what. States, attributes and generated text have no meaning in a picture of the email. */
function steps(selector: string): Step[] | null {
  const found: Step[] = [];
  let child = false;
  for (const part of selector.replace(/>/g, ' > ').trim().split(/\s+/)) {
    if (part === '>') { child = true; continue; }
    const [, tag, marks] = /^(\*|[a-z][a-z0-9]*|)((?:[.#][\w-]+)*)$/i.exec(part) ?? [];
    if (tag === undefined || !(tag + marks)) return null;
    found.push({ tag: tag === '*' ? '' : tag.toLowerCase(), marks: marks.match(/[.#][^.#]+/g) ?? [], child });
    if (found.length > 6 || found[found.length - 1].marks.length > 6) return null;
    child = false;
  }
  return found.length ? found : null;
}

/** The rules of a style sheet in the order they apply. What is only for some screens is left out. Throws when there are too many. */
export function rulesOf(sheet: string): Rule[] {
  const css = sheet.split('/*').map((part, i) => !i ? part : part.includes('*/') ? part.slice(part.indexOf('*/') + 2) : '').join(' ');
  const rules: Rule[] = [];
  for (let at = 0; ;) {
    const open = css.indexOf('{', at);
    if (open < 0) break;
    const before = css.slice(at, open);
    const selectors = before.slice(before.lastIndexOf(';') + 1).trim();
    at = open + 1;
    if (selectors.startsWith('@')) {
      for (let depth = 1; depth && at < css.length; at++) depth += css[at] === '{' ? 1 : css[at] === '}' ? -1 : 0;
      continue;
    }
    const close = css.indexOf('}', open);
    const says = declarations(css.slice(open + 1, close < 0 ? css.length : close));
    for (const selector of selectors.split(',')) {
      const found = steps(selector);
      if (found) rules.push({ steps: found, says, weight: found.reduce((sum, { tag, marks }) =>
        sum + (tag ? 1 : 0) + marks.reduce((all, mark) => all + (mark[0] === '#' ? 10_000 : 100), 0), 0) });
      if (rules.length > 500) throw new RangeError('Too many rules');
    }
    if (close < 0) break;
    at = close + 1;
  }
  return rules.sort((a, b) => a.weight - b.weight);
}

const fits = ({ tag, marks }: Step, element: Marks) => (!tag || tag === element.tag) && marks.every(mark => element.marks.has(mark));

/** How much more one message may take: every rule is held against every element, and against all that is around it. */
export type Work = { left: number };
export function spend(work: Work, steps: number) {
  if ((work.left -= steps) < 0) throw new RangeError('Too much to do');
}

function applies({ steps }: Rule, path: readonly Marks[], work: Work) {
  let at = path.length - 1;
  if (!fits(steps[steps.length - 1], path[at])) return false;
  for (let i = steps.length - 2; i >= 0; i--) {
    at--;
    if (!steps[i + 1].child) for (; at >= 0 && !fits(steps[i], path[at]); at--) spend(work, 1);
    if (at < 0 || !fits(steps[i], path[at])) return false;
  }
  return true;
}

/** `hints`: what the tag and its attributes say. `path`: from the outermost element to this one. */
export function styleOf(rules: readonly Rule[], path: readonly Marks[], hints: Raw, style: string, work: Work): Raw {
  const [first, last]: [Raw, Raw] = [{ ...hints }, {}];
  const take = (says: Said[]) => { for (const [property, value, important] of says) (important ? last : first)[property] = value; };
  spend(work, rules.length);
  for (const rule of rules) if (applies(rule, path, work)) { spend(work, rule.says.length); take(rule.says); }
  take(declarations(style));
  return { ...first, ...last };
}

const units: Record<string, number> = { '': 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 37.8, mm: 3.78, rem: 16 };
/** In pixels. `em`: the size of the text there. */
export function lengthOf(value: string | undefined, em: number) {
  const [, number, name] = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|pt|pc|in|cm|mm|rem|em|ex|ch|)$/i.exec(value?.trim() ?? '') ?? [];
  const unit = name?.toLowerCase();
  return number === undefined ? undefined : +number * (unit === 'em' ? em : unit === 'ex' || unit === 'ch' ? em / 2 : units[unit]);
}

const steady = new Map(Object.entries({ 'xx-small': 10, 'x-small': 11, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32 }));
/** Undefined for none of its own, and for the zero that only makes room (its words are never shown at all). */
export function sizeOf(value: string | undefined, parent: number) {
  const text = value?.trim().toLowerCase() ?? '';
  const size = text.endsWith('%') ? parseFloat(text) / 100 * parent : text === 'smaller' ? parent / 1.2 : text === 'larger' ? parent * 1.2
    : steady.get(text) ?? lengthOf(text, parent);
  return size && size > 0 ? Math.min(40, Math.max(least.size, size)) : undefined;
}

export const rgb = (color: Rgb) => `rgb(${color.join(', ')})`;
