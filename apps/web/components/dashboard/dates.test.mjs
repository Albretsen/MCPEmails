// ---------------------------------------------------------------------------
// Dates and ages on the dashboard, in the language on screen.
//
// Run with: npm run test:screen-dates
//
// English has to read as it did when every one of these had 'en-GB' written
// into it. The zone is Los Angeles on purpose: an allowance date read there in
// local time shows the day before it is true, which is what formatUtcDate is for.
// ---------------------------------------------------------------------------

process.env.TZ = 'America/Los_Angeles';

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTranslator } from 'next-intl';
import { APP_LOCALES } from '../../src/i18n/reading-lang.mjs';
import {
  formatAuditTimestamp,
  formatAxisDate,
  formatBarDate,
  formatCallAge,
  formatDate,
  formatLastUsed,
  formatSessionAge,
  formatUtcDate,
} from './dates.mjs';

const messagesOf = (locale) =>
  JSON.parse(readFileSync(new URL(`../../messages/${locale}/dashboard.json`, import.meta.url), 'utf8'));
const translator = (locale) => createTranslator({ locale, namespace: 'dashboard', messages: { dashboard: messagesOf(locale) } });

const NOON = '2026-05-24T21:32:00Z'; // 14:32 in Los Angeles
const RESET = '2026-10-01T00:00:00Z'; // still 30 September in Los Angeles

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ago = (ms) => new Date(Date.now() - ms).toISOString();

test('English dates are the ones the dashboard has always shown', () => {
  assert.equal(formatDate(NOON, 'en'), '24 May 2026');
  assert.equal(formatAuditTimestamp(NOON, 'en'), '24 May 2026 · 14:32');
  assert.equal(formatUtcDate(RESET, 'en'), '1 Oct 2026');
  assert.equal(formatBarDate('2026-05-24', 'en'), '24 May');
  assert.equal(formatBarDate('2026-09-01', 'en'), '1 Sep', 'Intl would say "Sept"');
  assert.equal(formatAuditTimestamp('2026-05-24T07:05:00Z', 'en'), '24 May 2026 · 00:05', 'midnight is 00, never 24');
});

test('Chinese dates have Chinese order and units', () => {
  assert.equal(formatDate(NOON, 'zh'), '2026年5月24日');
  assert.equal(formatAuditTimestamp(NOON, 'zh'), '2026年5月24日 · 14:32');
  assert.equal(formatUtcDate(RESET, 'zh'), '2026年10月1日');
  assert.equal(formatBarDate('2026-09-01', 'zh'), '9月1日');
});

test('an allowance date is the UTC day, any other date the viewer\'s own', () => {
  for (const locale of APP_LOCALES) {
    assert.match(formatUtcDate(RESET, locale), /(^|\D)1(\D|$)/, locale);
    assert.match(formatDate(RESET, locale), /(^|\D)30(\D|$)/, locale);
    // The bar chart names a UTC day too, and must not slip back one.
    assert.match(formatBarDate('2026-12-01', locale), /(^|\D)1(\D|$)/, locale);
  }
});

test('no language but English shows an English month', () => {
  for (const locale of APP_LOCALES.filter((l) => l !== 'en')) {
    for (const text of [formatDate('2026-12-24T20:00:00Z', locale), formatBarDate('2026-12-24', locale)]) {
      assert.match(text, /24/, `${locale}: ${text}`);
      assert.doesNotMatch(text, /\bDec\b/, `${locale}: ${text}`);
    }
  }
});

test('a date under a bar takes two short lines at most, in every language', () => {
  assert.equal(formatAxisDate('2026-12-24', 'en'), '24 Dec');
  assert.equal(formatAxisDate('', 'zh'), '');
  for (const locale of APP_LOCALES.filter((l) => l !== 'en')) {
    const label = formatAxisDate('2026-12-01', locale);
    assert.deepEqual(label.match(/\d+/g).map(Number).sort((a, b) => a - b), [1, 12], `${locale}: the UTC day and the month, ${label}`);
    const lines = label.split('\u200b').map((line) => line.trim()).filter(Boolean);
    assert.ok(lines.length <= 2 && lines.every((line) => line.length <= 3), `${locale}: ${JSON.stringify(lines)}`);
  }
});

test('a missing or broken date is a dash, in every language', () => {
  for (const format of [formatDate, formatUtcDate, formatAuditTimestamp]) {
    assert.equal(format(null, 'en'), '–');
    assert.equal(format(undefined, 'zh'), '–');
    assert.equal(format('not a date', 'zh'), '–');
  }
  assert.equal(formatBarDate('', 'zh'), '');
  assert.equal(formatSessionAge('not a date', translator('en'), 'en'), '–');
});

test('English ages of recent calls are the ones the server used to send', () => {
  const t = translator('en');
  assert.equal(formatCallAge(ago(5_000), t), 'just now');
  assert.equal(formatCallAge(ago(-3_000), t), 'just now', 'a server clock slightly ahead');
  assert.equal(formatCallAge(ago(MINUTE), t), '1m ago');
  assert.equal(formatCallAge(ago(59 * MINUTE + 30_000), t), '59m ago');
  assert.equal(formatCallAge(ago(HOUR), t), '1h ago');
  assert.equal(formatCallAge(ago(23 * HOUR), t), '23h ago');
  assert.equal(formatCallAge(ago(DAY), t), 'yesterday');
  assert.equal(formatCallAge(ago(2 * DAY), t), '2d ago');
  assert.equal(formatCallAge(ago(90 * DAY), t), '90d ago', 'never a date: the list holds the latest few');
});

test('"last used" and "last active" turn into a date when they are old', () => {
  const t = translator('en');
  assert.equal(formatLastUsed(null, t, 'en'), 'Never');
  assert.equal(formatLastUsed(ago(5_000), t, 'en'), 'Just now');
  assert.equal(formatLastUsed(ago(5 * MINUTE), t, 'en'), '5m ago');
  assert.equal(formatLastUsed(ago(DAY), t, 'en'), 'Yesterday');
  assert.equal(formatLastUsed(ago(29 * DAY), t, 'en'), '29d ago');
  assert.equal(formatLastUsed(ago(31 * DAY), t, 'en'), formatDate(ago(31 * DAY), 'en'));
  assert.equal(formatSessionAge(ago(5_000), t, 'en'), 'Just now');
  assert.equal(formatSessionAge(ago(DAY), t, 'en'), '1d ago');
  assert.equal(formatSessionAge(ago(6 * DAY), t, 'en'), '6d ago');
  assert.equal(formatSessionAge(ago(8 * DAY), t, 'en'), formatDate(ago(8 * DAY), 'en'));
});

test('Chinese ages are Chinese', () => {
  const t = translator('zh');
  assert.equal(formatCallAge(ago(5 * MINUTE), t), '5 分钟前');
  assert.equal(formatCallAge(ago(3 * HOUR), t), '3 小时前');
  assert.equal(formatCallAge(ago(4 * DAY), t), '4 天前');
  assert.match(formatLastUsed(ago(400 * DAY), t, 'zh'), /^\d{4}年\d{1,2}月\d{1,2}日$/);
  assert.match(formatSessionAge(ago(400 * DAY), t, 'zh'), /^\d{4}年\d{1,2}月\d{1,2}日$/);
});
