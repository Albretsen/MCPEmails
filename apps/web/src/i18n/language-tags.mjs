/**
 * Which of our languages a browser language tag means.
 *
 * One table for both ends of the first paint. In the browser, visitor-locale
 * reads navigator.languages. On the server, the layouts of the sign-in screens
 * read the same preference from the Accept-Language header, so those screens
 * can be in the visitor's language before any script has run. The two have to
 * agree, or the page would change language while someone is reading it.
 *
 * Plain .mjs: client components, server layouts and node:test import it as is.
 */

/** Primary language subtag -> the language we show for it. */
const LOCALE_BY_SUBTAG = new Map([
  ['nb', 'nb'],
  ['no', 'nb'],
  ['nn', 'nb'],
  ['es', 'es'],
  ['fr', 'fr'],
  ['zh', 'zh'],
  ['de', 'de'],
  ['pt', 'pt'],
  ['ja', 'ja'],
  ['it', 'it'],
  ['ko', 'ko'],
  ['en', 'en'],
]);

/** Longer than any real header. The rest of an oversized one is not read. */
const MAX_HEADER_LENGTH = 1000;

/** The first of these tags we have a language for ('zh-CN' -> 'zh'), or null. */
export function localeFromLanguageTags(tags) {
  for (const tag of tags ?? []) {
    if (typeof tag !== 'string') continue;
    const locale = LOCALE_BY_SUBTAG.get(tag.trim().toLowerCase().split(/[-_]/)[0]);
    if (locale) return locale;
  }
  return null;
}

/**
 * The language of an Accept-Language header, or null when it names none of
 * ours. Tags are read by weight and, at equal weight, in the order given, which
 * is the order of navigator.languages.
 */
export function localeFromAcceptLanguage(header) {
  if (typeof header !== 'string') return null;
  const tags = header
    .slice(0, MAX_HEADER_LENGTH)
    .split(',')
    .map((part, index) => {
      const [tag, ...params] = part.split(';');
      const q = params.map((p) => /^\s*q\s*=\s*([\d.]+)\s*$/i.exec(p)).find(Boolean);
      return { tag: tag.trim(), weight: q ? Number(q[1]) : 1, index };
    })
    .filter(({ tag, weight }) => tag !== '' && tag !== '*' && weight > 0)
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  return localeFromLanguageTags(tags.map(({ tag }) => tag));
}
