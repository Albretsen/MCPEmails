// ---------------------------------------------------------------------------
// The Billing panel for a 3-month pass holder (PassBillingPanel in
// PersonalPass.jsx): monthly Personal is a button only once Stripe can anchor
// it to the pass end; before that it is a line with the day it opens, and
// yearly is the button.
//
// Run with: npm run test:pass-billing-ui
// ---------------------------------------------------------------------------

import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { installDom, mount } from '../../scripts/test-dom.mjs';

installDom();

const { NextIntlClientProvider } = await import('next-intl');
const { ChinaWallets, PassBillingPanel } = await import('./PersonalPass.jsx');
const { PriceCurrencyProvider } = await import('./price-currency.jsx');
const en = (await import('../../messages/en/dashboard.json', { with: { type: 'json' } })).default;
const nb = (await import('../../messages/nb/dashboard.json', { with: { type: 'json' } })).default;

function state(overrides = {}) {
  return {
    currentEndsAt: '2027-03-22T00:00:00.000Z',
    queuedEndsAt: null,
    coveredUntil: '2027-03-22T00:00:00.000Z',
    inLastWeek: false,
    canAddPass: false,
    nextPassEndsAt: '2027-06-22T00:00:00.000Z',
    firstCharge: { month: null, year: '2027-03-22T00:00:00.000Z' },
    monthlyOpensAt: '2027-02-23T00:00:00.000Z',
    ...overrides,
  };
}

async function render(t, passState, { locale = 'en', messages = en, china = null, currency = 'usd' } = {}) {
  const calls = [];
  const view = await mount(
    createElement(
      NextIntlClientProvider,
      { locale, messages: { dashboard: messages } },
      createElement(
        PriceCurrencyProvider,
        { value: currency },
        createElement(
          ChinaWallets.Provider,
          { value: china },
          createElement(PassBillingPanel, {
            passState,
            stripePrices: null,
            onSubscribe: (planId, interval) => calls.push(`${planId}:${interval}`),
          }),
        ),
      ),
    ),
  );
  t.after(() => view.unmount());
  return { view, calls };
}

const buttons = (view) => [...view.container.querySelectorAll('button')].map((b) => b.textContent.trim());

test('before the last month: no monthly button, the opening day, and yearly is the button', async (t) => {
  const { view, calls } = await render(t, state());
  const labels = buttons(view);
  assert.equal(labels.length, 1);
  assert.equal(labels[0].startsWith('Yearly'), true, labels[0]);
  assert.equal(labels.some((l) => /monthly/i.test(l)), false);
  const line = view.container.querySelector('[data-pass-monthly="later"]');
  assert.match(line?.textContent ?? '', /^Monthly is available from (23 February 2027|February 23, 2027)\.$/);
  assert.equal(/trial/i.test(view.container.textContent), false);
  view.container.querySelector('button').click();
  assert.deepEqual(calls, ['personal:year']);
});

test('in the last month: the monthly button with its first charge date, and no opening line', async (t) => {
  const { view, calls } = await render(
    t,
    state({ monthlyOpensAt: null, firstCharge: { month: '2027-03-22T00:00:00.000Z', year: '2027-03-22T00:00:00.000Z' } }),
  );
  const labels = buttons(view);
  assert.equal(labels.length, 2);
  assert.equal(labels[0].startsWith('Subscribe monthly'), true, labels[0]);
  assert.match(labels[0], /22 March 2027|March 22, 2027/);
  assert.equal(view.container.querySelector('[data-pass-monthly="later"]') === null, true);
  view.container.querySelector('button').click();
  assert.deepEqual(calls, ['personal:month']);
});

test('the opening line renders in Norwegian', async (t) => {
  const { view } = await render(t, state(), { locale: 'nb', messages: nb });
  const line = view.container.querySelector('[data-pass-monthly="later"]')?.textContent ?? '';
  assert.equal(line.startsWith('Månedlig kan velges fra'), true, line);
});

test('another pass: the ordinary checkout, or in mainland China the one with the wallets', async (t) => {
  const texts = en.billing.pass;
  const another = async (china, currency) => {
    const { view } = await render(t, state({ canAddPass: true }), { china, currency });
    const link = view.container.querySelector('a[href*="product=personal_pass_3m"]');
    return { href: link.getAttribute('href'), label: link.textContent, line: link.parentElement.textContent };
  };

  const ordinary = await another(null);
  assert.equal(ordinary.href, '/api/stripe/checkout/start?product=personal_pass_3m&arm=holder&from=pass_reminder');
  assert.equal(ordinary.label, texts.another.replace('{price}', '$29'));
  assert.equal(ordinary.line.includes(texts.walletsAnother), false);
  // The switch on, seen from elsewhere: the same line.
  assert.deepEqual(await another({ mode: 'cny', mainland: false }), ordinary);

  const wallet = '/api/stripe/checkout/start?product=personal_pass_3m&arm=china&from=pass_reminder&tz=Asia%2FShanghai';
  const cny = await another({ mode: 'cny', mainland: true });
  assert.equal(cny.href, wallet);
  assert.equal(cny.label, texts.another.replace('{price}', 'CN¥199'));
  assert.equal(cny.line.endsWith(` ${texts.walletsAnotherCny}`), true, cny.line);
  const usd = await another({ mode: 'usd', mainland: true });
  assert.equal(usd.href, wallet);
  assert.equal(usd.label, texts.another.replace('{price}', '$29'));
  assert.equal(usd.line.endsWith(` ${texts.walletsAnother}`), true, usd.line);
  // wechat is the cny line without Alipay.
  const wechat = await another({ mode: 'wechat', mainland: true });
  assert.deepEqual([wechat.href, wechat.label], [cny.href, cny.label]);
  assert.equal(wechat.line.endsWith(` ${texts.walletsAnotherWechat}`), true, wechat.line);
  assert.equal(/alipay/i.test(wechat.line), false, wechat.line);

  // The wallet checkout keeps its price wherever a VPN ends, and so does the line.
  const euro = { currency: 'eur', amounts: null, pass: { minor: 2900, currency: 'eur' } };
  const yen = { currency: 'jpy', amounts: [[900, 1480], [8640, 14200]], pass: { minor: 4680, currency: 'jpy' } };
  for (const currency of [euro, yen]) {
    assert.equal((await another({ mode: 'usd', mainland: true }, currency)).label, usd.label);
    assert.equal((await another({ mode: 'wechat', mainland: true }, currency)).label, wechat.label);
  }
});

test('the pass follows the currency its own price is sold in', async (t) => {
  const pass = { minor: 2900, currency: 'eur' };
  const { view } = await render(t, state({ canAddPass: true }), { currency: { currency: 'eur', amounts: null, pass } });
  assert.match(buttons(view)[0], /€86\.40/);
  assert.match(view.container.textContent, /€29/);
  assert.doesNotMatch(view.container.textContent, /\$/);

  const yen = { currency: 'jpy', amounts: [[900, 1480], [8640, 14200]], pass: { minor: 4680, currency: 'jpy' } };
  const japan = (await render(t, state({ canAddPass: true }), { currency: yen })).view;
  assert.match(buttons(japan)[0], /¥14,200/);
  assert.match(japan.container.textContent, /¥4,680/);

  const noEuroPass = (await render(t, state({ canAddPass: true }), { currency: { currency: 'eur', amounts: null, pass: null } })).view;
  assert.match(noEuroPass.container.textContent, /\$29/, 'a pass with no euro price is sold in dollars');
});
