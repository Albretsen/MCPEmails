// How an element of an email looks, read from its style sheet, its attributes
// and its own style, and written again with only what cannot hide, move or
// cover words. Positions, heights, opacity, negative space and unknown fonts
// have no place in the result, so nothing here can take them along.

export type Rgb = readonly [number, number, number];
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

const sides = ['top', 'right', 'bottom', 'left'] as const;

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
      const [, before, size, line, family] = /^((?:[a-z0-9-]+\s+){0,4})(\d*\.?\d+(?:px|pt|rem|em|%))(?:\s*\/\s*([\d.]+(?:px|pt|em|%)?))?\s+(.+)$/i.exec(value) ?? [];
      return size ? [['font-weight', before], ['font-style', before], ['font-size', size], ['line-height', line ?? ''], ['font-family', family]] : [];
    }
  }
  return [[property, value]];
}

type Said = [property: string, value: string, important: boolean];
function declarations(style: string): Said[] {
  return style.split(';').flatMap(one => {
    const colon = one.indexOf(':');
    const value = one.slice(colon + 1).trim();
    const important = /!\s*important$/i.test(value);
    return colon < 0 ? [] : apart(one.slice(0, colon).trim().toLowerCase(), important ? value.slice(0, value.lastIndexOf('!')).trim() : value)
      .map(([property, part]): Said => [property, part, important]);
  });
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
    child = false;
  }
  return found.length && found.length <= 6 ? found : null;
}

/** The rules of a style sheet in the order they apply. What is only for some screens is left out. */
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
    }
    if (close < 0) break;
    at = close + 1;
  }
  return rules.sort((a, b) => a.weight - b.weight);
}

const fits = ({ tag, marks }: Step, element: Marks) => (!tag || tag === element.tag) && marks.every(mark => element.marks.has(mark));

function applies({ steps }: Rule, path: readonly Marks[]) {
  let at = path.length - 1;
  if (!fits(steps[steps.length - 1], path[at])) return false;
  for (let i = steps.length - 2; i >= 0; i--) {
    at--;
    if (!steps[i + 1].child) while (at >= 0 && !fits(steps[i], path[at])) at--;
    if (at < 0 || !fits(steps[i], path[at])) return false;
  }
  return true;
}

/** `hints`: what the attributes say. `path`: from the outermost element to this one. */
export function styleOf(rules: readonly Rule[], path: readonly Marks[], hints: Raw, style: string): Raw {
  const [first, last]: [Raw, Raw] = [{ ...hints }, {}];
  for (const [property, value, important] of [...rules.filter(rule => applies(rule, path)).flatMap(rule => rule.says), ...declarations(style)])
    (important ? last : first)[property] = value;
  return { ...first, ...last };
}

const units: Record<string, number> = { '': 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 37.8, mm: 3.78, rem: 16 };
/** In pixels. `em`: the size of the text there. */
export function lengthOf(value: string | undefined, em: number) {
  const [, number, unit] = /^(-?\d*\.?\d+)(px|pt|pc|in|cm|mm|rem|em|)$/i.exec(value?.trim() ?? '') ?? [];
  return number === undefined ? undefined : +number * (unit.toLowerCase() === 'em' ? em : units[unit.toLowerCase()]);
}

const steady = new Map(Object.entries({ 'xx-small': 10, 'x-small': 11, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32 }));
/** Undefined for none of its own, and for the zero that only makes room (its words are never shown at all). */
export function sizeOf(value: string | undefined, parent: number) {
  const text = value?.trim().toLowerCase() ?? '';
  const size = text.endsWith('%') ? parseFloat(text) / 100 * parent : text === 'smaller' ? parent / 1.2 : text === 'larger' ? parent * 1.2
    : steady.get(text) ?? lengthOf(text, parent);
  return size && size > 0 ? Math.min(40, Math.max(11, size)) : undefined;
}

export const rgb = (color: Rgb) => `rgb(${color.join(', ')})`;
const within = (value: number, most: number) => Math.round(Math.min(most, Math.max(0, value)) * 10) / 10;
const word = (value: string | undefined, words: RegExp) => value?.toLowerCase().match(words)?.[0];

export type Place = { size: number; background: Rgb; pre: boolean; inline: boolean; cell: boolean; empty: boolean };

/** Everything but the width and the color and size of the text, ready to be written into the page. */
export function shapeOf(raw: Raw, { size, background, pre, inline, cell, empty }: Place): string[] {
  const css: string[] = [];
  const say = (property: string, value: string | undefined) => { if (value) css.push(property + ': ' + value); };
  const weight = word(raw['font-weight'], /\b(?:bold|bolder|[6-9]00|normal|lighter|[1-5]00)\b/);
  say('font-weight', weight && (/^(?:bold|[6-9])/.test(weight) ? 'bold' : 'normal'));
  say('font-style', word(raw['font-style'], /\b(?:italic|normal)\b/));
  const family = raw['font-family']?.toLowerCase();
  // By kind only: a font of symbols would turn words into something else.
  say('font-family', family && (/mono|courier|consolas|menlo/.test(family) ? 'monospace'
    : /georgia|times|garamond|palatino|cambria|(?<!sans-|sans )serif/.test(family) ? 'serif' : 'sans-serif'));
  const line = raw['line-height']?.trim();
  const tall = line && (/^[\d.]+$/.test(line) ? +line : line.endsWith('%') ? parseFloat(line) / 100 : (lengthOf(line, size) ?? 0) / size);
  if (tall && tall >= 1.2) say('line-height', String(within(tall, 2.4)));
  say('text-decoration', word(raw['text-decoration-line'], /\b(?:underline|none)\b/));
  say('text-transform', word(raw['text-transform'], /^(?:uppercase|lowercase|capitalize|none)$/));
  say('text-align', word(raw['text-align'], /^(?:left|right|center|start|end)$/));
  say('vertical-align', word(raw['vertical-align'], /^(?:top|middle|bottom|baseline|sub|super)$/));
  const spaces = word(raw['white-space'], /^(?:pre-line|pre|break-spaces|normal|nowrap)/);
  if (spaces?.startsWith('pre') || spaces === 'break-spaces') say('white-space', spaces === 'pre-line' ? spaces : 'pre-wrap');
  else if (spaces && pre) say('white-space', 'normal');
  say('list-style-type', word(raw['list-style-type'], /\b(?:none|disc|circle|square|decimal|(?:lower|upper)-(?:alpha|latin|roman))\b/));
  say('border-collapse', word(raw['border-collapse'], /^(?:collapse|separate)$/));
  const between = lengthOf(raw['border-spacing']?.split(/\s+/)[0], size);
  if (between !== undefined) say('border-spacing', within(between, 12) + 'px');

  // Room to the sides is short on a phone, and a button needs some of it.
  const room = sides.map(side => {
    const padding = lengthOf(raw['padding-' + side], size);
    return padding === undefined ? undefined : within(padding, side === 'top' || side === 'bottom' ? 48 : inline ? 28 : 16) + 'px';
  });
  const gaps = sides.map(side => {
    const [margin, across] = [raw['margin-' + side]?.trim().toLowerCase(), side === 'left' || side === 'right'];
    const length = lengthOf(margin, size);
    return margin === 'auto' && across ? margin : length === undefined ? undefined : within(length, across ? 24 : 48) + 'px';
  });
  const lines = sides.map(side => {
    const border = raw['border-' + side]?.toLowerCase();
    const own = (part: string) => raw[`border-${part}-${side}`]?.toLowerCase() ?? border;
    const style = word(own('style'), /\b(?:solid|dashed|dotted|double|groove|ridge|inset|outset)\b/);
    const wide = within(lengthOf(own('width')?.split(/\s+/).find(part => /^\d*\.?\d/.test(part)), size) ?? 2, 8);
    const shade = colorOf(own('color'), background);
    return style && wide ? `${wide}px ${/^d/.test(style) ? style : 'solid'} ${shade ? rgb(shade) : 'currentcolor'}` : undefined;
  });
  for (const [property, values] of [['padding', room], ['margin', gaps], ['border', lines]] as const) {
    const [top, right, bottom, left] = values;
    if (top === bottom && right === left && (top === right || (property !== 'border' && top && right))) say(property, top === right ? top : top + ' ' + right);
    else values.forEach((value, i) => say(property + '-' + sides[i], value));
  }
  const corner = raw['border-radius']?.trim().split(/\s+/)[0];
  if (corner?.endsWith('%')) say('border-radius', within(parseFloat(corner) || 0, 50) + '%');
  else if (lengthOf(corner, size)) say('border-radius', within(lengthOf(corner, size)!, 40) + 'px');
  // Never a height around words: they could be cut off by it.
  const height = lengthOf(raw.height, size);
  if (empty && height) say(cell ? 'height' : 'min-height', within(height, 48) + 'px');
  return css;
}
