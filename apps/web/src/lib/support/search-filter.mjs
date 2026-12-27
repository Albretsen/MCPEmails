/**
 * The /help search, as a pure function so it can be tested without a DOM.
 *
 * Case and diacritics are folded (an accented "e" matches a plain "e") and the
 * query is split on whitespace. Filler words ("my", "the", "cant") are dropped,
 * so a reader can type a sentence instead of guessing keywords.
 *
 * SCORING. Each remaining query word scores its best hit in the entry, by field
 * and by how closely it matches:
 *
 *                exact word   word prefix / plural   inside a word   one typo
 *   keywords        10              7                     5             3
 *   title            8              6                     4             3
 *   hint             4              3                     2             -
 *
 * Keywords (the article's search terms) weigh most, so the entry written for
 * a word wins over one that only mentions it. An entry that matches every
 * word gets a large bonus, so a precise keyword query still ranks first. With
 * one or two words every word must match; with more, at least 60 percent must,
 * so one stray word ("claude cant see my emails") no longer empties the list.
 * Each query word that hits the keywords and is also a whole word of the
 * title adds 3 (2 when the query word reaches that word by one typo, so
 * "outlok" still picks the Outlook article), so among entries whose keywords
 * match equally the one titled for the query wins, while a title-only hit
 * still ranks below ("api key" finds the API key article, not a client page
 * whose terms say "api key"). A
 * title that starts with the first word adds 1 more, then index order decides.
 *
 * TYPOS. One edit (insert, delete, substitute, or swap two neighbours, so
 * "gmial" finds "gmail") is forgiven on words of 4 letters or more. When
 * either word has only 4 letters the first letter must match too, so "gmail"
 * does not find every "mail" and "send" does not find "lend".
 *
 * FILLER ONLY. A query made only of filler ("help", "the") returns nothing, so
 * the page shows the contact link. One exception: a filler phrase of two or
 * more words written verbatim in an entry's keywords ("not working") still
 * finds that entry.
 *
 * CHINESE has no spaces, so the rules above see a whole question as one word
 * that must occur literally. That still runs first and keeps its order. On a
 * Chinese index a second pass then splits both the question and the index into
 * words (Intl.Segmenter, or two-character pieces where the browser has none)
 * and adds what the first pass missed. See searchChinese. Every other language
 * gets the first pass only.
 */

export const MAX_RESULTS = 8;

export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const STOPWORDS = new Set([
  'a', 'am', 'an', 'and', 'are', 'at', 'be', 'by', 'can', 'cannot', 'cant', 'could', 'do', 'does', 'doesnt', 'dont',
  'for', 'from', 'get', 'has', 'have', 'hello', 'hi', 'how', 'i', 'im', 'in', 'is', 'isnt', 'it', 'its', 'me', 'my', 'of', 'on', 'or',
  'help', 'issue', 'issues', 'not', 'our', 'please', 'problem', 'problems', 'should', 'still', 'that', 'the', 'there', 'this', 'to',
  'trouble', 'unable', 'was', 'what', 'when', 'where', 'why', 'will', 'with',
  'wont', 'work', 'working', 'works', 'would', 'you', 'your',
]);
// "error" is deliberately not filler: alone it finds the error codes, and in
// "smtp error" it picks the article about send failures.

const isStopword = (w) => STOPWORDS.has(w.replace(/['’]/g, ''));

const words = (text) => text.split(/[^\p{L}\p{N}@.]+/u).filter(Boolean);

// ── Chinese ─────────────────────────────────────────────────────────────────

const HAN = /\p{Script=Han}/u;
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
/** Runs of Chinese characters, and runs of everything a word is made of beside them ("qq邮箱" is two). */
const RUNS = /\p{Script=Han}+|[^\p{Script=Han}\s]+/gu;

/** Question words, particles and the two words nearly every entry holds. */
const CHINESE_FILLER = new Set([
  '怎么', '怎样', '怎么样', '怎么办', '如何', '什么', '为什么', '哪里', '哪个', '多少', '是否', '能否', '可以', '能不能', '可不可以',
  '我的', '你们', '我们', '这个', '那个', '一个', '请问', '没有', '不能', '无法', '现在', '还是', '已经', '问题', '邮箱', '邮件',
]);

/**
 * What people type, and the words our articles and provider pages use for it.
 * Company names need this because provider pages are listed under their Latin
 * names. 139, Feishu and Sohu have no page of their own, so they lead to the
 * guide for any IMAP mailbox. A longer phrase wins over a shorter one in it.
 */
const CHINESE_SYNONYMS = Object.entries({
  腾讯企业邮箱: ['exmail'],
  腾讯企业邮: ['exmail'],
  企业微信: ['exmail'],
  企业邮箱: ['exmail', 'aliyun'],
  腾讯: ['tencent', 'exmail'],
  阿里云: ['aliyun'],
  阿里: ['aliyun'],
  网易: ['netease'],
  新浪: ['sina'],
  飞书: ['feishu', 'lark', 'imap'],
  搜狐: ['sohu', 'imap'],
  移动邮箱: ['139', 'imap'],
  139: ['imap'],
  谷歌: ['google', 'gmail'],
  微软: ['microsoft', 'outlook'],
  雅虎: ['yahoo'],
  苹果: ['icloud'],
  收费: ['价格', '套餐', '费用'],
  多少钱: ['价格', '套餐', '费用'],
  价钱: ['价格', '套餐', '费用'],
  退订: ['取消', '订阅'],
  收不到: ['看不到', '找不到', '漏掉'],
  没收到: ['看不到', '找不到', '漏掉'],
  连接失败: ['登录失败', '密码被拒', '被拒', '重新连接'],
  连接不上: ['登录失败', '密码被拒', '被拒', '重新连接'],
  无法连接: ['登录失败', '密码被拒', '被拒', '重新连接'],
  连不上: ['登录失败', '密码被拒', '被拒', '重新连接'],
}).sort(([a], [b]) => b.length - a.length);

let segmenter;
/** The words of one run of Chinese characters, or its two-character pieces without Intl.Segmenter. */
export function chineseWords(run, Segmenter = globalThis.Intl?.Segmenter) {
  if (run.length < 2) return [run];
  if (Segmenter) {
    if (!(segmenter instanceof Segmenter)) segmenter = new Segmenter('zh', { granularity: 'word' });
    // A single character ("收" and "到" of a split "收不到") matches far too much.
    const found = [...segmenter.segment(run)].map((s) => s.segment).filter((s) => s.length > 1);
    if (found.length > 0) return found;
  }
  return Array.from({ length: run.length - 1 }, (_, i) => run.slice(i, i + 2));
}

const splitRuns = (text, Segmenter) =>
  (text.match(RUNS) ?? []).flatMap((run) => (HAN.test(run) ? chineseWords(run, Segmenter) : words(run)));

/** An index whose titles are Chinese. Japanese titles hold kana. */
const isChineseIndex = (entries) =>
  entries.some((e) => HAN.test(e.title)) && !entries.some((e) => KANA.test(e.title));

/** Adds the folded strings once, so typing does not re-normalise 140 entries per keystroke. */
export function prepareIndex(entries, { Segmenter = globalThis.Intl?.Segmenter } = {}) {
  const chinese = isChineseIndex(entries ?? []);
  const prepared = (entries ?? []).map((entry, order) => {
    const title = normalize(entry.title);
    const hint = normalize(entry.hint);
    const terms = normalize(entry.terms);
    return {
      entry,
      order,
      title,
      // "qq邮箱" is also the word "qq": Chinese puts no space before its word for mailbox.
      titleWords: new Set([...words(title), ...words(title.replace(/\p{Script=Han}+$/u, ''))]),
      fields: [
        { text: terms, words: words(terms), w: [10, 7, 5, 3] },
        { text: title, words: words(title), w: [8, 6, 4, 3] },
        { text: hint, words: words(hint), w: [4, 3, 2, 0] },
      ],
    };
  });
  if (chinese) {
    // Built on the first search, not with the page: it takes about 0.1 s.
    let fields = null;
    prepared.chinese = {
      Segmenter,
      fields: () => (fields ??= prepared.map((item) => item.fields.map((f) => (
        { ...f, words: [...new Set([...f.words, ...splitRuns(f.text, Segmenter)])] })))),
    };
  }
  return prepared;
}

/**
 * True when a and b are at most one edit apart under optimal string alignment:
 * insert, delete, substitute, or swap two neighbouring letters ("gmial").
 */
export function oneEdit(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true; // substitute
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); // swap
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/**
 * Typos are forgiven from 4 letters. When either side has only 4, the first
 * letter must match, so "gmal" finds "gmail" but "gmail" does not find "mail".
 */
const typoOk = (q, w) =>
  q.length >= 4 && w.length >= 4 && (Math.min(q.length, w.length) >= 5 || q[0] === w[0]) && oneEdit(q, w);

/** The best score one query word earns in one field. `minInside`: the shortest word that may match inside another. */
function fieldScore(q, field, { minInside = 3, typos = true } = {}) {
  const [exact, prefix, inside, oneTypo] = field.w;
  const typo = typos ? oneTypo : 0;
  let best = 0;
  for (const w of field.words) {
    if (w === q) return exact;
    if (q.length >= 2 && w.startsWith(q)) best = Math.max(best, prefix);
    // "emails" finds "email", "passwords" finds "password".
    else if (w.length >= 4 && q.startsWith(w)) best = Math.max(best, prefix);
    else if (typo && typoOk(q, w)) best = Math.max(best, typo);
  }
  if (best === 0 && q.length >= minInside && field.text.includes(q)) best = inside;
  return best;
}

/**
 * True when a query word is one typo away from a word that is both a keyword
 * and a whole word of the title ("outlok" and the Outlook article), so a typo
 * still earns a (smaller) title bonus.
 */
function typoTitled(q, item) {
  for (const t of item.titleWords) {
    if (typoOk(q, t) && item.fields[0].words.includes(t)) return true;
  }
  return false;
}

/** A filler-only query: only a phrase of 2+ words written verbatim in the keywords counts. */
function fillerPhrase(prepared, all, limit) {
  if (all.length < 2) return [];
  const phrase = ` ${all.join(' ')} `;
  return prepared
    .filter((item) => ` ${item.fields[0].words.join(' ')} `.includes(phrase))
    .slice(0, limit)
    .map((item) => item.entry);
}

/**
 * A Chinese question as a list of terms, each a list of words of which any one
 * will do. The first is what the reader typed; the rest are synonyms.
 */
function chineseTerms(query, Segmenter) {
  let rest = query;
  const terms = [];
  for (const [phrase, synonyms] of CHINESE_SYNONYMS) {
    if (!rest.includes(phrase)) continue;
    rest = rest.replaceAll(phrase, ' ');
    terms.push([phrase, ...synonyms]);
  }
  const typed = [...new Set(splitRuns(rest, Segmenter))].filter((w) => !isStopword(w));
  const plain = typed.filter((w) => !CHINESE_FILLER.has(w) && !(w.length === 1 && HAN.test(w)));
  terms.push(...plain.map((w) => [w]));
  return terms;
}

/**
 * The second pass, on a Chinese index only. Every term is weighed by how rare
 * it is in the index, and an entry must hold at least half of that weight: in
 * "怎么连接QQ邮箱" (how do I connect QQ mail) "QQ" decides and "连接" (connect),
 * which half the entries hold, does not. One or two terms must all be known;
 * in a longer question an unknown word is left out.
 */
function searchChinese(prepared, query) {
  const { Segmenter, fields } = prepared.chinese;
  const scored = chineseTerms(query, Segmenter).map((alternatives) => {
    const scores = fields().map((itemFields) => {
      const best = alternatives.map((w, i) =>
        Math.max(...itemFields.map((f) => fieldScore(w, f, { minInside: HAN.test(w) ? 2 : 3, typos: i === 0 }))));
      return Math.max(best[0], ...best.slice(1).map((s) => s / 2));
    });
    const found = scores.filter((s) => s > 0).length;
    return { scores, weight: found === 0 ? 0 : Math.log((prepared.length + 1) / found) };
  });
  if (scored.length <= 2 && scored.some((t) => t.weight === 0)) return [];
  const total = scored.reduce((sum, t) => sum + t.weight, 0);
  if (total === 0) return [];
  return prepared
    .map((item, i) => ({
      item,
      held: scored.reduce((sum, t) => sum + (t.scores[i] > 0 ? t.weight : 0), 0),
      score: scored.reduce((sum, t) => sum + t.scores[i] * t.weight, 0),
    }))
    .filter((h) => h.held >= total / 2)
    .sort((a, b) => b.score - a.score || a.item.order - b.item.order)
    .map((h) => h.item.entry);
}

export function searchIndex(prepared, query, limit = MAX_RESULTS) {
  const found = searchWords(prepared, query, limit);
  if (!prepared.chinese) return found;
  const q = normalize(query);
  // A phrase with synonyms goes by them: "企业邮箱" (company mail) stands in the
  // hint of every business host, and Tencent's was not among the first eight.
  const known = CHINESE_SYNONYMS.some(([phrase]) => phrase === q);
  if (!known && found.length >= limit) return found;
  const split = searchChinese(prepared, q);
  return [...new Set(known ? [...split, ...found] : [...found, ...split])].slice(0, limit);
}

function searchWords(prepared, query, limit) {
  const all = normalize(query).split(' ').filter(Boolean);
  if (all.length === 0) return [];
  const q = all.filter((w) => !isStopword(w));
  if (q.length === 0) return fillerPhrase(prepared, all, limit);
  const needed = q.length <= 2 ? q.length : Math.ceil(q.length * 0.6);

  const hits = [];
  for (const item of prepared) {
    let score = 0;
    let matched = 0;
    let titled = 0;
    let typoTitledCount = 0;
    for (const w of q) {
      let best = 0;
      for (const f of item.fields) best = Math.max(best, fieldScore(w, f));
      if (best > 0) matched++;
      score += best;
      // Only a word the keywords also hit: the bonus breaks ties between
      // keyword hits and never lifts a title-only hit over one.
      if (item.titleWords.has(w) && fieldScore(w, item.fields[0]) > 3) titled++;
      else if (typoTitled(w, item)) typoTitledCount++;
    }
    if (matched < needed) continue;
    if (matched === q.length) score += 20;
    score += 3 * titled + 2 * typoTitledCount;
    if (item.title.startsWith(q[0])) score += 1;
    hits.push({ item, score });
  }
  hits.sort((a, b) => b.score - a.score || a.item.order - b.item.order);
  return hits.slice(0, limit).map((h) => h.item.entry);
}
