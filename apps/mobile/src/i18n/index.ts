import common from "./common.ts";
import welcome from './welcome.ts';
import setup from './setup.ts';
import review from './review.ts';
import settings from './settings.ts';

export const languages = ['en', 'nb', 'es', 'fr', 'zh', 'de', 'pt', 'ja', 'it', 'ko'] as const;
export type Locale = typeof languages[number];
export function resolveLocale(tag: string): Locale {
  for (const preference of tag.split(',')) {
    const language = preference.trim().toLowerCase().split(/[-_]/)[0];
    const supported = languages.find(code => code === (language === 'no' ? 'nb' : language));
    if (supported) return supported;
  }
  return 'en';
}

function deviceLanguage(): Locale {
  if (typeof navigator === 'undefined' || navigator.product !== 'ReactNative') return 'en';
  // Respect per-app language overrides independently of the region used for dates.
  // Older development clients do not export the preferred language list.
  const { requireOptionalNativeModule } = require('expo') as typeof import('expo');
  const native = requireOptionalNativeModule<{ preferredLanguages?: string }>('AirPreview');
  return resolveLocale(native?.preferredLanguages || Intl.DateTimeFormat().resolvedOptions().locale);
}

export const locale = deviceLanguage();

export const catalogs: ReadonlyArray<Record<string, readonly string[]>> = [
  common, settings, welcome, setup, review,
  ...(typeof __DEV__ !== "undefined" && __DEV__ ? [require("./development.ts").default] : []),
];
const messages = new Map<string, readonly string[]>();
for (const catalog of catalogs) {
  for (const [key, values] of Object.entries(catalog)) messages.set(key, values);
}

type Params = Readonly<Record<string, string | number | null | undefined>>;
export function translate(language: Locale, key: string, params?: Params): string {
  const template = messages.get(key)?.[languages.indexOf(language) - 1] || key;
  // Substitute once. A filename, draft or contact can itself contain braces.
  return params ? template.replace(/\{(\w+)\}/g, (token, name: string) =>
    Object.hasOwn(params, name) ? String(params[name] ?? '') : token) : template;
}

export function t(key: string, params?: Params) {
  return translate(locale, key, params);
}
