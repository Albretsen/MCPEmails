// What follows the phone's text size, as plain steps for a test. The largest one makes text 3.6 times as large.

/** From here on, what stood side by side gets a line of its own. */
export const LARGE = 1.55;

/** What lies over a page, a card or a bar with buttons, grows this much at most. Larger, it would hide the page. */
export const OVERLAY = 2;

/** Icons grow with the text beside them. Beyond this they would take the room that the words need. */
export const iconScale = (fontScale: number) => Math.min(1.6, Math.max(1, fontScale));

const wide = '\\u1100-\\u11ff\\u2e80-\\uffef';
const ideograph = new RegExp(`[${wide}]`);
// How wide a letter is, as a part of the text size. Rather too much than too little: bold, in the wider of the two phones' fonts.
const letter = (char: string) => ideograph.test(char) ? 1.05 : /[ijlI.,:;'’|]/.test(char) ? .34 : /[frt()/ -]/.test(char) ? .44
  : /[mwMW@%…]/.test(char) ? .98 : /[A-Z\u00c0-\u00de]/.test(char) ? .75 : .61;
/** An estimate. Measured text comes one frame late. */
export const textWidth = (text: string) => [...text].reduce((sum, char) => sum + letter(char), 0);

const zeroWidth = '\u200b';
/** Lets an address go on below, after its @ or a dot, where the phone would break it in the middle of a word.
 * The breaks are letters that can't be seen: not for text that can be copied. */
export const breakable = (text: string) => text.replace(/\S+@\S+/g, address => address.replace(/[@.](?=\w)/g, '$&' + zeroWidth));

/** Keeps a short last word with the one before it, so it isn't alone on the last line of a centered text.
 * `most`: how wide the two may be, as a part of the text size. */
export const together = (text: string, most: number) =>
  text.replace(/(\S+) (\S+)$/, (pair, before, last) => textWidth(pair) <= most ? before + '\u00a0' + last : pair);

// What a line break can't go through. Chinese, Japanese and Korean go on anywhere.
const pieces = new RegExp(`[\\s${zeroWidth}]|(?<=-)|(?<=[${wide}])|(?=[${wide}])`);
const longest = (text: string) => Math.max(...text.split(pieces).map(textWidth));

/** The `maxFontSizeMultiplier` of a title or a label. Its longest word stays on one line of `room`, so no word is ever broken,
 * and it gets no larger than 60 points, like the phone's own titles. */
export const growth = (text: string, size: number, room: number) => Math.max(1, Math.min(60 / size, room / size / longest(text)));

/** Whether labels fit side by side, each on one line of `room`. Otherwise they are stacked. */
export const fits = (labels: string[], size: number, room: number, fontScale: number) =>
  Math.max(...labels.map(textWidth)) * size * Math.max(1, fontScale) <= room;
