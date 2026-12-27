import assert from 'node:assert/strict';
import test from 'node:test';

process.env.STRIPE_SECRET_KEY ??= 'sk_test_dashboard_currency_unit';
const { dashboardPriceCurrency, pricesInEur } = await import('./dashboard-currency.ts');

const on = async () => ({ STRIPE_EUR_PRICES: 'true' });
const never = async (): Promise<string | null> => { throw new Error('must not be read'); };
const visitor = { subscriptionStatus: null, subscriptionId: null };

test('no subscription: the currency checkout opens in', async () => {
  const ask = (country: string | null, stripeEnv: () => Promise<Record<string, string | undefined>> = on) =>
    dashboardPriceCurrency({ ...visitor, country }, { stripeEnv, readCurrency: never });
  assert.equal(await ask('DE'), 'eur');
  assert.equal(await ask('SE'), 'eur');
  for (const country of ['NO', 'GB', 'US', 'BR', null]) assert.equal(await ask(country), 'usd', String(country));
  assert.equal(await ask('DE', async () => ({})), 'usd');
  assert.equal(await ask('DE', async () => ({ STRIPE_EUR_PRICES: 'true', STRIPE_FORCE_USD: 'true' })), 'usd');
});

test('a live subscription decides, wherever the viewer is', async () => {
  const ask = (currency: string | null, country: string, subscriptionStatus = 'active') =>
    dashboardPriceCurrency(
      { subscriptionStatus, subscriptionId: 'sub_1', country },
      { stripeEnv: on, readCurrency: async () => currency },
    );
  assert.equal(await ask('eur', 'US'), 'eur');
  assert.equal(await ask('usd', 'DE'), 'usd');
  assert.equal(await ask('inr', 'DE'), 'inr');
  assert.equal(await ask('cny', 'DE'), 'usd', 'a currency no plan is quoted in');
  assert.equal(await ask('usd', 'DE', 'past_due'), 'usd');
  assert.equal(await ask('usd', 'DE', 'canceled'), 'eur', 'an ended one buys through checkout again');
});

test('a failed read is dollars', async (t) => {
  t.mock.method(console, 'error', () => {});
  assert.equal(
    await dashboardPriceCurrency({ subscriptionStatus: 'active', subscriptionId: 'sub_1', country: 'DE' }, { stripeEnv: on, readCurrency: never }),
    'usd',
  );
});

test('pricesInEur takes the EUR option and leaves the shared map alone', () => {
  const shared = {
    personal: { monthlyCents: 900, yearlyCents: 12000, eurMonthlyCents: 900, eurYearlyCents: 10800, monthlyPriceConfigured: true, yearlyPriceConfigured: true },
  };
  const before = structuredClone(shared);
  assert.equal(pricesInEur(shared).personal.yearlyCents, 10800);
  assert.deepEqual(shared, before);
});

test('every dashboard price sentence converts whole, in every language', async () => {
  const { readFileSync, readdirSync } = await import('node:fs');
  const { euroizeAmounts } = await import('./eur-prices.ts');
  const { formatAmountCents } = await import('./annual-offer.ts');
  const root = new URL('../../../messages/', import.meta.url);
  let checked = 0;
  for (const locale of readdirSync(root)) {
    for (const file of ['dashboard.json', 'dashboardChrome.json']) {
      const walk = (node: unknown, path: string): void => {
        if (node && typeof node === 'object') {
          for (const [key, value] of Object.entries(node)) walk(value, `${path}.${key}`);
          return;
        }
        if (typeof node !== 'string' || !/\$|美元|dollar/i.test(node)) return;
        const filled = node.replace(/\{\w+\}/g, formatAmountCents(8640, locale));
        const euro = euroizeAmounts(filled, locale);
        assert.match(euro, /€/, `${locale} ${path}`);
        assert.doesNotMatch(euro, /\$|美元|dollar/i, `${locale} ${path}: ${euro}`);
        checked++;
      };
      walk(JSON.parse(readFileSync(new URL(`${locale}/${file}`, root), 'utf8')), file);
    }
  }
  assert.ok(checked >= 300, `only ${checked} sentences checked`);
});
