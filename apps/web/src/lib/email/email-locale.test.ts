/**
 * The language of a customer email: which one is picked, and how dates,
 * prices and plan names are written in it.
 *
 * Run:
 *   node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs \
 *     src/lib/email/email-locale.test.ts
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EMAIL_LOCALES,
  amountIn,
  dayMonthIn,
  emailLocale,
  emailLocaleForUser,
  emailLocaleForWorkspace,
  emailLocaleFromWorkspaces,
  expiryMonthIn,
  longDateIn,
  planNameIn,
  priceIn,
  resolveEmailLocale,
} from '@/lib/email/email-locale';

/** A stand-in for the one query these lookups make: workspaces by id or owner. */
function fakeDb(rows: Array<Record<string, unknown>>, options: { fail?: boolean; throws?: boolean } = {}) {
  const calls: Array<{ column: string; value: string }> = [];
  const db = {
    from(table: string) {
      assert.equal(table, 'workspaces');
      if (options.throws) throw new Error('boom');
      let column = '';
      let value = '';
      const query = {
        select: () => query,
        eq: (c: string, v: string) => {
          column = c;
          value = v;
          calls.push({ column: c, value: v });
          return query;
        },
        limit: () => query,
        then: (resolve: (result: { data: unknown; error: unknown }) => unknown) =>
          Promise.resolve(
            options.fail
              ? { data: null, error: { message: 'down' } }
              : { data: rows.filter((r) => r[column] === value), error: null },
          ).then(resolve),
      };
      return query;
    },
  };
  return { db, calls };
}

test('every site locale has email copy, Simplified Chinese included', () => {
  assert.deepEqual([...EMAIL_LOCALES].sort(), ['de', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'nb', 'pt', 'zh']);
});

test('a stored locale maps to a language with copy; anything else is English', () => {
  for (const locale of EMAIL_LOCALES) assert.equal(emailLocale(locale), locale);
  assert.equal(emailLocale('fr-CA'), 'fr');
  assert.equal(emailLocale('pt_BR'), 'pt');
  assert.equal(emailLocale(' DE '), 'de');
  assert.equal(emailLocale('ja-JP'), 'ja');
  assert.equal(emailLocale('it-IT'), 'it');
  assert.equal(emailLocale('IT_ch'), 'it');
  assert.equal(emailLocale('ko-KR'), 'ko');
  assert.equal(emailLocale('KO'), 'ko');
  // Norwegian in any spelling is Bokmal copy.
  assert.equal(emailLocale('no'), 'nb');
  assert.equal(emailLocale('nn-NO'), 'nb');
  // Chinese in any spelling is the Simplified Chinese copy.
  assert.equal(emailLocale('zh'), 'zh');
  assert.equal(emailLocale('zh-CN'), 'zh');
  assert.equal(emailLocale('ZH_hans'), 'zh');
  for (const junk of ['sv', '', '   ', 'xx-YY', null, undefined, 42, {}, 'english']) {
    assert.equal(emailLocale(junk), 'en', `${String(junk)} must fall back to English`);
  }
});

test('an owner: the oldest live workspace that has a locale decides', () => {
  assert.equal(emailLocaleFromWorkspaces([]), 'en');
  assert.equal(emailLocaleFromWorkspaces([{ acquisition_locale: null }]), 'en');
  assert.equal(
    emailLocaleFromWorkspaces([
      { acquisition_locale: 'fr', created_at: '2026-05-01T00:00:00Z' },
      { acquisition_locale: 'de', created_at: '2026-03-01T00:00:00Z' },
    ]),
    'de',
  );
  // A deleted workspace only counts when no live one has a locale.
  assert.equal(
    emailLocaleFromWorkspaces([
      { acquisition_locale: 'de', created_at: '2026-01-01T00:00:00Z', deleted_at: '2026-02-01T00:00:00Z' },
      { acquisition_locale: 'es', created_at: '2026-03-01T00:00:00Z', deleted_at: null },
    ]),
    'es',
  );
  assert.equal(
    emailLocaleFromWorkspaces([
      { acquisition_locale: 'ja', created_at: '2026-01-01T00:00:00Z', deleted_at: '2026-02-01T00:00:00Z' },
    ]),
    'ja',
  );
  // A workspace without a locale is skipped, not read as English.
  assert.equal(
    emailLocaleFromWorkspaces([
      { acquisition_locale: '', created_at: '2026-01-01T00:00:00Z' },
      { acquisition_locale: 'nb', created_at: '2026-06-01T00:00:00Z' },
    ]),
    'nb',
  );
});

test('the lookups read workspaces.acquisition_locale by workspace and by owner', async () => {
  const rows = [
    { id: 'ws-1', owner_id: 'user-1', acquisition_locale: 'de', created_at: '2026-01-01T00:00:00Z', deleted_at: null },
    { id: 'ws-2', owner_id: 'user-1', acquisition_locale: null, created_at: '2026-02-01T00:00:00Z', deleted_at: null },
    { id: 'ws-3', owner_id: 'user-2', acquisition_locale: 'pt-BR', created_at: '2026-02-01T00:00:00Z', deleted_at: null },
  ];
  const { db, calls } = fakeDb(rows);

  assert.equal(await emailLocaleForWorkspace(db, 'ws-1'), 'de');
  assert.equal(await emailLocaleForWorkspace(db, 'ws-2'), 'en');
  assert.equal(await emailLocaleForWorkspace(db, 'missing'), 'en');
  assert.equal(await emailLocaleForWorkspace(db, null), 'en');
  assert.equal(await emailLocaleForUser(db, 'user-2'), 'pt');
  assert.equal(await emailLocaleForUser(db, null), 'en');

  // The workspace the email is about wins; without a locale there, the owner's others do.
  assert.equal(await resolveEmailLocale(db, { workspaceId: 'ws-3', userId: 'user-1' }), 'pt');
  assert.equal(await resolveEmailLocale(db, { workspaceId: 'ws-2', userId: 'user-1' }), 'de');
  assert.equal(await resolveEmailLocale(db, { workspaceId: null, userId: 'user-1' }), 'de');
  assert.equal(await resolveEmailLocale(db, {}), 'en');
  assert.ok(calls.some((c) => c.column === 'id' && c.value === 'ws-3'));
  assert.ok(calls.some((c) => c.column === 'owner_id' && c.value === 'user-1'));
});

test('a failed or impossible read is English, never an exception', async () => {
  const rows = [{ id: 'ws-1', owner_id: 'user-1', acquisition_locale: 'de' }];
  for (const options of [{ fail: true }, { throws: true }]) {
    const { db } = fakeDb(rows, options);
    assert.equal(await emailLocaleForWorkspace(db, 'ws-1'), 'en');
    assert.equal(await emailLocaleForUser(db, 'user-1'), 'en');
    assert.equal(await resolveEmailLocale(db, { workspaceId: 'ws-1', userId: 'user-1' }), 'en');
  }
  // A client with no query builder at all (a test double for another table).
  assert.equal(await resolveEmailLocale({}, { workspaceId: 'ws-1', userId: 'user-1' }), 'en');
  assert.equal(await resolveEmailLocale(null, { workspaceId: 'ws-1' }), 'en');
});

test('dates are written the way each language writes them', () => {
  const eighth = '2026-12-08T00:00:00.000Z';
  assert.equal(longDateIn('en', eighth), '8 December 2026');
  assert.equal(longDateIn('de', eighth), '8. Dezember 2026');
  assert.equal(longDateIn('fr', eighth), '8 décembre 2026');
  assert.equal(longDateIn('es', eighth), '8 de diciembre de 2026');
  assert.equal(longDateIn('pt', eighth), '8 de dezembro de 2026');
  assert.equal(longDateIn('nb', eighth), '8. desember 2026');
  assert.equal(longDateIn('ja', eighth), '2026年12月8日');

  // The monthly reset is always a first: French "1er", Brazilian Portuguese "1º".
  const first = '2026-12-01T00:00:00.000Z';
  assert.equal(longDateIn('fr', first), '1er décembre 2026');
  assert.equal(longDateIn('pt', first), '1º de dezembro de 2026');
  assert.equal(longDateIn('en', first), '1 December 2026');
  assert.equal(dayMonthIn('fr', new Date(first)), '1er décembre');
  assert.equal(dayMonthIn('pt', new Date(first)), '1º de dezembro');
  assert.equal(dayMonthIn('en', new Date(first)), '1 December');
  assert.equal(dayMonthIn('de', new Date(first)), '1. Dezember');
  assert.equal(longDateIn('it', first), '1º dicembre 2026');
  assert.equal(dayMonthIn('it', new Date(first)), '1º dicembre');
  assert.equal(longDateIn('it', '2026-12-08T00:00:00Z'), '8 dicembre 2026');
  assert.equal(longDateIn('it', '2026-12-11T00:00:00Z'), '11 dicembre 2026');
  assert.equal(longDateIn('ko', first), '2026년 12월 1일');
  assert.equal(dayMonthIn('ko', new Date(first)), '12월 1일');
  assert.equal(longDateIn('zh', first), '2026年12月1日');
  assert.equal(longDateIn('zh', '2026-12-08T00:00:00Z'), '2026年12月8日');
  assert.equal(dayMonthIn('zh', new Date(first)), '12月1日');
  // The 11th and 21st are not firsts.
  assert.equal(longDateIn('fr', '2026-12-11T00:00:00Z'), '11 décembre 2026');
  assert.equal(longDateIn('fr', '2026-12-21T00:00:00Z'), '21 décembre 2026');

  for (const bad of [null, undefined, '', 'not a date']) assert.equal(longDateIn('de', bad), null);

  assert.equal(expiryMonthIn('de', '09/2026'), 'September 2026');
  assert.equal(expiryMonthIn('fr', '09/2026'), 'septembre 2026');
  assert.equal(expiryMonthIn('it', '09/2026'), 'settembre 2026');
  assert.equal(expiryMonthIn('ko', '09/2026'), '2026년 9월');
  assert.equal(expiryMonthIn('zh', '09/2026'), '2026年9月');
  assert.equal(expiryMonthIn('ja', '9/2026'), '2026年9月');
  // Anything odd is returned as it came.
  assert.equal(expiryMonthIn('de', '13/2026'), '13/2026');
  assert.equal(expiryMonthIn('de', 'soon'), 'soon');
});

test('prices follow the site copy of each language, and the Free plan its pricing-page name', () => {
  assert.equal(priceIn('en', 900), '$9');
  assert.equal(priceIn('en', 8640), '$86.40');
  assert.equal(priceIn('de', 8640), '$86,40');
  assert.equal(priceIn('es', 900), '$9');
  assert.equal(priceIn('fr', 900), '9 $');
  assert.equal(priceIn('fr', 8640), '86,40 $');
  assert.equal(priceIn('ja', 8640), '$86.40');
  // Italian writes the dollar sign first and a decimal comma, as messages/it does.
  assert.equal(priceIn('it', 900), '$9');
  assert.equal(priceIn('it', 8640), '$86,40');
  assert.match(priceIn('it', 8640, 'eur'), /^86,40\s€$/);
  // Korean writes prices as messages/ko does: the dollar sign first, a decimal point.
  assert.equal(priceIn('ko', 900), '$9');
  assert.equal(priceIn('ko', 8640), '$86.40');
  // Chinese writes prices as messages/zh does: the dollar sign first, a decimal point, never converted.
  assert.equal(priceIn('zh', 900), '$9');
  assert.equal(priceIn('zh', 8640), '$86.40');
  assert.equal(priceIn('zh', 900, 'eur'), '€9');
  assert.equal(amountIn('zh', 8640, 'usd'), '$86.40');
  // EUR follows Intl for the language.
  assert.match(priceIn('de', 900, 'eur'), /^9\s€$/);
  assert.match(priceIn('fr', 8640, 'eur'), /^86,40\s€$/);
  assert.equal(priceIn('en', 900, 'eur'), '€9');

  // A charged amount in another currency keeps its own minor unit: 1500 JPY is 1,500 yen.
  assert.match(amountIn('ja', 1500, 'jpy'), /1,500/);
  assert.match(amountIn('nb', 100000, 'nok'), /1\s?000,00/);
  assert.equal(amountIn('de', 900, 'usd'), '$9');

  assert.equal(planNameIn('fr', 'free'), 'Gratuit');
  assert.equal(planNameIn('es', 'free'), 'Gratis');
  assert.equal(planNameIn('nb', null), 'Gratis');
  for (const locale of ['en', 'de', 'pt', 'ja', 'it', 'ko'] as const) assert.equal(planNameIn(locale, 'free'), 'Free');
  // Chinese never leaves "Free" in a sentence: the plan is 免费版.
  assert.equal(planNameIn('zh', 'free'), '免费版');
  assert.equal(planNameIn('zh', null), '免费版');
  // Paid plans keep their names everywhere, and a slug is never printed.
  for (const locale of EMAIL_LOCALES) {
    assert.equal(planNameIn(locale, 'personal'), 'Personal');
    assert.equal(planNameIn(locale, 'solo'), 'Pro');
    assert.equal(planNameIn(locale, 'pro'), 'Business');
  }
});

test('Italian dates take the elided article in front of 8 and 11', async () => {
  const { il, al, del, dal } = await import('@/lib/email/italian-dates');
  assert.equal(il('3 dicembre 2026'), 'il 3 dicembre 2026');
  assert.equal(il('8 dicembre 2026'), "l'8 dicembre 2026");
  assert.equal(il('11 gennaio'), "l'11 gennaio");
  assert.equal(il('1º dicembre'), 'il 1º dicembre');
  // 18, 80 and 110 start with a consonant sound.
  assert.equal(il('18 dicembre'), 'il 18 dicembre');
  assert.equal(al('8 dicembre'), "all'8 dicembre");
  assert.equal(al('28 dicembre'), 'al 28 dicembre');
  assert.equal(del('11 dicembre'), "dell'11 dicembre");
  assert.equal(del('12 dicembre'), 'del 12 dicembre');
  assert.equal(dal('8 dicembre'), "dall'8 dicembre");
  assert.equal(dal('9 dicembre'), 'dal 9 dicembre');
});
