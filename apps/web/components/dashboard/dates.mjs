/**
 * Dates and ages on the dashboard, in the language on screen.
 *
 * Each takes `locale` from next-intl's useLocale(). English reads exactly as it
 * did when these were written with a fixed 'en-GB'; every other language gets
 * its own order, month names and separators from Intl.
 */

import { intlLocale } from '../../src/i18n/intl-locale.mjs';

const SHORT_DATE = { day: 'numeric', month: 'short', year: 'numeric' };

/** A Date for a value that is one, or null. */
function parsed(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Formats a UTC ISO timestamp as a short absolute date, e.g. "24 May 2026".
 * Returns "–" for null/undefined values (e.g. last_used_at before first use).
 */
export function formatDate(iso, locale) {
  const d = parsed(iso);
  return d ? d.toLocaleDateString(intlLocale(locale, 'en-GB'), SHORT_DATE) : '–';
}

/**
 * The same short absolute date as formatDate, but read in UTC.
 *
 * Every boundary of the action allowance is a UTC instant: the counting window
 * ends at UTC month start, and the grace period ends three days after the
 * workspace row was created. formatDate renders in the viewer's own zone, which
 * anywhere west of Greenwich turns a reset at 2026-10-01T00:00:00Z into
 * "30 Sep", a day before it is true, on the one surface whose whole job is to
 * say when the customer gets their actions back. Only allowance dates use this;
 * every other date on the dashboard is an event that happened at a local moment.
 */
export function formatUtcDate(iso, locale) {
  const d = parsed(iso);
  return d ? d.toLocaleDateString(intlLocale(locale, 'en-GB'), { ...SHORT_DATE, timeZone: 'UTC' }) : '–';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Formats a YYYY-MM-DD date string as "D Mon", e.g. "24 May", "1 Jun".
 * Used for bar chart tooltips and stat card sub-labels; formatAxisDate writes the
 * labels under the bars. English keeps its own month list, because Intl writes
 * September as "Sept".
 */
export function formatBarDate(dateStr, locale) {
  if (!dateStr) return '';
  const tag = intlLocale(locale);
  if (!tag) {
    const [, month, day] = dateStr.split('-');
    return `${parseInt(day, 10)} ${MONTHS[parseInt(month, 10) - 1]}`;
  }
  // The string names a UTC day, so it is written out in UTC too.
  return new Date(`${dateStr}T00:00:00Z`).toLocaleDateString(tag, { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/**
 * The same day for under a bar, in figures: "12/24", "24.12.". A bar on a phone
 * is some 20 pixels wide, where "12月24日" stacks into four lines. The zero-width
 * space lets day and month take a line each there. English keeps "24 Dec".
 */
export function formatAxisDate(dateStr, locale) {
  const tag = intlLocale(locale);
  if (!dateStr || !tag) return formatBarDate(dateStr, locale);
  return new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'numeric', timeZone: 'UTC' })
    .formatToParts(new Date(`${dateStr}T00:00:00Z`))
    .map(({ type, value }) => (type === 'literal' ? `${value}\u200b` : value))
    .join('');
}

/**
 * Formats an ISO timestamp as a compact absolute datetime.
 * e.g. "24 May 2026 · 14:32"
 */
export function formatAuditTimestamp(iso, locale) {
  const d = parsed(iso);
  if (!d) return '–';
  const time = d.toLocaleTimeString(intlLocale(locale, 'en-GB'), {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return `${formatDate(iso, locale)} · ${time}`;
}

/** How long ago, in the largest whole unit. `now` is under a minute. */
function ageOf(iso) {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return { unit: 'now', n: 0 };
  if (minutes < 60) return { unit: 'minutes', n: minutes };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { unit: 'hours', n: hours };
  return { unit: 'days', n: Math.floor(hours / 24) };
}

/**
 * Formats last_used_at as a relative time when recent, falling back to
 * absolute date for older entries. Returns "Never" when null.
 */
export function formatLastUsed(iso, t, locale) {
  if (!iso) return t('apiKeys.never');
  const { unit, n } = ageOf(iso);
  if (unit === 'now') return t('apiKeys.justNow');
  if (unit === 'minutes') return t('apiKeys.minutesAgo', { n });
  if (unit === 'hours') return t('apiKeys.hoursAgo', { n });
  if (n === 1) return t('apiKeys.yesterday');
  if (n < 30) return t('apiKeys.daysAgo', { n });
  return formatDate(iso, locale);
}

/**
 * Formats an ISO timestamp as a compact relative label for "last active" display.
 * Falls back to an absolute date string for timestamps older than 7 days.
 */
export function formatSessionAge(iso, t, locale) {
  if (!parsed(iso)) return '–';
  const { unit, n } = ageOf(iso);
  if (unit === 'now') return t('security.justNow');
  if (unit === 'minutes') return t('security.minutesAgo', { n });
  if (unit === 'hours') return t('security.hoursAgo', { n });
  if (n < 7) return t('security.daysAgo', { n });
  return formatDate(iso, locale);
}

/**
 * How long ago a tool call ran, for the Overview's list of recent calls: always
 * relative, because the list holds only the latest few.
 */
export function formatCallAge(iso, t) {
  const { unit, n } = ageOf(iso);
  if (unit === 'now') return t('overview.justNow');
  if (unit === 'minutes') return t('apiKeys.minutesAgo', { n });
  if (unit === 'hours') return t('apiKeys.hoursAgo', { n });
  return n === 1 ? t('overview.yesterday') : t('apiKeys.daysAgo', { n });
}
