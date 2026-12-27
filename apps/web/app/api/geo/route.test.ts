// ---------------------------------------------------------------------------
// /api/geo through the exported handler, every method.
//
// Run: node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs \
//        app/api/geo/route.test.ts
// ---------------------------------------------------------------------------
import assert from 'node:assert/strict';
import test from 'node:test';

import * as route from './route.ts';

function req(country: string | null): Request {
  const headers = new Headers();
  if (country != null) headers.set('x-vercel-ip-country', country);
  return new Request('https://mcpemails.com/api/geo', { headers });
}

async function answer(country: string | null) {
  const res = await route.GET(req(country));
  return { res, body: (await res.json()) as { country: string | null; eur: boolean; currency: string } };
}

test('switch off: EU visitors stay on USD', async () => {
  delete process.env.STRIPE_EUR_PRICES;
  const { res, body } = await answer('DE');
  assert.deepEqual(body, { country: 'DE', eur: false, currency: 'usd' });
  assert.match(res.headers.get('cache-control') ?? '', /no-store/);
  assert.match(res.headers.get('cache-control') ?? '', /private/);
});

test('switch on: EU countries, including non-euro members, get EUR', async () => {
  process.env.STRIPE_EUR_PRICES = 'true';
  try {
    for (const cc of ['DE', 'FR', 'SE', 'PL', 'CZ', 'DK', 'HU', 'RO', 'GR']) {
      assert.equal((await answer(cc)).body.eur, true, cc);
    }
    for (const cc of ['US', 'NO', 'GB', 'CH', 'XX', 'EU']) {
      assert.equal((await answer(cc)).body.eur, false, cc);
    }
    assert.deepEqual((await answer(null)).body, { country: null, eur: false, currency: 'usd' });
  } finally {
    delete process.env.STRIPE_EUR_PRICES;
  }
});

test('Brazil, Japan and India get their own currency, each on its own switch', async () => {
  const cases = [['BR', 'STRIPE_BRL_PRICES', 'brl'], ['JP', 'STRIPE_JPY_PRICES', 'jpy'], ['IN', 'STRIPE_INR_PRICES', 'inr']];
  for (const [country, name, currency] of cases) {
    assert.equal((await answer(country)).body.currency, 'usd', `${country} off`);
    process.env[name] = 'true';
    try {
      assert.deepEqual((await answer(country)).body, { country, eur: false, currency });
      assert.equal((await answer('US')).body.currency, 'usd');
    } finally {
      delete process.env[name];
    }
  }
});

test('the switch is read per request', async () => {
  process.env.STRIPE_EUR_PRICES = 'off';
  assert.equal((await answer('DE')).body.eur, false);
  process.env.STRIPE_EUR_PRICES = 'YES';
  assert.equal((await answer('DE')).body.eur, true);
  delete process.env.STRIPE_EUR_PRICES;
});

test('STRIPE_FORCE_USD beats STRIPE_EUR_PRICES: checkout sells USD, so the page says USD', async () => {
  process.env.STRIPE_EUR_PRICES = 'true';
  process.env.STRIPE_FORCE_USD = 'true';
  try {
    assert.equal((await answer('DE')).body.eur, false);
    assert.equal((await answer('SE')).body.eur, false);
  } finally {
    delete process.env.STRIPE_EUR_PRICES;
    delete process.env.STRIPE_FORCE_USD;
  }
});

test('only GET is exported, so other methods get 405 from Next', () => {
  const methods = Object.keys(route).filter((k) => /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(k));
  assert.deepEqual(methods, ['GET']);
});
