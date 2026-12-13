// Run: node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs src/lib/stripe/brl.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';

import { BRL_AMOUNTS, brlCandidate, brlUnitAmount, pixMandateOptions } from './brl.ts';

test('BRL prices are round reais and keep the yearly saving and the pass premium', () => {
  for (const cents of Object.values(BRL_AMOUNTS)) assert.equal(cents % 100, 0);
  const a = BRL_AMOUNTS;
  // Yearly about 20% under twelve months, as in USD.
  for (const [m, y] of [
    ['STRIPE_PRICE_PERSONAL_MONTHLY_V2', 'STRIPE_PRICE_PERSONAL_YEARLY_V2'],
    ['STRIPE_PRICE_SOLO_MONTHLY_V2', 'STRIPE_PRICE_SOLO_YEARLY_V2'],
  ]) {
    const ratio = a[y] / (a[m] * 12);
    assert.ok(ratio > 0.78 && ratio < 0.82, `${y} ${ratio}`);
  }
  // The pass is priced above three months of monthly Personal.
  assert.ok(a.STRIPE_PRICE_PERSONAL_PASS_3M > 3 * a.STRIPE_PRICE_PERSONAL_MONTHLY_V2);
});

test('only Brazil, only with the switch on, never under STRIPE_FORCE_USD', () => {
  const on = { STRIPE_BRL_PRICES: 'true' };
  assert.equal(brlCandidate('BR', on), true);
  assert.equal(brlCandidate('br', on), true);
  assert.equal(brlCandidate('PT', on), false);
  assert.equal(brlCandidate(null, on), false);
  assert.equal(brlCandidate('BR', {}), false);
  assert.equal(brlCandidate('BR', on, true), false);
  // Staging's tester override.
  assert.equal(brlCandidate('NO', { ...on, STRIPE_BRL_TEST_COUNTRIES: 'no, xx' }), true);
  assert.equal(brlCandidate('NO', { STRIPE_BRL_TEST_COUNTRIES: 'NO' }), false);
});

test('the BRL amount comes from Stripe, and any failure means USD', async () => {
  const fake = (price: unknown) =>
    ({ prices: { retrieve: async () => { if (price instanceof Error) throw price; return price; } } }) as never;
  assert.equal(await brlUnitAmount(fake({ currency: 'usd', currency_options: { brl: { unit_amount: 4900 } } }), 'p'), 4900);
  assert.equal(await brlUnitAmount(fake({ currency: 'brl', unit_amount: 15900 }), 'p'), 15900);
  assert.equal(await brlUnitAmount(fake({ currency: 'usd', unit_amount: 900 }), 'p'), null);
  assert.equal(await brlUnitAmount(fake(new Error('down')), 'p'), null);
});

test('the Pix mandate matches the price and interval, with only the keys subscription mode accepts', () => {
  assert.deepEqual(pixMandateOptions(104900, 'year'), {
    mandate_options: { amount: 104900, payment_schedule: 'yearly' },
  });
  assert.deepEqual(pixMandateOptions(4900, 'month'), {
    mandate_options: { amount: 4900, payment_schedule: 'monthly' },
  });
});
