import common from "./common.ts";
import welcome from './welcome.ts';
import setup from './setup.ts';
import review from './review.ts';
import settings from './settings.ts';
import help from './help.ts';
import notices from './notices.ts';
import allow from './allow.ts';
import health from './health.ts';
import automations from './automations.ts';
import batch from './batch.ts';
import sender from './sender.ts';
import workspace from './workspace.ts';
import original from './original.ts';
import ask from './ask.ts';
import drafts from './drafts.ts';
import decisions from './decisions.ts';
import lists from './lists.ts';
import offline from './offline.ts';
import files from './files.ts';
import message from './message.ts';
import compose from './compose.ts';
import headers from './headers.ts';
import signin from './signin.ts';
import alerts from './alerts.ts';
import launch from './launch.ts';
import activity from './activity.ts';
import firstrun from './firstrun.ts';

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

const onPhone = typeof navigator !== 'undefined' && navigator.product === 'ReactNative';
const device = Intl.DateTimeFormat().resolvedOptions().locale;
// Older development clients export neither of these. Android has the region in `device`.
const native = onPhone ? (require('expo') as typeof import('expo'))
  .requireOptionalNativeModule<{ preferredLanguages?: string; region?: string | null }>('AirPreview') : null;

// The app's language decides the words, the phone's region the format of dates and numbers:
// English on a Norwegian phone reads "22.12.2026, 15:46", not "12/22/2026".
export function regionalTag(language: Locale, device: string,
  region = /^[a-z]{2,3}(?:[-_][a-z]{4})?[-_]([a-z]{2}|\d{3})\b/i.exec(device)?.[1]): string {
  return region ? language + '-' + region.toUpperCase() : language;
}

// Respect per-app language overrides independently of the region used for dates.
export const locale = onPhone ? resolveLocale(native?.preferredLanguages || device) : 'en';
/** An iPhone keeps a region that isn't the one of its language apart, and then `device` is without it. */
export const dateLocale = regionalTag(locale, device, native?.region ?? undefined);

export const catalogs: ReadonlyArray<Record<string, readonly string[]>> = [
  common, settings, welcome, setup, review, help, notices, allow, health, automations, batch, sender, original, ask, workspace, drafts,
  decisions, lists, offline, files, message, compose, headers, signin, alerts, launch, activity, firstrun,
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

/** One of the app's own words in the middle of a sentence: "Approved by you". */
export const within = (word: string) => word[0].toLocaleLowerCase(locale) + word.slice(1);
