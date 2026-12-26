import { headers } from 'next/headers';
import { localeFromAcceptLanguage } from './language-tags.mjs';

/**
 * The language this request's browser asks for (Accept-Language), or null when
 * it is none of ours. For the layouts of screens that are not localized by URL:
 * they pass it as `guessLocale` (components/i18n/LocaleCore.jsx), so the first
 * paint is already in the visitor's language.
 *
 * Reading a header makes the route dynamic, so this belongs only in layouts
 * whose pages are rendered per request anyway.
 */
export async function requestLanguage(): Promise<string | null> {
  return localeFromAcceptLanguage((await headers()).get('accept-language'));
}
