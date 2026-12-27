// The style of an element written again, with only what cannot hide, move or
// cover words. Positions, heights around words, opacity, negative space and
// unknown fonts have no place in it, so nothing can take them along. The rest is
// kept to what a phone has room for. The app's page has no sizes of its own
// (apps/mobile/src/message/document.ts), so all of them are written here.
import { base, colorOf, least, lengthOf, rgb, settled, sides, white, type Raw, type Rgb } from './formatted-style';

/** What the narrowest phone has for an email, in pixels. */
export const phone = 256;

const within = (value: number, most: number) => Math.round(Math.min(most, Math.max(0, value)) * 10) / 10;
const word = (value: string | undefined, words: RegExp) => value?.toLowerCase().match(words)?.[0];
const said = (...pairs: [property: string, value: string | undefined | false][]) => pairs.flatMap(([property, value]) => value ? [property + ': ' + value] : []);

/** Rounded up: the smallest size is the smallest there may be. */
export const sizeIn = (px: number) => Math.ceil(px / base * 1000 - 0.001) / 1000 + 'rem';

/** Whether an element keeps its lines, or its blanks as well. Undefined when it does not say. */
export function spacesOf(raw: Raw) {
  const spaces = word(raw['white-space'], /^(?:pre-line|pre|break-spaces|normal|nowrap)/);
  return spaces && (spaces === 'pre-line' ? spaces : /^n/.test(spaces) ? '' : 'pre-wrap');
}

/** How the text of an element is set, except for its color, its size and its blanks. */
export function textOf(raw: Raw, size: number, link: boolean): string[] {
  const weight = word(raw['font-weight'], /\b(?:bold|bolder|[6-9]00|normal|lighter|[1-5]00)\b/);
  const family = raw['font-family']?.toLowerCase();
  const line = raw['line-height']?.trim();
  const tall = line && (/^[\d.]+$/.test(line) ? +line : line.endsWith('%') ? parseFloat(line) / 100 : (lengthOf(line, size) ?? 0) / size);
  return said(
    ['font-weight', weight && (/^(?:bold|[6-9])/.test(weight) ? 'bold' : 'normal')],
    ['font-style', word(raw['font-style'], /\b(?:italic|normal)\b/)],
    // By kind only: a font of symbols would turn words into something else.
    ['font-family', family && (/mono|courier|consolas|menlo/.test(family) ? 'monospace'
      : /georgia|times|garamond|palatino|cambria|(?<!sans-|sans )serif/.test(family) ? 'serif' : 'sans-serif')],
    ['line-height', !!tall && String(Math.max(least.line, within(tall, 2.4)))],
    // A link has its line from the app, whatever the email says.
    ['text-decoration', !link && word(raw['text-decoration-line'], /\bunderline\b/)],
    ['text-transform', word(raw['text-transform'], /^(?:uppercase|lowercase|capitalize|none)$/)],
    ['text-align', word(raw['text-align'], /^(?:left|right|center|start|end)$/)],
    ['vertical-align', word(raw['vertical-align'], /^(?:top|middle|bottom|baseline|sub|super)$/)],
  );
}

/** What the items of a list are marked with. */
export const markerOf = (raw: Raw) => word(raw['list-style-type'], /\b(?:none|disc|circle|square|decimal|(?:lower|upper)-(?:alpha|latin|roman))\b/);

/** How an element takes its place: within a line, within a line as one piece, below what is before it, or as a part of a table. */
export type Kind = 'inline' | 'piece' | 'block' | 'table' | 'rows' | 'cell';
const blocks = /^(?:blockquote|caption|d[dlt]|div|h[1-6r]|li|[ou]l|p|pre)$/;
const bound = (tag: string): Kind | undefined => tag === 'table' ? tag : tag === 'td' || tag === 'th' ? 'cell' : /^t(?:r|head|body|foot)$/.test(tag) ? 'rows' : undefined;
/** Without a style of its own. */
export const usualKind = (tag: string): Kind => bound(tag) ?? (blocks.test(tag) ? 'block' : 'inline');

function lineOf(raw: Raw, side: string, size: number, background: Rgb): { wide: number; css: string } | undefined {
  const border = raw['border-' + side]?.toLowerCase();
  const own = (part: string) => raw[`border-${part}-${side}`]?.toLowerCase() ?? border;
  const style = word(own('style'), /\b(?:solid|dashed|dotted|double|groove|ridge|inset|outset)\b/);
  const wide = within(lengthOf(own('width')?.split(/\s+/).find(part => /^\.?\d/.test(part)), size) ?? 2, 8);
  const shade = colorOf(own('color'), background);
  // Around a button it is as dark as the button.
  return style && wide ? { wide, css: `${wide}px ${/^d/.test(style) ? style : 'solid'} ${shade ? rgb(settled(shade)) : 'currentcolor'}` } : undefined;
}

/** `tag`: as it is written into the page. `colored`: it has words on a background of its own. */
export function kindOf(tag: string, raw: Raw, size: number, colored: boolean): Kind {
  const display = word(raw.display, /^(?:inline-)?(?:block|flex)$|^inline$/);
  const kind = bound(tag) ?? (!display ? usualKind(tag) : display === 'inline' ? 'inline' : display.startsWith('inline') ? 'piece' : 'block');
  if (kind !== 'inline') return kind;
  // Its edges would lie over the lines above and below.
  const [top, right, bottom, left] = sides.map(side => (lengthOf(raw['padding-' + side], size) ?? 0) > 0);
  return top || bottom || (colored && (left || right)) || ['top', 'right', 'left'].some(side => lineOf(raw, side, size, white)) ? 'piece' : kind;
}

/** How round a box can be before a word in it, this far from its sides and its edges, would lie in a corner that is cut off.
 * A letter starts a little further in than its line does. */
export const roundest = (x: number, y: number) => x + y + 3.5 + Math.sqrt(2 * (x + 1) * (y + 2.5));
/** One of several side by side: a part of the width, and never narrower than its longest word or its table. */
export const isColumn = (raw: Raw, kind: Kind, filled: boolean) => filled && kind === 'piece' && /^[1-9]\d(?:\.\d+)?%$/.test(raw.width ?? '');

export type Place = {
  size: number;
  background: Rgb;
  kind: Kind;
  /** It has words or pictures in it. */
  filled: boolean;
  /** The most there may be above it and below it, and to both sides together. */
  tall: number;
  wide: number;
  /** What the line it is in has lost to its sides already. */
  inset: number;
  /** Tables have round corners as well. Their cells have the room for that or not, which only the check at the end can see. */
  round: boolean;
  /** A list has more room in front of its items than others have inside. */
  list?: boolean;
  /** Nothing around it depends on how wide it is. */
  free: boolean;
  column: boolean;
};
type Four = [top: string, right: string, bottom: string, left: string];
const four = ([top, right, bottom, left]: Four) => right !== left ? [top, right, bottom, left].join(' ') : top !== bottom ? [top, right, bottom].join(' ')
  : top !== right ? top + ' ' + right : top;

/** The room an element takes and what is drawn around it. `across`: how much of that is to its sides. */
export function boxOf(raw: Raw, place: Place): { css: string[]; across: number } {
  const { size, background, kind, filled, tall, wide, round, list } = place;
  if (kind === 'inline' && !filled) return { css: [], across: 0 };
  const widths = widthOf(raw, place);
  const lines = sides.map((side, i) => kind === 'inline' || (i % 2 && wide < 8) ? undefined : lineOf(raw, side, size, background));
  const drawn = (lines[1]?.wide ?? 0) + (lines[3]?.wide ?? 0);
  const measure = (name: string, most: number) => sides.map((side, i) =>
    within(lengthOf(raw[name + '-' + side], size) ?? 0, i % 2 ? most : kind === 'inline' ? 0 : tall));
  const none = [0, 0, 0, 0];
  const lined = kind === 'table' ? word(raw['border-collapse'], /^(?:collapse|separate)$/) : undefined;
  // Room to the sides is short on a phone, and a button needs some of it.
  const padding = kind === 'rows' || lined === 'collapse' ? none : measure('padding', list ? wide : kind === 'piece' || kind === 'inline' ? 28 : 16);
  const margin = kind === 'rows' || kind === 'cell' ? none : measure('margin', 24);
  // It is as wide as what holds it. With more to its sides, it would stick out.
  if (kind === 'table' && widths.some(one => one.startsWith('width'))) margin[1] = margin[3] = 0;
  const asked = padding[1] + padding[3] + margin[1] + margin[3];
  const share = Math.min(1, Math.max(0, wide - drawn) / (asked || 1));
  const write = (name: string, values: number[]) => {
    const all = values.map((value, i) => {
      const own = raw[name + '-' + sides[i]]?.trim().toLowerCase() ?? '';
      if (own === 'auto' && name === 'margin' && i % 2 && (kind === 'block' || kind === 'table')) return 'auto';
      const px = i % 2 ? value * share : value;
      // A distance between lines grows with the text that the person chose. To the sides, that would take the room from it.
      return !px ? '0' : (i % 2 === 0 || list) && /[\d.]em$/.test(own) ? Math.round(px / size * 100) / 100 + 'em' : Math.floor(px * 10) / 10 + 'px';
    }) as Four;
    return all.some(value => value !== '0') && four(all);
  };
  const css = said(['padding', write('padding', padding)], ['margin', write('margin', margin)]);
  if (lines.every(line => line?.css === lines[0]?.css)) css.push(...said(['border', lines[0]?.css]));
  else lines.forEach((line, i) => css.push(...said(['border-' + sides[i], line?.css])));

  const corner = raw['border-radius']?.trim().split(/\s+/)[0] ?? '';
  const radius = corner.endsWith('%') ? parseFloat(corner) > 0 ? 40 : 0 : within(lengthOf(corner, size) ?? 0, 40);
  if (radius && kind !== 'inline' && kind !== 'rows') {
    const most = !filled ? 40 : kind === 'table' && round ? 16 : roundest(Math.min(padding[1], padding[3]) * share, Math.min(padding[0], padding[2]));
    css.push('border-radius: ' + (!filled && corner.endsWith('%') ? within(parseFloat(corner), 50) + '%' : Math.floor(Math.min(radius, most)) + 'px'));
  }
  if (kind === 'table') {
    const between = within(lengthOf(raw['border-spacing']?.split(/\s+/)[0], size) ?? 0, 12);
    css.push(...said(['border-collapse', lined], ['border-spacing', !!between && between + 'px']));
  }
  // Never a height around words: they could be cut off by it.
  const height = filled || kind === 'rows' ? 0 : within(lengthOf(raw.height, size) ?? 0, tall);
  css.push(...said([kind === 'cell' ? 'height' : 'min-height', !!height && height + 'px']), ...widths);
  // A share of what holds it does not count the room beside it. With that, it would stick out.
  const beside = Math.ceil((margin[1] + margin[3]) * share + place.inset);
  if (beside && widths.some(one => /^width: .*%$/.test(one))) css.push(`max-width: calc(100% - ${beside}px)`);
  return { css, across: Math.min(wide, asked + drawn) };
}

/** How wide, in a page that is only as wide as a phone. Around words only a table, its cells and columns can have a width: they are never narrower than what is in them. */
function widthOf(raw: Raw, { size, kind, filled, inset, free, column }: Place): string[] {
  if (kind === 'inline' || kind === 'rows') return [];
  if (column) return ['width: ' + raw.width, 'min-width: min-content', 'overflow-wrap: break-word'];
  const share = Number(/^(\d{1,3})(?:\.\d+)?%$/.exec(raw.width ?? '')?.[1]);
  const [width, limit] = [lengthOf(raw.width, size), lengthOf(raw['max-width'], size)];
  const part = share > 0 && share <= 100 && share + '%';
  if (!filled || kind === 'cell') return said(['width', part || (!!width && width >= 1 && width <= 160 && Math.round(width) + 'px')]);
  if (kind === 'piece') return said(['max-width', inset ? `calc(100% - ${Math.ceil(inset)}px)` : '100%'], ['min-width', !!width && width >= 40 && Math.round(Math.min(width, 120)) + 'px']);
  // A page laid out for a computer gives its room up. On a wider screen it keeps its shape. Anything that a phone has room for would only be in the way.
  const most = [limit, width].find(one => one && one > 160);
  const kept = !!most && most >= phone && free;
  // A table in it that is wider still makes it wider, and with it the white that an email has in a dark app.
  return said(['max-width', kept && Math.round(most) + 'px'], ['min-width', kept && kind === 'block' && 'min-content'],
    ['width', kind === 'table' && (part || (!!most && '100%'))]);
}

/** A picture is as wide as the email says. The app keeps it inside the page and draws a line around it. */
export function pictureOf(raw: Raw, size: number, tall: number): string[] {
  const [width, limit] = [lengthOf(raw.width, size) || undefined, lengthOf(raw['max-width'], size) || undefined];
  const px = Math.round(Math.min(width ?? limit ?? 0, limit ?? width ?? 0));
  const { 'border-radius': corner = '' } = raw;
  const margins = Object.fromEntries(sides.map(side => ['margin-' + side, raw['margin-' + side] ?? '']));
  const part = /^\d{1,2}(?:\.\d+)?%$|^100%$/.test(raw.width ?? '');
  // One that can be as wide as the page has nothing beside it.
  const wide = part || !px || px > 160 ? 0 : 48;
  const box = boxOf({ ...margins, 'border-radius': corner }, { size, background: white, kind: 'block', filled: false, tall, wide, inset: 0, round: true, free: false, column: false });
  return [...box.css, ...said(['vertical-align', word(raw['vertical-align'], /^(?:top|middle|bottom)$/)], ['width', part ? raw.width : px >= 1 && px + 'px'],
    // The room beside it is not in its width.
    ['max-width', box.across > 0 && `calc(100% - ${Math.ceil(box.across)}px)`])];
}
