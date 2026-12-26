/**
 * Which language to offer a visitor on an English marketing page.
 *
 * The site never redirects by language (localeDetection is off in routing.ts:
 * the English pages must stay English for search engines), so a reader whose
 * browser is Chinese got English with the switch hidden at the end of the
 * footer. components/marketing/LanguageBar.jsx offers them their own language
 * instead, once, on pages that exist in it.
 *
 * The browser's language is mapped to ours in language-tags.mjs, which knows
 * all of them. Only the languages listed here are offered.
 */
import { localeFromAcceptLanguage } from './language-tags.mjs';
import { FALLBACK_LOCALE } from './locale-policy.mjs';

/** Add a locale here to offer it too. Its home.json needs `languageBar`. */
export const OFFERED_LOCALES = Object.freeze(['zh']);

/** Crawlers get the page and nothing else: Baidu's asks for Chinese. */
const CRAWLER = /bot|crawl|spider|slurp|archiver|headless|lighthouse/i;

/**
 * The locale to offer on a page in `locale`, or null. The visitor's first
 * language of ours decides, so someone who prefers English and also reads
 * Chinese is left alone.
 */
export function offeredLocale(locale, headers) {
  if (locale !== FALLBACK_LOCALE || CRAWLER.test(headers.get('user-agent') ?? '')) return null;
  const wanted = localeFromAcceptLanguage(headers.get('accept-language'));
  return OFFERED_LOCALES.includes(wanted) ? wanted : null;
}
