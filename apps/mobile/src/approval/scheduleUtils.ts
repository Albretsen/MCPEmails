import { clock, moment } from '../i18n/dates.ts';
import { t, dateLocale } from '../i18n/index.ts';
// Store absolute instants, render them in the device's current time zone.
export function tomorrowAtNine(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9).toISOString();
}

export function scheduleError(value: string | null, now = Date.now()) {
  if (value === null) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== value) return t('Choose a different date or time.');
  return time <= now ? t('Choose a time at least one minute from now.') : null;
}

export function formatSchedule(value: string | null, now?: Date) {
  if (value === null) return t('Now');
  if (scheduleError(value, -Infinity)) return t('Unknown time');
  return moment(value, now);
}

const minute = 60_000;
/** Times somebody is likely to want, seen from `now`, the soonest first. By the clock on the wall, so summer time moves none of them. */
export function quickTimes(now = new Date()) {
  const at = (days: number, hour: number) => +new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour);
  const hour = Math.ceil((+now + 60 * minute) / (5 * minute)) * 5 * minute;
  const weekday = now.getDay();
  const monday = new Date(at(8 - weekday, 8)).toLocaleDateString(dateLocale, { weekday: 'long' });
  return [
    { id: 'hour', day: t('In 1 hour'), time: hour },
    { id: 'today', day: t('Today'), time: at(0, 8) },
    { id: 'evening', day: t('This evening'), time: at(0, 19) },
    { id: 'tomorrow', day: t('Tomorrow'), time: at(1, 8) },
    { id: 'monday', day: monday[0].toLocaleUpperCase() + monday.slice(1), time: at(8 - weekday, 8) },
  ].filter(({ id, time }) => id === 'hour' ||
    // Less than that after "In 1 hour" is the same choice twice.
    time >= hour + 45 * minute &&
    // On a Sunday that is tomorrow. On a Monday nobody would know which one.
    !(id === 'monday' && weekday < 2)).map(({ id, day, time }) => ({ id, label: day + ', ' + clock(time), at: new Date(time).toISOString() }));
}
