import { dateLocale, t } from './index.ts';

type Time = string | number | Date;

export const clock = (at: Time) => new Date(at).toLocaleTimeString(dateLocale, { hour: 'numeric', minute: '2-digit' });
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

export const fullTime = (at: Time) => new Date(at).toLocaleString(dateLocale, {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
