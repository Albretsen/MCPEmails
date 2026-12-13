// Run: node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs src/lib/stripe/jpy.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';

import { JPY_AMOUNTS, jpyCandidate, jpyUnitAmount } from './jpy.ts';
import { BRL_AMOUNTS } from './brl.ts';

test('JPY prices are whole yen near USD, keep the yearly saving and the pass premium', () => {
  const a = JPY_AMOUNTS;
  // Same price list as Brazil: nothing sold in one local currency is missing in the other.
  assert.deepEqual(Object.keys(a).sort(), Object.keys(BRL_AMOUNTS).sort());
  for (const yen of Object.values(a)) {
    assert.ok(Number.isInteger(yen) && yen % 10 === 0, `${yen} is whole tens of yen`);
    // Zero-decimal: a cents-shaped mistake (148000) or a dollar-shaped one (15) fails here.
    assert.ok(yen >= 1000 && yen <= 50000, `${yen}`);
  }
  for (const [m, y] of [
    ['STRIPE_PRICE_PERSONAL_MONTHLY_V2', 'STRIPE_PRICE_PERSONAL_YEARLY_V2'],
    ['STRIPE_PRICE_SOLO_MONTHLY_V2', 'STRIPE_PRICE_SOLO_YEARLY_V2'],
  ]) {
    const ratio = a[y] / (a[m] * 12);
    assert.ok(ratio > 0.78 && ratio < 0.82, `${y} ${ratio}`);
  }
  assert.ok(a.STRIPE_PRICE_PERSONAL_PASS_3M > 3 * a.STRIPE_PRICE_PERSONAL_MONTHLY_V2);
  // Within 5% of USD at 161.20 yen / US$ (ECB 2026-12-11).
  const usd: Record<string, number> = {
    STRIPE_PRICE_PERSONAL_MONTHLY_V2: 9,
    STRIPE_PRICE_PERSONAL_YEARLY_V2: 86.4,
    STRIPE_PRICE_SOLO_MONTHLY_V2: 19,
    STRIPE_PRICE_SOLO_YEARLY_V2: 182.4,
    STRIPE_PRICE_PERSONAL_PASS_3M: 29,
  };
  for (const [k, dollars] of Object.entries(usd)) {
    const off = a[k] / (dollars * 161.2) - 1;
    assert.ok(Math.abs(off) < 0.05, `${k} ${off}`);
  }
});

test('only Japan, only with the switch on, never under STRIPE_FORCE_USD', () => {
  const on = { STRIPE_JPY_PRICES: 'true' };
  assert.equal(jpyCandidate('JP', on), true);
  assert.equal(jpyCandidate('jp', on), true);
  assert.equal(jpyCandidate('KR', on), false);
  assert.equal(jpyCandidate(null, on), false);
  assert.equal(jpyCandidate('JP', {}), false);
  assert.equal(jpyCandidate('JP', on, true), false);
  // The BRL switch and test list never turn on JPY, and the reverse.
  assert.equal(jpyCandidate('JP', { STRIPE_BRL_PRICES: 'true' }), false);
  assert.equal(jpyCandidate('NO', { ...on, STRIPE_BRL_TEST_COUNTRIES: 'NO' }), false);
  assert.equal(jpyCandidate('NO', { ...on, STRIPE_JPY_TEST_COUNTRIES: 'no, xx' }), true);
});

test('the JPY amount comes from Stripe, and any failure means USD', async () => {
  const fake = (price: unknown) =>
    ({ prices: { retrieve: async () => { if (price instanceof Error) throw price; return price; } } }) as never;
  assert.equal(await jpyUnitAmount(fake({ currency: 'usd', currency_options: { jpy: { unit_amount: 1480 } } }), 'p'), 1480);
  assert.equal(await jpyUnitAmount(fake({ currency: 'usd', currency_options: { brl: { unit_amount: 4900 } } }), 'p'), null);
  assert.equal(await jpyUnitAmount(fake({ currency: 'jpy', unit_amount: 4680 }), 'p'), 4680);
  assert.equal(await jpyUnitAmount(fake(new Error('down')), 'p'), null);
});
