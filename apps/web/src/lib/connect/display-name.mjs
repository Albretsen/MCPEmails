import { closeCjkGaps } from '../../i18n/title-join.mjs';

/**
 * The name a provider is shown under in a given locale.
 *
 * Provider names are brands (Gmail, GMX, IONOS) and read the same in every
 * language, so `provider.name` is used as it is. There are two exceptions.
 *
 * The first is a mailbox with a name of its own in one language (LOCAL_NAMES).
 *
 * The second is the generic page, `imap`: "Generic IMAP" is a description, not
 * a brand, and it was the one English word left on /de/connect, /pt/connect and
 * /ja/connect.
 *
 * Each translation is chosen to fit the shared templates in
 * messages/<locale>/connect.json ("{provider} kostenlos verbinden", "Ein
 * {provider}-Postfach", "Conecte o {provider}", "{provider}を無料で接続"), so
 * German deliberately uses the bare "IMAP": an adjective ("Generisches IMAP")
 * would need declension inside those sentences.
 */
const GENERIC_IMAP_NAMES = {
  en: 'Generic IMAP',
  nb: 'Generisk IMAP',
  es: 'IMAP genérico',
  fr: 'IMAP générique',
  de: 'IMAP',
  pt: 'IMAP genérico',
  ja: '汎用IMAP',
  it: 'IMAP generico',
  ko: '일반 IMAP',
  zh: '通用 IMAP',
};

/** The slug whose name is translated rather than used as a brand. */
export const GENERIC_PROVIDER_SLUG = 'imap';

/**
 * Mailboxes known by another name to readers of one language.
 *
 * "QQ Mail" and "NetEase 163" are what the rest of the world calls them; on a
 * Chinese page they are names nobody types. This is the one place the Chinese
 * names come from: headings, buttons, breadcrumbs, cards, related links and
 * structured data on /zh all read them here.
 *
 * Written the way people type them, without inner spaces and without the brand
 * in front (163邮箱, not 网易163邮箱). Every name ends in 邮箱, so a shared Chinese
 * string must not put another one after {provider}
 * (components/marketing/chinese-mailbox-pages.test.mjs checks the pages).
 */
export const LOCAL_NAMES = Object.freeze({
  zh: Object.freeze({
    qq: 'QQ邮箱',
    'netease-163': '163邮箱',
    'netease-126': '126邮箱',
    'tencent-exmail': '腾讯企业邮箱',
    aliyun: '阿里邮箱',
    sina: '新浪邮箱',
  }),
});

/**
 * `provider.name` in `locale`: its local name where it has one, translated for
 * the generic page, the brand everywhere else.
 */
export function providerDisplayName(provider, locale) {
  if (!provider) return '';
  if (provider.slug === GENERIC_PROVIDER_SLUG) {
    return GENERIC_IMAP_NAMES[locale] ?? GENERIC_IMAP_NAMES.en;
  }
  return LOCAL_NAMES[locale]?.[provider.slug] ?? provider.name;
}

/**
 * What else people call those mailboxes, for search fields only. Someone
 * looking for 网易邮箱 or 企业微信邮箱 has to find 163邮箱 and 腾讯企业邮箱.
 */
const OTHER_NAMES = Object.freeze({
  zh: Object.freeze({
    qq: ['腾讯QQ邮箱', 'Foxmail'],
    'netease-163': ['网易163邮箱', '网易邮箱'],
    'netease-126': ['网易126邮箱', '网易邮箱'],
    'tencent-exmail': ['企业微信邮箱'],
    aliyun: ['阿里云邮箱', '阿里企业邮箱'],
  }),
});

/** Search words for a mailbox beside the name it is shown under. */
export function otherNames(slug, locale) {
  return OTHER_NAMES[locale]?.[slug] ?? [];
}

/** A copy of `provider` whose `name` is the one `locale` shows, for code that reads `provider.name`. */
export function localizeProvider(provider, locale) {
  if (!provider) return provider;
  const name = providerDisplayName(provider, locale);
  return name === provider.name ? provider : { ...provider, name };
}

/**
 * next-intl's `t` for a page that fills provider names into shared sentences.
 *
 * Those sentences put a space around `{provider}`, which is right next to Gmail
 * and a hole next to a Chinese name: "连接 腾讯企业邮箱", "QQ邮箱 的 IMAP 设置".
 * Only the finished sentence knows which kind of name it got. A language
 * without names of its own gets `t` back untouched.
 */
export function withLocalNames(t, locale) {
  if (!LOCAL_NAMES[locale]) return t;
  return Object.assign((...args) => closeCjkGaps(t(...args)), {
    raw: t.raw, rich: t.rich, markup: t.markup, has: t.has,
  });
}

/**
 * The text of one page (content.mjs) under the same rule, so that a heading and
 * the button below it write a name alike: "把 QQ邮箱 连接到 AI" loses the second
 * space, the one next to AI stays. Other languages get the object back as it is.
 */
export function withoutGaps(copy, locale) {
  if (!LOCAL_NAMES[locale]) return copy;
  if (typeof copy === 'string') return closeCjkGaps(copy);
  if (Array.isArray(copy)) return copy.map((item) => withoutGaps(item, locale));
  if (!copy || typeof copy !== 'object') return copy;
  return Object.fromEntries(Object.entries(copy).map(([key, value]) => [key, withoutGaps(value, locale)]));
}

const CHINESE_EDGE = /^\p{Script=Han}|\p{Script=Han}$/u;

/**
 * The same for copy that is not ICU: fills each `{key}` from `values` and closes
 * the gaps a Chinese name leaves. A placeholder without a value stays.
 */
export function fillNames(text, values) {
  const filled = String(text ?? '').replace(/\{(\w+)\}/g, (placeholder, key) => values[key] ?? placeholder);
  return Object.values(values).some((value) => CHINESE_EDGE.test(value)) ? closeCjkGaps(filled) : filled;
}

/** Every locale the generic name is written in (for the parity test). */
export const GENERIC_NAME_LOCALES = Object.freeze(Object.keys(GENERIC_IMAP_NAMES));
