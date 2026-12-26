import { dateLocale, t } from './index.ts';

type Time = string | number | Date;

/** `day24`: the phone's own switch for 24 hours. Asked for only where a clock of this region is another one. */
export function hours(tag: string, day24?: boolean): Intl.DateTimeFormatOptions {
  const usual = { hour: 'numeric', minute: '2-digit' } as const;
  const same = day24 === undefined || day24 === new Date(2026, 0, 1, 13).toLocaleTimeString(tag, usual).includes('13');
  return same ? usual : { ...usual, hourCycle: day24 ? 'h23' : 'h12' };
}
// Unknown in a test, and in a build from before the phone was asked.
const phone = typeof navigator !== 'undefined' && navigator.product === 'ReactNative'
  ? (require('expo') as typeof import('expo')).requireOptionalNativeModule<{ hour24: boolean }>('Phone') : null;
const time = hours(dateLocale, phone?.hour24);

export const clock = (at: Time) => new Date(at).toLocaleTimeString(dateLocale, time);
/** With `clock`, what the buttons that open Android's date and time pickers say. */
export const shortDate = (at: Time) => new Date(at).toLocaleDateString(dateLocale, { dateStyle: 'medium' });
export const startOfDay = (at: Time) => new Date(at).setHours(0, 0, 0, 0);

/** `day` is the start of one. */
export function dayName(day: number, now = new Date()) {
  const midnight = new Date(now);
  const date = midnight.getDate();
  if (day === midnight.setHours(0, 0, 0, 0)) return t('Today');
  if (day === midnight.setDate(date - 1)) return t('Yesterday');
  if (day === midnight.setDate(midnight.getDate() + 2)) return t('Tomorrow');
  return new Date(day).toLocaleDateString(dateLocale, {
    weekday: 'short', month: 'short', day: 'numeric',
    year: new Date(day).getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

export const moment = (at: Time, now = new Date()) => dayName(startOfDay(at), now) + ', ' + clock(at);

/** The time today, and the day before that. For a list without a heading for each day. */
export const recent = (at: Time, now = new Date()) => startOfDay(at) === startOfDay(now) ? clock(at) : dayName(startOfDay(at), now);

export const fullTime = (at: Time) => new Date(at).toLocaleString(dateLocale, {
  day: 'numeric', month: 'short', year: 'numeric', ...time, timeZoneName: 'short',
});

const minute = 60_000;
/** How long a request still waits. `soon`: it is worth a color. Used wherever a request is shown. */
export function expiry(at: Time, now = Date.now()): { text: string; soon: boolean; over: boolean } {
  const left = new Date(at).getTime() - now;
  if (left <= 0) return { text: t('Expired'), soon: true, over: true };
  const soon = left <= 60 * minute;
  // Rounded down: never promises more time than there is.
  const hours = Math.floor(left / (60 * minute));
  const days = Math.floor(hours / 24);
  const text = left < minute ? t('Expires in less than a minute')
    : hours < 1 ? t('Expires in {count} min', { count: Math.floor(left / minute) })
      : days < 1 ? t('Expires in {count} h', { count: hours })
        : days === 1 ? t('Expires in 1 day') : t('Expires in {count} days', { count: days });
  return { text, soon, over: false };
}
