import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const {
  LOCAL_CURRENCIES, catalogueLocalOptions, formatPlanMoney, localAmountPairs, localizeAmounts, planAmount, planCurrencyFor,
} = await import('./plan-currency.ts');
const { USD_AMOUNT } = await import('./eur-prices.ts');
const { emailCurrencyFor, quoteIn, resolveEmailCurrency } = await import('../email/email-currency.ts');
const { composeBillingEmail } = await import('../email/billing-lifecycle.ts');

const ON = { STRIPE_EUR_PRICES: 'true', STRIPE_BRL_PRICES: 'true', STRIPE_JPY_PRICES: 'true', STRIPE_INR_PRICES: 'true' };
type Cur = (typeof LOCAL_CURRENCIES)[number];

const options = (item: 'personal_month' | 'personal_year' | 'solo_month' | 'solo_year') =>
  Object.fromEntries(LOCAL_CURRENCIES.map((c) => [c, planAmount(item, c)]));
const PRICES = {
  personal: { monthlyCents: 900, yearlyCents: 8640, localMonthly: options('personal_month'), localYearly: options('personal_year') },
  solo: { monthlyCents: 1900, yearlyCents: 18240, localMonthly: options('solo_month'), localYearly: options('solo_year') },
  pro: { monthlyCents: 3900, yearlyCents: 37440 },
};

test('the currency follows the country and the switches, like checkout', () => {
  const got = (country: string | null, env: Record<string, string> = ON) => planCurrencyFor(country, env);
  assert.deepEqual(['BR', 'JP', 'IN', 'DE', 'SE', 'US', 'GB', null].map((c) => got(c)),
    ['brl', 'jpy', 'inr', 'eur', 'eur', 'usd', 'usd', 'usd']);
  assert.deepEqual(['BR', 'JP', 'IN', 'DE'].map((c) => got(c, {})), ['usd', 'usd', 'usd', 'usd']);
  assert.deepEqual(['BR', 'JP', 'IN', 'DE'].map((c) => got(c, { ...ON, STRIPE_FORCE_USD: 'true' })), ['usd', 'usd', 'usd', 'usd']);
});

test('Personal and Pro amounts change, Business stays in dollars', () => {
  const pairs = localAmountPairs(PRICES, 'brl');
  const text = 'Free, $9, $19, or $39. Yearly: $86.40 ($7.20 a month), $182.40, $374.40. Extra mailbox $3.';
  assert.equal(localizeAmounts(text, 'brl', 'en', pairs),
    'Free, R$49, R$109, or $39. Yearly: R$469 (R$39.08 a month), R$1,049, $374.40. Extra mailbox $3.');
  assert.equal(localizeAmounts('$19/mo', 'jpy', 'en', localAmountPairs(PRICES, 'jpy')), '¥2,980/mo');
  assert.equal(localizeAmounts('$0', 'inr', 'en', localAmountPairs(PRICES, 'inr')), '₹0');
  assert.equal(localizeAmounts('$9', 'eur', 'en', null), '€9');
  assert.equal(localizeAmounts('$9', 'usd', 'en', null), '$9');
});

test('a price without the currency is shown in dollars, never guessed', () => {
  const missing = { ...PRICES, solo: { ...PRICES.solo, localYearly: {} } };
  assert.equal(localAmountPairs(missing, 'inr'), null);
  assert.equal(localizeAmounts('$9', 'inr', 'en', null), '$9');
});

test('yen has no decimals', () => {
  assert.equal(formatPlanMoney(1480, 'jpy', 'en'), '¥1,480');
  assert.equal(formatPlanMoney(46900, 'brl', 'pt').replace(/\s/g, ' '), 'R$ 469');
});

test('no Personal or Pro dollar price survives in any language', () => {
  const sold = new Set([900, 8640, 720, 1900, 18240, 1520]);
  const strings = (value: unknown): string[] =>
    typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(strings) : [];
  let checked = 0;
  for (const locale of readdirSync('messages')) {
    for (const file of ['dashboard', 'dashboardChrome', 'pricing', 'home']) {
      for (const text of strings(JSON.parse(readFileSync(`messages/${locale}/${file}.json`, 'utf8')))) {
        for (const currency of LOCAL_CURRENCIES) {
          const out = localizeAmounts(text, currency as Cur, locale, localAmountPairs(PRICES, currency));
          const left = [...out.matchAll(USD_AMOUNT)]
            .map((m) => Math.round(Number((m[1] ?? m[3]).replace(',', '.')) * 100))
            // "R$ 9" would match the dollar pattern by its "$"; the local amounts are never these.
            .filter((cents) => sold.has(cents));
          assert.deepEqual(left, [], `${locale}/${file} ${currency}: ${out}`);
          if (out !== text) checked += 1;
        }
        // An amount spelled in a way the pattern does not know would slip through silently.
        assert.doesNotMatch(text, /(?<![\d.,])(?:9|19|86[.,]40|182[.,]40)\s?(?:ドル|달러|dólares|dollari|Dollar)/, `${locale}/${file}`);
      }
    }
  }
  assert.ok(checked > 300, String(checked));
});

test('emails: a pass currency wins, then the signup country, then dollars', () => {
  assert.equal(emailCurrencyFor({ countries: [null, 'IN'] }, ON), 'inr');
  assert.equal(emailCurrencyFor({ countries: ['US'], passCurrency: 'brl' }, ON), 'brl');
  assert.equal(emailCurrencyFor({ countries: ['DE'], passCurrency: 'usd' }, ON), 'eur');
  assert.equal(emailCurrencyFor({ countries: ['CN'], passCurrency: 'cny' }, ON), 'usd');
  assert.equal(emailCurrencyFor({ countries: ['BR'], passCurrency: 'brl' }, { ...ON, STRIPE_FORCE_USD: 'true' }), 'usd');
  assert.equal(emailCurrencyFor({ countries: [] }, ON), 'usd');
  assert.equal(quoteIn('personal_year', 'eur', 'de').replace(/\s/g, ' '), '86,40 €');
  assert.equal(quoteIn('personal_month', 'usd', 'en'), '$9');
});

test('emails: a failed read quotes dollars and does not throw', async () => {
  const db = { from: () => { throw new Error('down'); } };
  assert.equal(await resolveEmailCurrency(db, { workspaceId: 'w', userId: 'u' }, async () => ON), 'usd');
});

test('emails: the usage and pass notices print the currency they are handed', () => {
  const usage = { used: 120, cap: 150, period_end: '2027-01-01T00:00:00Z' };
  const plain = composeBillingEmail('usage_limit_reached', { ...usage, priceCurrency: 'brl' });
  assert.match(plain!.body, /R\$49/);
  assert.doesNotMatch(plain!.body, /[^R]\$9\b/);
  const promo = composeBillingEmail('usage_warning_80', { ...usage, priceCurrency: 'jpy', capArm: 'promote', unsubscribeToken: 'tok' });
  assert.match(promo!.body, /¥1,480/);
  assert.match(promo!.body, /¥14,200/);
  const pass = composeBillingEmail('pass_ending_7d', { periodEnd: '2027-01-08T00:00:00Z', priceCurrency: 'eur' });
  for (const amount of [/€9\b/, /€86\.40/, /€29\b/]) assert.match(pass!.body, amount);
  assert.doesNotMatch(pass!.body, /\$/);
});

test('the chat message quotes the same amounts and countries (mcp-server/plan-price.ts)', async () => {
  const chat = await import('../../../../../supabase/functions/mcp-server/plan-price.ts');
  for (const country of ['DE', 'SE', 'BR', 'JP', 'IN', 'US', 'GB', 'NO', 'CH']) {
    const currency = planCurrencyFor(country, ON);
    assert.equal(chat.priceCurrencyFor(country), currency.toUpperCase(), country);
    const [month, year] = chat.PERSONAL_AMOUNTS[currency.toUpperCase() as 'USD'];
    const unit = currency === 'jpy' ? 1 : 100;
    assert.equal(Math.round(month * unit), planAmount('personal_month', currency), country);
    assert.equal(Math.round(year * unit), planAmount('personal_year', currency), country);
  }
});

test('a failed Stripe read still quotes the local amounts, for the plans sold in them', () => {
  const prices = Object.fromEntries((['personal', 'solo'] as const).map((id) => [id, {
    monthlyCents: planAmount(`${id}_month`, 'usd'),
    yearlyCents: planAmount(`${id}_year`, 'usd'),
    localMonthly: catalogueLocalOptions(id, 'month'),
    localYearly: catalogueLocalOptions(id, 'year'),
  }]));
  assert.equal(localizeAmounts('$9', 'brl', 'en', localAmountPairs(prices, 'brl')), 'R$49');
  assert.equal(localizeAmounts('$182.40', 'jpy', 'en', localAmountPairs(prices, 'jpy')), '\u00a528,600');
  assert.deepEqual(catalogueLocalOptions('pro', 'month'), {});
});

test('a text already in reais is left alone, and Japanese prints the narrow yen sign', () => {
  const pairs = [[0, 0], [900, 4900]] as const;
  const once = localizeAmounts('$0 or $9', 'brl', 'pt', pairs);
  assert.equal(localizeAmounts(once, 'brl', 'pt', pairs), once);
  assert.equal(formatPlanMoney(1480, 'jpy', 'ja'), '\u00a51,480');
});
