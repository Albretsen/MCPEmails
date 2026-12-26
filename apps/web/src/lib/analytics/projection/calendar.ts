/**
 * Oslo calendar days and months for the projection board.
 *
 * The board is read in Oslo, so a sale at 23:30 UTC on the 31st belongs to the
 * next month here. Days are `YYYY-MM-DD`, months are `YYYY-MM`, instants are
 * Unix seconds.
 */

const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Oslo', year: 'numeric', month: '2-digit', day: '2-digit',
});

export const DAY = 86_400;

export function osloDay(unixSeconds: number): string {
  return DAY_FORMAT.format(new Date(unixSeconds * 1000));
}

export function osloMonth(unixSeconds: number): string {
  return osloDay(unixSeconds).slice(0, 7);
}

/** 00:00 in Oslo on `day`. Oslo is one or two hours ahead of UTC. */
export function dayStart(day: string): number {
  const utcMidnight = Date.parse(`${day}T00:00:00Z`) / 1000;
  return osloDay(utcMidnight - 7_200) === day ? utcMidnight - 7_200 : utcMidnight - 3_600;
}

export function monthStart(month: string): number {
  return dayStart(`${month}-01`);
}

export function addMonths(month: string, count: number): string {
  const [year, number] = month.split('-').map(Number);
  const index = year * 12 + (number - 1) + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

/** Whole months from `from` to `to`. */
export function monthsBetween(from: string, to: string): number {
  const [y1, m1] = from.split('-').map(Number);
  const [y2, m2] = to.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

export function daysIn(month: string): number {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
}

/** 0 for January. */
export function calendarMonth(month: string): number {
  return Number(month.slice(5)) - 1;
}

/** Next calendar day. */
export function nextDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + DAY * 1000).toISOString().slice(0, 10);
}

/**
 * When a subscription started at `unixSeconds` renews for the nth time, the way
 * Stripe counts: same UTC day and time each month, or the month's last day.
 */
export function renewalAt(unixSeconds: number, months: number): number {
  const start = new Date(unixSeconds * 1000);
  const first = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(start.getUTCDate(), last));
  first.setUTCHours(start.getUTCHours(), start.getUTCMinutes(), start.getUTCSeconds());
  return first.getTime() / 1000;
}
