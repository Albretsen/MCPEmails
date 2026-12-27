/**
 * The language a visitor prefers, read in the browser: the one they chose, else
 * the one their browser asks for.
 *
 * Shared by the provider of the signed-in and sign-in screens
 * (components/i18n/LocaleCore.jsx) and by the 404 and error pages, which can
 * turn up anywhere and have no provider around them.
 *
 * Plain .mjs: client components and node:test import it as is.
 */

import { localeFromLanguageTags } from './language-tags.mjs';
import { readingLangFromParam } from './reading-lang.mjs';

/** Where a chosen language is kept: Settings, or `?lang=` on /signup and /login. */
export const LOCALE_STORAGE_KEY = 'mcpe-locale';

/** The chosen language, or null: none chosen, not one of ours, or no storage. */
export function storedLocale() {
  try {
    return readingLangFromParam(localStorage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** The first of the browser's languages we have, or null. */
export function browserLocale() {
  if (typeof navigator === 'undefined') return null;
  return localeFromLanguageTags(navigator.languages?.length ? navigator.languages : [navigator.language]);
}

/** The language a path is in ('/zh/pricing' -> 'zh'), or null without a prefix. */
export function localeFromPath(pathname) {
  return typeof pathname === 'string' ? readingLangFromParam(pathname.split('/')[1]) : null;
}
