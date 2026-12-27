// Run: node --test --experimental-strip-types --import ./scripts/register-ts-alias.mjs src/lib/stripe/china-wallets.test.ts
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

import {
  CNY_PASS_AMOUNT,
  MAINLAND_TIME_ZONES,
  browserMainlandTimeZone,
  chargesCny,
  chinaPassHref,
  chinaPassSessionParams,
  chinaWalletsFor,
  chinaWalletsMode,
  cnyPassPrice,
  mainlandTimeZone,
  missingWallets,
  walletsKey,
} from './china-wallets.ts';

const CNY = { STRIPE_CHINA_WALLETS: 'cny' };
const USD = { STRIPE_CHINA_WALLETS: 'usd' };
const WECHAT = { STRIPE_CHINA_WALLETS: 'wechat' };

test('the switch is off, usd, wechat or cny, and anything else means off', () => {
  assert.equal(chinaWalletsMode({}), null);
  for (const value of ['off', '', ' ', 'true', 'on', '1', 'eur', 'usd,cny', 'cnyy', 'wechat_pay', 'wechat,cny', 'alipay']) {
    assert.equal(chinaWalletsMode({ STRIPE_CHINA_WALLETS: value }), null, JSON.stringify(value));
  }
  assert.equal(chinaWalletsMode(USD), 'usd');
  assert.equal(chinaWalletsMode(WECHAT), 'wechat');
  assert.equal(chinaWalletsMode(CNY), 'cny');
  assert.equal(chinaWalletsMode({ STRIPE_CHINA_WALLETS: ' CNY ' }), 'cny');
  assert.equal(chinaWalletsMode({ STRIPE_CHINA_WALLETS: 'WeChat\n' }), 'wechat');
});

test('STRIPE_FORCE_USD turns cny into usd, wechat into off, and nothing on', () => {
  assert.equal(chinaWalletsMode(CNY, true), 'usd');
  assert.equal(chinaWalletsMode(USD, true), 'usd');
  // WeChat Pay is not there in USD, so no wallet is left to offer.
  assert.equal(chinaWalletsMode(WECHAT, true), null);
  assert.equal(chinaWalletsFor({ country: 'CN', timeZone: 'Asia/Shanghai' }, WECHAT, true), null);
  assert.equal(chinaWalletsMode({}, true), null);
});

test('mainland China by country, and only with the switch on', () => {
  assert.equal(chinaWalletsFor({ country: 'CN' }, CNY), 'cny');
  assert.equal(chinaWalletsFor({ country: 'CN' }, WECHAT), 'wechat');
  assert.equal(chinaWalletsFor({ country: 'cn' }, USD), 'usd');
  assert.equal(chinaWalletsFor({ country: 'CN' }, {}), null);
  // The clock is the same in all four, the wallets are not.
  for (const country of ['HK', 'MO', 'TW', 'SG', 'US', 'JP', '', null, undefined]) {
    assert.equal(chinaWalletsFor({ country }, CNY), null, String(country));
  }
});

test('mainland China by time zone, for a visitor behind a VPN', () => {
  for (const timeZone of ['Asia/Shanghai', 'Asia/Urumqi', 'Asia/Chongqing', 'Asia/Chungking', 'Asia/Harbin', 'Asia/Kashgar', 'PRC']) {
    assert.equal(chinaWalletsFor({ country: 'US', timeZone }, CNY), 'cny', timeZone);
    assert.equal(chinaWalletsFor({ country: 'US', timeZone }, {}), null, timeZone);
  }
  for (const timeZone of ['Asia/Hong_Kong', 'Asia/Macau', 'Asia/Macao', 'Asia/Taipei', 'Asia/Singapore', 'Asia/Tokyo', 'UTC']) {
    assert.equal(chinaWalletsFor({ country: 'US', timeZone }, CNY), null, timeZone);
  }
});

test('the zone parameter is one of a few known names or nothing', () => {
  for (const zone of MAINLAND_TIME_ZONES) assert.equal(mainlandTimeZone(zone), zone);
  for (const bad of ['asia/shanghai', 'Asia/Shanghai ', 'Asia/Shanghai&x=1', '<script>', '', null, undefined, 8, ['Asia/Shanghai']]) {
    assert.equal(mainlandTimeZone(bad), null, JSON.stringify(bad));
  }
});

test('every mainland zone name is one the runtime knows, and is not Hong Kong, Macao or Taipei', () => {
  const canonical = (timeZone: string) => new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone;
  const elsewhere = new Set(['Asia/Hong_Kong', 'Asia/Macau', 'Asia/Taipei', 'Asia/Singapore'].map(canonical));
  for (const zone of MAINLAND_TIME_ZONES) assert.equal(elsewhere.has(canonical(zone)), false, zone);
});

test('the browser zone is read from Intl, and only a mainland one is reported', () => {
  const before = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Shanghai';
    assert.equal(browserMainlandTimeZone(), 'Asia/Shanghai');
    process.env.TZ = 'Europe/Oslo';
    assert.equal(browserMainlandTimeZone(), null);
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test('staging test countries count as mainland only with the switch on', () => {
  const staging = { ...CNY, STRIPE_CHINA_WALLETS_TEST_COUNTRIES: ' no, se ,nonsense' };
  assert.equal(chinaWalletsFor({ country: 'NO' }, staging), 'cny');
  assert.equal(chinaWalletsFor({ country: 'SE' }, staging), 'cny');
  assert.equal(chinaWalletsFor({ country: 'DK' }, staging), null);
  assert.equal(chinaWalletsFor({ country: 'NO' }, { STRIPE_CHINA_WALLETS_TEST_COUNTRIES: 'NO' }), null);
});

test('the price is a round CNY 199, written so it cannot be read as yen', () => {
  assert.equal(CNY_PASS_AMOUNT, 19900);
  assert.equal(cnyPassPrice('zh'), '¥199');
  for (const locale of ['en', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'nb', 'pt', null, undefined]) {
    assert.equal(cnyPassPrice(locale), 'CN¥199', String(locale));
  }
});

test('each mode has its price and its own texts', () => {
  assert.deepEqual([null, undefined, 'usd', 'wechat', 'cny'].map((mode) => chargesCny(mode as never)), [false, false, false, true, true]);
  assert.equal(walletsKey('walletsOffer', 'usd'), 'walletsOffer');
  assert.equal(walletsKey('walletsOffer', 'wechat'), 'walletsOfferWechat');
  assert.equal(walletsKey('walletsOffer', 'cny'), 'walletsOfferCny');
});

test('a text names the wallets its checkout takes and no other, in every language that has it', () => {
  const messages = new URL('../../../messages/', import.meta.url);
  const alipay = /alipay|支付宝|アリペイ|알리페이/i;
  const wechat = /wechat|微信|ウィーチャット|위챗/i;
  const names = { usd: [true, false], wechat: [false, true], cny: [true, true] };
  for (const locale of readdirSync(messages)) {
    const read = (file: string) => JSON.parse(readFileSync(new URL(`${locale}/${file}.json`, messages), 'utf8'));
    const pass = read('dashboard').billing.pass;
    const footnote = read('pricing').cardsFootnote;
    for (const mode of ['usd', 'wechat', 'cny'] as const) {
      for (const [texts, base] of [[pass, 'walletsOffer'], [pass, 'walletsAnother'], [footnote, 'chinaWallets']]) {
        const key = walletsKey(base as string, mode);
        // locale-policy.test.mjs is what asks every language for the key.
        if (locale !== 'en' && !(key in texts)) continue;
        assert.deepEqual([alipay.test(texts[key]), wechat.test(texts[key])], names[mode], `${locale} ${key}`);
      }
    }
  }
});

test('the checkout link carries the product, the arm, the surface and a mainland zone', () => {
  assert.equal(
    chinaPassHref({ surface: 'inbox_cap', locale: 'zh' }),
    '/api/stripe/checkout/start?product=personal_pass_3m&lang=zh&arm=china&from=inbox_cap&tz=Asia%2FShanghai',
  );
  const absolute = new URL(chinaPassHref({ base: 'https://mcpemails.com', surface: 'pass_reminder', locale: 'en' }));
  assert.equal(absolute.origin, 'https://mcpemails.com');
  assert.equal(absolute.searchParams.has('lang'), false);
  // What the start route hands to checkout is enough to be sold the wallets.
  assert.equal(chinaWalletsFor({ timeZone: absolute.searchParams.get('tz') }, CNY), 'cny');
});

test('usd keeps the price and adds Alipay, held in dollars, without asking Stripe anything', async () => {
  const silent = { prices: { retrieve: async () => assert.fail('no lookup in usd mode') } } as never;
  assert.deepEqual(await chinaPassSessionParams(silent, 'price_pass', 'usd'), {
    // Converted to the buyer's own currency, the page loses Alipay.
    currency: 'usd',
    allowed_payment_method_types: ['card', 'alipay'],
    adaptive_pricing: { enabled: false },
  });
});

test('cny is inline price data on the pass product, with both wallets and no adaptive pricing', async () => {
  const fake = (product: unknown) => ({ prices: { retrieve: async (id: string) => ({ id, product }) } }) as never;
  const expected = {
    currency: 'cny',
    line_items: [{ price_data: { currency: 'cny', unit_amount: 19900, product: 'prod_pass' }, quantity: 1 }],
    allowed_payment_method_types: ['card', 'alipay', 'wechat_pay'],
    payment_method_options: { wechat_pay: { client: 'web' } },
    adaptive_pricing: { enabled: false },
  };
  assert.deepEqual(await chinaPassSessionParams(fake('prod_pass'), 'price_pass', 'cny'), expected);
  assert.deepEqual(await chinaPassSessionParams(fake({ id: 'prod_pass' }), 'price_pass', 'cny'), expected);
  const down = { prices: { retrieve: async () => { throw new Error('down'); } } } as never;
  await assert.rejects(chinaPassSessionParams(down, 'price_pass', 'cny'), /down/);
});

test('wechat is the cny session without Alipay', async () => {
  const fake = { prices: { retrieve: async () => ({ product: 'prod_pass' }) } } as never;
  assert.deepEqual(await chinaPassSessionParams(fake, 'price_pass', 'wechat'), {
    ...(await chinaPassSessionParams(fake, 'price_pass', 'cny')),
    allowed_payment_method_types: ['card', 'wechat_pay'],
  });
});

test('a wallet Stripe left out of the session is named', () => {
  assert.deepEqual(missingWallets(['card', 'alipay', 'wechat_pay'], 'cny'), []);
  assert.deepEqual(missingWallets(['card'], 'cny'), ['alipay', 'wechat_pay']);
  assert.deepEqual(missingWallets(['card'], 'usd'), ['alipay']);
  assert.deepEqual(missingWallets(['card'], 'wechat'), ['wechat_pay']);
  // Alipay is only missed where it was asked for.
  assert.deepEqual(missingWallets(['card', 'wechat_pay'], 'wechat'), []);
  assert.deepEqual(missingWallets(['card', 'wechat_pay'], 'cny'), ['alipay']);
  assert.deepEqual(missingWallets(undefined, 'cny'), []);
});
