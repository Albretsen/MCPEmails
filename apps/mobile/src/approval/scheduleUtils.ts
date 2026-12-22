import { t, dateLocale } from '../i18n/index.ts';
// Store absolute instants, render them in the device's current time zone.
export function tomorrowAtNine(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9).toISOString();
}

export function scheduleError(value: string | null, now = Date.now()) {
  if (value === null) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) return t('Choose a valid date and time.');
  return time <= now ? t('Choose a future date and time.') : null;
}

export function formatSchedule(value: string | null) {
  if (value === null) return t('Now');
  if (scheduleError(value, -Infinity)) return t('Invalid schedule');
  return new Date(value).toLocaleString(dateLocale, {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  });
}
