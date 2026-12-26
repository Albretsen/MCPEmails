import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { clock } from '../src/i18n/dates.ts';
import { formatSchedule, quickTimes, scheduleError } from '../src/approval/scheduleUtils.ts';

/** The choices at one time on a clock in one place, with what that clock shows when they come. */
function at(zone: string, ...now: [number, number, number, number, number]) {
  process.env.TZ = zone;
  const [year, month, ...rest] = now;
  const start = new Date(year, month - 1, ...rest);
  const times = quickTimes(start);
  // Never two that are the same or nearly, never one that has passed, always in order.
  times.reduce((last, time) => {
    assert.ok(Date.parse(time.at) - last >= 45 * 60_000, zone + ' ' + now + ' ' + time.label);
    assert.equal(scheduleError(time.at, +start), null);
    return Date.parse(time.at);
  }, +start);
  assert.equal(new Set(times.map(({ label }) => label)).size, times.length);
  return times.map(({ id, at }) => {
    const date = new Date(at);
    return `${id} ${date.getMonth() + 1}/${date.getDate()} ${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
  });
}

test('the choices are the times somebody is likely to want', () => {
  // A Tuesday.
  assert.deepEqual(at('Europe/Oslo', 2026, 12, 29, 14, 7), ['hour 12/29 15:10', 'evening 12/29 19:00', 'tomorrow 12/30 8:00', 'monday 1/4 8:00']);
  assert.deepEqual(at('Europe/Oslo', 2026, 12, 29, 14, 0)[0], 'hour 12/29 15:00');
  // Too close to an hour from now, or over.
  assert.deepEqual(at('Europe/Oslo', 2026, 12, 29, 17, 30), ['hour 12/29 18:30', 'tomorrow 12/30 8:00', 'monday 1/4 8:00']);
  assert.deepEqual(at('Europe/Oslo', 2026, 12, 29, 20, 0), ['hour 12/29 21:00', 'tomorrow 12/30 8:00', 'monday 1/4 8:00']);
});

test('around midnight every choice says the right day', () => {
  // New Year's Eve, a Thursday.
  assert.deepEqual(at('Europe/Oslo', 2026, 12, 31, 23, 30), ['hour 1/1 0:30', 'tomorrow 1/1 8:00', 'monday 1/4 8:00']);
  assert.deepEqual(at('Europe/Oslo', 2027, 1, 1, 0, 30), ['hour 1/1 1:30', 'today 1/1 8:00', 'evening 1/1 19:00', 'tomorrow 1/2 8:00', 'monday 1/4 8:00']);
  assert.deepEqual(at('Europe/Oslo', 2027, 1, 1, 6, 40)[1], 'evening 1/1 19:00');
  process.env.TZ = 'Europe/Oslo';
  const [hour, today] = quickTimes(new Date(2027, 0, 1, 0, 30));
  assert.equal(hour.label, 'In 1 hour, ' + clock(hour.at));
  assert.equal(today.label, 'Today, ' + clock(today.at));
});

test('Monday is offered only when it is neither today nor tomorrow', () => {
  const days = [27, 28, 29, 30, 31].map(day => at('Europe/Oslo', 2026, 12, day, 9, 0).some(time => time.startsWith('monday')));
  // Sunday, Monday, Tuesday, Wednesday, Thursday.
  assert.deepEqual(days, [false, false, true, true, true]);
  assert.deepEqual(at('Europe/Oslo', 2027, 1, 2, 12, 0).slice(-2), ['tomorrow 1/3 8:00', 'monday 1/4 8:00']);
  assert.match(quickTimes(new Date(2027, 0, 2, 12)).at(-1)!.label, /^Monday, /);
});

test('a change to or from summer time moves no choice on the clock', () => {
  // The clock goes from 02:00 to 03:00 on March 29, and from 03:00 to 02:00 on October 25.
  assert.deepEqual(at('Europe/Oslo', 2026, 3, 28, 12, 0), ['hour 3/28 13:00', 'evening 3/28 19:00', 'tomorrow 3/29 8:00', 'monday 3/30 8:00']);
  assert.equal(new Date(quickTimes(new Date(2026, 2, 28, 12))[2].at).toISOString(), '2026-03-29T06:00:00.000Z');
  assert.deepEqual(at('Europe/Oslo', 2026, 3, 29, 1, 30).slice(0, 2), ['hour 3/29 3:30', 'today 3/29 8:00']);
  assert.deepEqual(at('Europe/Oslo', 2026, 10, 24, 12, 0).slice(2), ['tomorrow 10/25 8:00', 'monday 10/26 8:00']);
  assert.equal(new Date(quickTimes(new Date(2026, 9, 24, 12))[2].at).toISOString(), '2026-10-25T07:00:00.000Z');
  // Elsewhere: a half hour, the other half of the world, and a zone without summer time.
  assert.equal(at('Asia/Kathmandu', 2026, 12, 29, 14, 7)[0], 'hour 12/29 15:10');
  assert.deepEqual(at('Australia/Sydney', 2026, 10, 3, 12, 0).slice(2), ['tomorrow 10/4 8:00', 'monday 10/5 8:00']);
  assert.deepEqual(at('America/Phoenix', 2026, 12, 29, 14, 7).slice(1), ['evening 12/29 19:00', 'tomorrow 12/30 8:00', 'monday 1/4 8:00']);
});

test('a chosen time is written like every other time, and never with a zone', () => {
  process.env.TZ = 'Europe/Oslo';
  const now = new Date(2026, 11, 29, 12);
  const iso = (...date: [number, number, number, number]) => new Date(...date).toISOString();
  const time = clock(new Date(2026, 11, 29, 8));
  assert.equal(formatSchedule(iso(2026, 11, 30, 8), now), 'Tomorrow, ' + time);
  assert.equal(formatSchedule(iso(2026, 11, 31, 8), now), 'Thu, Dec 31, ' + time);
  assert.equal(formatSchedule(iso(2027, 0, 4, 8), now), 'Mon, Jan 4, 2027, ' + time);
  const source = readFileSync('src/approval/Schedule.tsx', 'utf8');
  assert.doesNotMatch(source, /timeZone/);
  // As far ahead as the server takes a new time, and never before the one that is there.
  assert.match(source, /minimumDate: new Date\(today\), maximumDate: new Date\(Math\.max\(today \+ 365 \* day - 1, \+date\)\)/);
  // A time that is turned to one of the choices stays in the hand: the wheels don't go away.
  assert.match(source, /function change\(_: unknown, at: Date\) \{\s+setPicked\(true\);/);
});
