import { clock } from '../i18n/dates.ts';
import { t } from '../i18n/index.ts';
import type { NotificationPreferences } from './contract.ts';

/** When an inbox stays quiet, on the phone and in browsers. Minutes after midnight in a time zone, or none of the three. */
export type Hours = Pick<NotificationPreferences, 'quietStart' | 'quietEnd' | 'quietTimezone'>;

export const noHours: Hours = { quietStart: null, quietEnd: null, quietTimezone: null };
export const phoneZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
/** What turning quiet hours on starts with. */
export const night = (): Hours => ({ quietStart: 1320, quietEnd: 420, quietTimezone: phoneZone() });

/** A time of day as a date. In January, so that no clock changes that night. */
export const wallTime = (minutes: number) => new Date(2026, 0, 15, Math.floor(minutes / 60), minutes % 60);

export const hoursText = ({ quietStart, quietEnd }: Hours) => quietStart === null || quietEnd === null ? t('Off')
  : clock(wallTime(quietStart)) + '–' + clock(wallTime(quietEnd));

/** The hours these inboxes have together. Undefined when they differ. */
export function commonHours(list: readonly Hours[]): Hours | undefined {
  const [first, ...rest] = list;
  return first && rest.every(hours => hours.quietStart === first.quietStart && hours.quietEnd === first.quietEnd &&
    (hours.quietStart === null || sameClock(hours.quietTimezone, first.quietTimezone))) ? first : undefined;
}

function read(zone: string, now: Date) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', hour: 'numeric', minute: 'numeric' }).format(now);
}
/** Oslo and Berlin are two names for one clock. */
function sameClock(a: string | null, b: string | null, now = new Date()) {
  if (a === b || !a || !b) return a === b;
  try { return read(a, now) === read(b, now); } catch { return false; }
}

/** Where the hours were set, when it is another time there than on this phone. */
export function elsewhere({ quietTimezone: zone }: Hours, now = new Date(), here = phoneZone()) {
  if (!zone || sameClock(zone, here, now)) return undefined;
  return zone.slice(zone.lastIndexOf('/') + 1).replaceAll('_', ' ');
}
