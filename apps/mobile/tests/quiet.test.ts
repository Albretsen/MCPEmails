import assert from 'node:assert/strict';
import test from 'node:test';
import { commonHours, elsewhere, hoursText, night, noHours, phoneZone, wallTime, type Hours } from '../src/settings/quiet.ts';

const oslo: Hours = { quietStart: 1320, quietEnd: 420, quietTimezone: 'Europe/Oslo' };
const winter = new Date('2026-01-15T12:00:00Z');
const summer = new Date('2026-07-15T12:00:00Z');

test('inboxes with the same hours have one switch, others keep their own', () => {
  assert.equal(commonHours([oslo]), oslo);
  assert.equal(commonHours([oslo, { ...oslo }]), oslo);
  assert.equal(commonHours([noHours, noHours]), noHours);
  assert.equal(commonHours([oslo, { ...oslo, quietEnd: 480 }]), undefined);
  assert.equal(commonHours([oslo, noHours]), undefined);
  assert.equal(commonHours([]), undefined);
});

test('two names for the same clock are the same hours, another clock is not', () => {
  assert.equal(commonHours([oslo, { ...oslo, quietTimezone: 'Europe/Berlin' }]), oslo);
  assert.equal(commonHours([oslo, { ...oslo, quietTimezone: 'America/New_York' }]), undefined);
  assert.equal(commonHours([oslo, { ...oslo, quietTimezone: 'Not/AZone' }]), undefined);
});

test('a place is named only when its clock differs from the phone’s', () => {
  assert.equal(elsewhere(oslo, winter, 'Europe/Oslo'), undefined);
  assert.equal(elsewhere(oslo, winter, 'Europe/Berlin'), undefined);
  assert.equal(elsewhere(oslo, winter, 'America/New_York'), 'Oslo');
  assert.equal(elsewhere({ ...oslo, quietTimezone: 'America/New_York' }, winter, 'Europe/Oslo'), 'New York');
  assert.equal(elsewhere({ ...oslo, quietTimezone: 'America/Argentina/Buenos_Aires' }, winter, 'Europe/Oslo'), 'Buenos Aires');
  assert.equal(elsewhere(noHours, winter, 'Europe/Oslo'), undefined);
  // The clocks agree only for a part of the year.
  assert.equal(elsewhere({ ...oslo, quietTimezone: 'Africa/Lagos' }, winter, 'Europe/Oslo'), undefined);
  assert.equal(elsewhere({ ...oslo, quietTimezone: 'Africa/Lagos' }, summer, 'Europe/Oslo'), 'Lagos');
});

test('hours read as people write them, and a night starts with something sensible', () => {
  assert.equal(hoursText(noHours), 'Off');
  assert.match(hoursText(oslo), /^(22:00–07:00|10:00\sPM–0?7:00\sAM)$/u);
  assert.deepEqual([wallTime(1320).getHours(), wallTime(425).getHours(), wallTime(425).getMinutes()], [22, 7, 5]);
  assert.deepEqual(night(), { quietStart: 1320, quietEnd: 420, quietTimezone: phoneZone() });
});
