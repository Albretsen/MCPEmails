// ---------------------------------------------------------------------------
// The language given to Intl for dates and joined lists.
//
// Run with: npm run test:screen-dates
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { intlLocale, joinList } from './intl-locale.mjs';
import { APP_LOCALES } from './reading-lang.mjs';

test('English keeps the format it always had, every other language gets its own tag', () => {
  assert.equal(intlLocale('en', 'en-GB'), 'en-GB');
  assert.equal(intlLocale('en', 'en-US'), 'en-US');
  // undefined is Intl's word for "the browser's own format".
  assert.equal(intlLocale('en'), undefined);
  assert.equal(intlLocale(undefined, 'en-GB'), 'en-GB');
  for (const locale of APP_LOCALES.filter((l) => l !== 'en')) {
    const tag = intlLocale(locale, 'en-GB');
    assert.equal(tag.split('-')[0], locale, `${locale} -> ${tag}`);
    assert.deepEqual(Intl.DateTimeFormat.supportedLocalesOf([tag]), [tag], `Intl knows ${tag}`);
  }
});

test('a list is joined the way the language joins one', () => {
  assert.equal(joinList(['From'], 'en'), 'From');
  assert.equal(joinList(['From', 'Subject'], 'en'), 'From and Subject');
  assert.equal(joinList(['From', 'To', 'Subject'], 'en'), 'From, To and Subject', 'no comma before "and"');
  assert.equal(joinList(['发件人', '收件人', '主题'], 'zh'), '发件人、收件人和主题');
  assert.equal(joinList(['Fra', 'Til', 'Emne'], 'nb'), 'Fra, Til og Emne');
  assert.equal(joinList([], 'zh'), '');
});
