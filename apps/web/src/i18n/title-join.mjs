/**
 * What goes between the two halves of a page title when they share a line.
 *
 * Latin text needs a space there. Chinese and Japanese do not write one: a
 * full-width comma or colon already carries its own gap, and two characters
 * side by side need none, so a space shows as a hole in the heading. Next to
 * a Latin letter or digit ("连接到 Claude") the space stays, as our Chinese and
 * Japanese copy writes it elsewhere. Korean separates words with spaces.
 */
const FULL_WIDTH_END = /[\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65\u2026]$/;
const CJK = '[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}ー]';
const CJK_END = new RegExp(`${CJK}$`, 'u');
const CJK_START = new RegExp(`^${CJK}`, 'u');

export function titleJoin(first, second) {
  if (FULL_WIDTH_END.test(first)) return '';
  return CJK_END.test(first) && CJK_START.test(second) ? '' : ' ';
}

const CJK_GAP = new RegExp(`(${CJK}) (?=${CJK})`, 'gu');

/**
 * The same rule for a finished sentence with a name filled in. The messages
 * write a space around `{provider}`, which is right next to Gmail and a hole
 * next to a Chinese name: "在 网易邮箱 设置中" becomes "在网易邮箱设置中".
 */
export function closeCjkGaps(text) {
  return typeof text === 'string' ? text.replace(CJK_GAP, '$1') : text;
}
