const words = new Intl.Segmenter('zh', { granularity: 'word' });
const HAN = /\p{Script=Han}/u;
const PUNCTUATION = /\p{P}/u;
// Single characters that belong to the word after them (把邮箱, 自定义) or before them (服务器, 终端里).
const WITH_NEXT = '把被用让给在从向与和或及对将为自你我它不没每各这那同像';
const WITH_PREVIOUS = '的了着过里上下中内外前后时入到器端体箱性商者员化们等吗呢吧得码版栏行';

/** May a line end between two pieces? The browser itself wraps at spaces and punctuation. */
function mayWrap(before, piece, after) {
  if (!before?.isWordLike || !piece.isWordLike) return false;
  const [a, b] = [before.segment, piece.segment];
  if (!HAN.test(a) || !HAN.test(b)) return false;
  if (a.length === 1 && WITH_NEXT.includes(a)) return false;
  // The second half: never one character alone on the last line.
  if (b.length === 1 && (WITH_PREVIOUS.includes(b) || !after || PUNCTUATION.test(after.segment))) return false;
  // Two other single characters in a row are a word the dictionary lacks: 客服, 千问.
  return a.length > 1 || b.length > 1 || WITH_PREVIOUS.includes(a);
}

/**
 * A heading's text, wrapping between Chinese words only.
 *
 * Chinese has no spaces, so a browser wraps a heading between any two
 * characters and cuts words in half ("把邮箱接 / 入 WorkBuddy"). Here
 * `.whole-words` in marketing.css forbids that and a <wbr> stands wherever a
 * line may end. Without the <wbr>s the same CSS leaves the last character of a
 * long heading on a line of its own. Other languages get their text back.
 *
 * For server components only: a browser's word list can differ from the
 * server's, and React would report the difference when it hydrates.
 */
export function wholeWords(text, locale) {
  if (locale !== 'zh') return text;
  // "AI 应用" is one term: the space in it is no place to end a line.
  const pieces = [...words.segment(text.replace(/\bAI (?=\p{Script=Han})/gu, 'AI\u00a0'))];
  const out = [''];
  pieces.forEach((piece, i) => {
    if (mayWrap(pieces[i - 1], piece, pieces[i + 1])) out.push(<wbr key={i} />, '');
    out[out.length - 1] += piece.segment;
  });
  return <span className="whole-words">{out}</span>;
}
