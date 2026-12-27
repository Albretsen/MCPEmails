// ---------------------------------------------------------------------------
// /pricing and the home page in the visitor's currency.
//
// Run with: npm run test:pricing-currency-ui
//
// The page asks /api/geo once per load and keeps the answer in the module, so
// this file covers one visitor (Brazil), the case where one page mixes two
// currencies: Personal and Pro in BRL, Business in USD. The other currencies
// go through the same code, see src/lib/stripe/plan-currency.test.ts.
// ---------------------------------------------------------------------------
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createElement } from 'react';
import { installDom, mount, flush, waitFor } from '../../scripts/test-dom.mjs';

installDom();
globalThis.self ??= globalThis;
mock.module(new URL('../../scripts/test-stubs/supabase-client.mjs', import.meta.url).href, {
  namedExports: {
    createClient: () => ({
      auth: {
        getUser: async () => ({ data: { user: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
    }),
  },
});
globalThis.fetch = async (url) => ({
  ok: true,
  status: 200,
  json: async () => (String(url) === '/api/geo' ? { country: 'BR', eur: false, currency: 'brl' } : { offers: {} }),
});

const { NextIntlClientProvider } = await import('next-intl');
const { default: PricingClient } = await import('./PricingClient.jsx');
const { Pricing, Faq } = await import('./Sections.jsx');
const { useDisplayMoney } = await import('./useDisplayCurrency.js');

const { default: Fares } = await import('../../app/lab/air-final/Fares.tsx');

const load = (locale) => {
  const dir = new URL(`../../messages/${locale}/`, import.meta.url);
  return Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.json'))
    .map((f) => [f.replace(/\.json$/, ''), JSON.parse(readFileSync(new URL(f, dir), 'utf8'))]));
};

const sold = { monthlyPriceConfigured: true, yearlyPriceConfigured: true };
const PRICES = {
  free: { monthlyCents: 0, yearlyCents: 0, ...sold },
  personal: { monthlyCents: 900, yearlyCents: 8640, localMonthly: { brl: 4900 }, localYearly: { brl: 46900 }, ...sold },
  solo: { monthlyCents: 1900, yearlyCents: 18240, localMonthly: { brl: 10900 }, localYearly: { brl: 104900 }, ...sold },
  pro: { monthlyCents: 3900, yearlyCents: 37440, ...sold },
};
const STALE = /(^|[^R])\$\s?(0|9|19|86[.,]40|182[.,]40|7[.,]20|15[.,]20)(?![\d.,]*\d)/;
const clean = (text) => text.replace(/[\u00a0\u202f]/g, ' ');

async function show(t, node, locale) {
  const view = await mount(createElement(NextIntlClientProvider, { locale, messages: load(locale) }, node));
  t.after(() => view.unmount());
  await waitFor(() => /R\$/.test(view.container.textContent));
  return view.container;
}

for (const locale of ['en', 'pt']) {
  test(`/pricing from Brazil (${locale}): every Personal and Pro amount in reais, Business in dollars`, async (t) => {
    const page = await show(t, createElement(PricingClient, { stripePrices: PRICES }), locale);
    const figures = () => [...page.querySelectorAll('.price-grid .price .num')].map((n) => clean(n.firstChild.nodeValue).replace(/ /g, ''));
    const decimal = locale === 'pt' ? ',' : '.';
    const [free, personal, pro, business] = figures();
    assert.deepEqual([free, personal, pro], ['R$0', `R$39${decimal}08`, `R$87${decimal}42`]);
    assert.match(business, /^(US)?\$31[.,]20$/);
    assert.doesNotMatch(clean(page.textContent), STALE);

    const monthly = page.querySelectorAll('.billing-toggle .billing-opt')[0];
    await flush(() => monthly.click());
    assert.deepEqual(figures().slice(0, 3), ['R$0', 'R$49', 'R$109']);
    assert.match(figures()[3], /39/);
    assert.doesNotMatch(clean(page.textContent), STALE);
  });
}

test('the home page prices and answers follow', async (t) => {
  function Home() {
    const { currency, money } = useDisplayMoney(true, PRICES);
    return createElement('div', null,
      createElement(Pricing, { stripePrices: PRICES, currency, money }),
      createElement(Faq, { money }));
  }
  const page = await show(t, createElement(Home), 'en');
  assert.match(clean(page.textContent), /R\$49/);
  assert.match(clean(page.textContent), /R\$109/);
  assert.doesNotMatch(clean(page.textContent), STALE);
});

test('the other home page design follows too', async (t) => {
  const prices = [{ usd: 0, eur: 0 }, { usd: 900, eur: 900 }, { usd: 1900, eur: 1900 }, { usd: 3900, eur: 3900 }];
  const page = await show(t, createElement(Fares, { prices, sold: PRICES, eurEnabled: true, sandboxSeats: false }, 'x'), 'en');
  const text = clean(page.textContent);
  for (const price of ['R$0', 'R$49 / month', 'R$109 / month', '$39 / month']) assert.ok(text.includes(price), price);
  assert.doesNotMatch(text, STALE);
});
