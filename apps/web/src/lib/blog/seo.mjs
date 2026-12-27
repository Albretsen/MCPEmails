import { languageTag } from '../../i18n/locale-policy.mjs';

/**
 * The language a post's canonical and x-default fall back to: English when the
 * post has an English version, otherwise the language it is written in
 * (locale-only-posts.mjs).
 */
export function blogFallbackLocale(locales) {
  return !locales || locales.includes('en') ? 'en' : locales[0];
}

/** Build hreflang entries only for locales with real translated content. */
export function blogPostLanguageAlternates(locales, pathname, localeUrl) {
  const languages = Object.fromEntries(
    locales.map((locale) => [languageTag(locale), localeUrl(locale, pathname)]),
  );
  languages['x-default'] = localeUrl(blogFallbackLocale(locales), pathname);
  return languages;
}

/** Fallback posts must point structured data at their canonical URL. */
export function blogPostCanonicalLocale(localizedPost, requestedLocale) {
  return localizedPost.translated ? requestedLocale : blogFallbackLocale(localizedPost.locales);
}
