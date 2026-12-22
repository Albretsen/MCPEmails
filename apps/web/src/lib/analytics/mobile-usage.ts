/**
 * When the first public build (0.1.0, build 11) went live in both stores.
 * App sessions from before this are testers and store reviewers.
 */
export const MOBILE_RELEASED_AT = '2026-12-22T20:15:00Z';

const OSLO = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Oslo',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/** `23 Dec, 08:14` in the owner's time zone. */
export function osloTime(when: string): string {
  return OSLO.format(new Date(when));
}
