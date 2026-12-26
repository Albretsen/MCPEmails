import assert from 'node:assert/strict';
import test from 'node:test';

import { amountOnPrice, billedPlanAmount, priceAmountIn } from './billed-amount.ts';

const OPTIONS = { usd: { unit_amount: 900 }, eur: { unit_amount: 900 }, brl: { unit_amount: 4900 }, inr: { unit_amount: 49900 }, jpy: { unit_amount: 1480 } };

function reader(price: unknown) {
  const calls: Array<[string, unknown]> = [];
  return {
    calls,
    prices: {
      retrieve: async (id: string, params?: unknown) => {
        calls.push([id, params]);
        if (price instanceof Error) throw price;
        return price;
      },
    },
  };
}

const subscription = (currency: string, quantity = 1) => ({
  currency,
  items: { data: [{ price: { id: 'price_x', currency: 'usd', unit_amount: 900 }, quantity }] },
});

test('a dollar price never answers for another currency without that option', () => {
  assert.equal(amountOnPrice({ currency: 'usd', unit_amount: 900 }, 'usd'), 900);
  assert.equal(amountOnPrice({ currency: 'usd', unit_amount: 900 }, 'inr'), null);
  assert.equal(amountOnPrice({ currency: 'usd', unit_amount: 900, currency_options: OPTIONS }, 'INR'), 49900);
});

test('each local subscription gets its own amount, read with currency_options expanded', async () => {
  for (const [currency, amount] of [['eur', 900], ['brl', 4900], ['inr', 49900], ['jpy', 1480]] as const) {
    const stripe = reader({ currency: 'usd', unit_amount: 900, currency_options: OPTIONS });
    assert.equal(await billedPlanAmount(stripe, subscription(currency)), amount, currency);
    assert.deepEqual(stripe.calls, [['price_x', { expand: ['currency_options'] }]]);
  }
});

test('a dollar subscription costs no Stripe read, and quantity counts', async () => {
  const stripe = reader(new Error('must not be read'));
  assert.equal(await billedPlanAmount(stripe, subscription('usd', 4)), 3600);
  assert.deepEqual(stripe.calls, []);
});

test('unreadable is null, never the dollar digits', async (t) => {
  t.mock.method(console, 'error', () => {});
  assert.equal(await billedPlanAmount(reader(new Error('down')), subscription('inr')), null);
  assert.equal(await priceAmountIn(reader({ currency: 'usd', unit_amount: 900 }), 'price_x', 'jpy'), null);
  assert.equal(await billedPlanAmount(reader({}), { currency: 'inr', items: { data: [] } }), null);
});
