/**
 * The language to give Intl for a date, a time or a joined list.
 *
 * Dates used to be written with a fixed 'en-GB' or 'en-US', so a Chinese
 * dashboard still said "24 May 2026". Every one of them now asks this helper
 * instead of keeping its own map of languages.
 *
 * `locale` is the language ON SCREEN, next-intl's useLocale(). Not
 * useAppLocale(), which moves as soon as another language is picked and before
 * its texts have arrived: a date would change ahead of the words around it.
 *
 * Plain .mjs: client components and node:test import it as is.
 */

import { languageTag } from './locale-policy.mjs';

/**
 * @param {string | undefined} locale   the language on screen
 * @param {string} [english]  the tag English keeps ('en-GB' for "24 May 2026",
 *   'en-US' for "May 24, 2026"). Leave it out where English has always used the
 *   browser's own format: Intl reads `undefined` as exactly that.
 * @returns {string | undefined}
 */
export function intlLocale(locale, english) {
  return !locale || locale === 'en' ? english : languageTag(locale);
}

/**
 * "a, b and c" in the language on screen. English is the British form, without
 * a comma before "and".
 *
 * @param {string[]} items
 * @param {string | undefined} locale
 */
export function joinList(items, locale) {
  return new Intl.ListFormat(intlLocale(locale, 'en-GB'), { type: 'conjunction' }).format(items);
}
