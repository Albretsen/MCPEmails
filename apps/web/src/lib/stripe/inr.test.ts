// Run: node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs src/lib/stripe/inr.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  INR_AMOUNTS,
  INR_MANDATE_CEILING,
  inrCandidate,
  inrDisplayFor,
  inrUnitAmount,
  upiMandateOptions,
} from './inr.ts';

test('INR prices are round rupees, keep the yearly saving, the pass premium and the mandate ceiling', () => {
  const a = INR_AMOUNTS;
  for (const paise of Object.values(a)) {
    assert.equal(paise % 100, 0);
    assert.ok(paise <= INR_MANDATE_CEILING, `${paise} above the RBI / UPI AutoPay ceiling`);
  }
  for (const [m, y] of [
    ['STRIPE_PRICE_PERSONAL_MONTHLY_V2', 'STRIPE_PRICE_PERSONAL_YEARLY_V2'],
    ['STRIPE_PRICE_SOLO_MONTHLY_V2', 'STRIPE_PRICE_SOLO_YEARLY_V2'],
  ]) {
    const ratio = a[y] / (a[m] * 12);
    assert.ok(ratio > 0.78 && ratio < 0.82, `${y} ${ratio}`);
  }
  assert.ok(a.STRIPE_PRICE_PERSONAL_PASS_3M > 3 * a.STRIPE_PRICE_PERSONAL_MONTHLY_V2);
});

test('only India, only with the switch on, never under STRIPE_FORCE_USD', () => {
  const on = { STRIPE_INR_PRICES: 'true' };
  assert.equal(inrCandidate('IN', on), true);
  assert.equal(inrCandidate('in', on), true);
  assert.equal(inrCandidate('US', on), false);
  assert.equal(inrCandidate('BR', on), false);
  assert.equal(inrCandidate(null, on), false);
  assert.equal(inrCandidate('IN', {}), false);
  assert.equal(inrCandidate('IN', on, true), false);
  assert.equal(inrCandidate('NO', { ...on, STRIPE_INR_TEST_COUNTRIES: 'no' }), true);
  assert.equal(inrCandidate('NO', { STRIPE_INR_TEST_COUNTRIES: 'NO' }), false);
  assert.equal(inrDisplayFor('IN', {}), null);
  assert.equal(inrDisplayFor('IN', on)?.personal.monthly, 49900);
});

test('the INR amount comes from Stripe, and any failure means USD', async () => {
  const fake = (price: unknown) =>
    ({ prices: { retrieve: async () => { if (price instanceof Error) throw price; return price; } } }) as never;
  assert.equal(await inrUnitAmount(fake({ currency: 'usd', currency_options: { inr: { unit_amount: 49900 } } }), 'p'), 49900);
  assert.equal(await inrUnitAmount(fake({ currency: 'inr', unit_amount: 149900 }), 'p'), 149900);
  assert.equal(await inrUnitAmount(fake({ currency: 'usd', unit_amount: 900 }), 'p'), null);
  assert.equal(await inrUnitAmount(fake(new Error('down')), 'p'), null);
});

test('the UPI mandate is a maximum of the price, capped at the ceiling', () => {
  assert.deepEqual(upiMandateOptions(959900), { mandate_options: { amount: 959900, amount_type: 'maximum' } });
  assert.equal(upiMandateOptions(9_999_999).mandate_options?.amount, INR_MANDATE_CEILING);
});
