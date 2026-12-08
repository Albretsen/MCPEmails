/**
 * The language of a customer email, shared by every sender that is not one of
 * the older localized ones (activation help, auth-failure help, abandoned
 * checkout, account deleted, which keep their own resolvers).
 *
 * WHERE THE LANGUAGE COMES FROM. `workspaces.acquisition_locale`: the locale
 * of the page the owner signed up from. It is the only language signal the
 * server has (the interface language lives in the browser), and it is what the
 * older localized emails already use. English is the fallback for a missing
 * value, an unknown tag and a failed read, so a lookup problem can only make
 * an email English, never stop it.
 *
 * LOCALES. en, nb, de, pt (Brazilian), ja, es, fr, it, ko. zh is a frozen locale on
 * the site (src/i18n/locale-policy.mjs) and reads English here, as its pages
 * do for every key without a zh translation.
 *
 * REGISTER. German formal Sie, French vous, Spanish and Italian tu, Korean polite
 * 합니다/하세요, as the site.
 *
 * LEGAL LINES. The postal line (legal.ts) is a legal identifier and stays as
 * registered in every language.
 */

import { formatAmountCents, formatUsdCopy } from '@/lib/stripe/annual-offer';
import { formatMoneyCents } from '@/lib/stripe/eur-prices';
import { planDisplayName } from '@/lib/stripe/plans';

export const EMAIL_LOCALES = ['en', 'nb', 'de', 'pt', 'ja', 'es', 'fr', 'it', 'ko'] as const;
export type EmailLocale = (typeof EMAIL_LOCALES)[number];

/** Any stored locale (or junk, or a region tag like `fr-CA`) to one with copy. */
export function emailLocale(value: unknown): EmailLocale {
  if (typeof value !== 'string') return 'en';
  const base = value.trim().toLowerCase().split(/[-_]/)[0];
  if (base === 'no' || base === 'nn') return 'nb';
  return (EMAIL_LOCALES as readonly string[]).includes(base) ? (base as EmailLocale) : 'en';
}

/** BCP 47 tags for Intl. British English writes "8 December 2026". */
export const INTL_TAG: Record<EmailLocale, string> = {
  en: 'en-GB',
  nb: 'nb-NO',
  de: 'de-DE',
  pt: 'pt-BR',
  ja: 'ja-JP',
  es: 'es-ES',
  fr: 'fr-FR',
  it: 'it-IT',
  ko: 'ko-KR',
};

/**
 * The first of the month the way each language writes it: French "1er
 * décembre", Brazilian Portuguese "1º de dezembro", Italian "1º dicembre". Intl prints a bare "1" for
 * both, and the monthly reset date is always a first.
 */
function firstOfMonth(locale: EmailLocale, formatted: string): string {
  if (locale === 'fr') return formatted.replace(/^1 /, '1er ');
  if (locale === 'pt') return formatted.replace(/^1 de /, '1º de ');
  if (locale === 'it') return formatted.replace(/^1 /, '1º ');
  return formatted;
}

/** "8 December 2026", "8. Dezember 2026", "2026年12月8日", "2026년 12월 8일". Null on a bad date. */
export function longDateIn(
  locale: EmailLocale,
  value: string | Date | null | undefined,
  timeZone = 'UTC',
): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return firstOfMonth(
    locale,
    d.toLocaleDateString(INTL_TAG[locale], { day: 'numeric', month: 'long', year: 'numeric', timeZone }),
  );
}

/** "1 December", "1. Dezember", "12月1日". */
export function dayMonthIn(locale: EmailLocale, date: Date): string {
  return firstOfMonth(
    locale,
    new Intl.DateTimeFormat(INTL_TAG[locale], { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(date),
  );
}

/** A card expiry "09/2026" as "September 2026" in the reader's language. Falls back to the input. */
export function expiryMonthIn(locale: EmailLocale, expiry: string): string {
  const match = /^(\d{1,2})\/(\d{4})$/.exec(expiry.trim());
  if (!match) return expiry;
  const month = Number(match[1]);
  if (month < 1 || month > 12) return expiry;
  return new Intl.DateTimeFormat(INTL_TAG[locale], { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(Number(match[2]), month - 1, 1)),
  );
}

/**
 * A catalogue price the way the site's copy in this language writes it:
 * "$9" and "$86.40" in en, ja and ko, "$86,40" in nb, de, es, pt and it, "86,40 $" in
 * fr. EUR follows Intl ("9 €"). Whole amounts drop the cents.
 */
export function priceIn(locale: EmailLocale, cents: number, currency: string | null = 'usd'): string {
  const code = (currency || 'usd').toLowerCase();
  if (code === 'eur') return formatMoneyCents(cents, 'eur', locale === 'en' ? 'en-US' : INTL_TAG[locale]);
  if (locale === 'en') return cents % 100 === 0 ? `$${cents / 100}` : `$${formatAmountCents(cents, 'en-US')}`;
  return formatUsdCopy(cents, INTL_TAG[locale]);
}

/**
 * Stripe's minor-unit exponent per currency. Most are two-decimal; these are
 * the exceptions Stripe documents (https://docs.stripe.com/currencies#zero-decimal).
 * They matter once Adaptive Pricing hands us a local amount: 1500 JPY is
 * ¥1,500, not ¥15.
 */
const ZERO_DECIMAL = new Set([
  'bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv',
  'xaf', 'xof', 'xpf',
]);
const THREE_DECIMAL = new Set(['bhd', 'jod', 'kwd', 'omr', 'tnd']);

export function minorUnitDivisor(currency: string): number {
  const code = currency.toLowerCase();
  if (ZERO_DECIMAL.has(code)) return 1;
  if (THREE_DECIMAL.has(code)) return 1000;
  return 100;
}

/**
 * A charged amount in a language other than English. USD and EUR follow the
 * site's own copy (priceIn); any other currency (Adaptive Pricing charges in
 * the buyer's own) follows Intl for the language. English keeps formatAmount
 * in purchase-confirmation.ts, which the callers pick themselves.
 */
export function amountIn(locale: EmailLocale, amountCents: number, currency: string | null): string {
  const code = (currency || 'usd').toLowerCase();
  if (code === 'usd' || code === 'eur') return priceIn(locale, amountCents, code);
  const major = amountCents / minorUnitDivisor(code);
  try {
    return new Intl.NumberFormat(INTL_TAG[locale], { style: 'currency', currency: code.toUpperCase() }).format(major);
  } catch {
    // Unknown currency code: never fail composition over formatting.
    return `${major.toFixed(2)} ${code.toUpperCase()}`;
  }
}

/** The Free plan is translated on the pricing page in these; the paid names are not. */
const FREE_NAME: Record<EmailLocale, string> = {
  en: 'Free',
  nb: 'Gratis',
  de: 'Free',
  pt: 'Free',
  ja: 'Free',
  es: 'Gratis',
  fr: 'Gratuit',
  it: 'Free',
  ko: 'Free',
};

/** The plan name a customer sees on the pricing page in this language. Never a slug. */
export function planNameIn(locale: EmailLocale, planId: string | null | undefined): string {
  if (!planId || planId === 'free') return FREE_NAME[locale];
  return planDisplayName(planId);
}

/** Upper case for a plain-text heading. Japanese and Korean have no case and are returned as is. */
export function upperIn(locale: EmailLocale, text: string): string {
  return text.toLocaleUpperCase(INTL_TAG[locale]);
}

// ---------------------------------------------------------------------------
// Looking the language up
// ---------------------------------------------------------------------------

/**
 * The slice of the Supabase client these lookups use. Structural on purpose:
 * the dispatchers hand in their own typed clients (and their tests hand in
 * fakes), and every failure, including a fake without this table, reads as
 * English.
 */
interface LocaleRow {
  acquisition_locale?: string | null;
  deleted_at?: string | null;
  created_at?: string | null;
}

type LocaleDb = { from: (table: 'workspaces') => unknown };

interface LocaleQuery extends PromiseLike<{ data: LocaleRow[] | null; error: unknown }> {
  select: (columns: string) => LocaleQuery;
  eq: (column: string, value: string) => LocaleQuery;
  limit: (count: number) => LocaleQuery;
}

async function readRows(db: unknown, column: 'id' | 'owner_id', value: string): Promise<LocaleRow[]> {
  try {
    const query = (db as LocaleDb).from('workspaces') as LocaleQuery;
    const { data, error } = await query
      .select('acquisition_locale, deleted_at, created_at')
      .eq(column, value)
      .limit(50);
    if (error || !Array.isArray(data)) return [];
    return data;
  } catch {
    return [];
  }
}

/** The language of one workspace. English when it has none or cannot be read. Never throws. */
export async function emailLocaleForWorkspace(db: unknown, workspaceId: string | null | undefined): Promise<EmailLocale> {
  if (!workspaceId) return 'en';
  const rows = await readRows(db, 'id', workspaceId);
  return emailLocale(rows[0]?.acquisition_locale);
}

/** Pure: the language of an owner from their workspaces (oldest live one with a locale). */
export function emailLocaleFromWorkspaces(rows: ReadonlyArray<LocaleRow>): EmailLocale {
  const withLocale = rows
    .filter((row) => typeof row.acquisition_locale === 'string' && row.acquisition_locale.trim() !== '')
    .sort((a, b) => {
      // Live workspaces first, then the oldest: the one they signed up into.
      const live = Number(Boolean(a.deleted_at)) - Number(Boolean(b.deleted_at));
      if (live !== 0) return live;
      return String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));
    });
  return emailLocale(withLocale[0]?.acquisition_locale);
}

/** The language of an owner. English when unknown or unreadable. Never throws. */
export async function emailLocaleForUser(db: unknown, userId: string | null | undefined): Promise<EmailLocale> {
  if (!userId) return 'en';
  return emailLocaleFromWorkspaces(await readRows(db, 'owner_id', userId));
}

/**
 * The language for an email about one workspace, falling back to its owner's
 * other workspaces. Never throws.
 */
export async function resolveEmailLocale(
  db: unknown,
  ids: { workspaceId?: string | null; userId?: string | null },
): Promise<EmailLocale> {
  if (ids.workspaceId) {
    const rows = await readRows(db, 'id', ids.workspaceId);
    const raw = rows[0]?.acquisition_locale;
    if (typeof raw === 'string' && raw.trim() !== '') return emailLocale(raw);
  }
  return emailLocaleForUser(db, ids.userId);
}
