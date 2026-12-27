/**
 * Mainland China: the 3-month Personal pass with Alipay and WeChat Pay (built
 * 2026-12-26, default OFF).
 *
 * WHY. Many people in mainland China have no international credit card, and
 * cards are all our checkout takes from them. Alipay and WeChat Pay are single
 * use at Stripe: they can pay once but not renew a subscription. The pass is
 * one payment, so the pass is what they buy. Subscriptions stay card only.
 *
 * THE SWITCH. One variable, STRIPE_CHINA_WALLETS, read through
 * effectiveStripeEnv() like the other currency switches:
 *
 *   off     the default, and what any other value means: nothing changes
 *   usd     the normal $29 price, card and Alipay. No WeChat Pay, which Stripe
 *           does not take in USD for a European account
 *   wechat  CNY 199, card and WeChat Pay, for as long as Alipay is not active
 *           on the Stripe account. No text names Alipay
 *   cny     CNY 199, card, Alipay and WeChat Pay
 *
 * Going from wechat to cny takes this one variable: the checkout, the price
 * and every text follow it, and nothing is stored per mode. STRIPE_FORCE_USD
 * turns cny into usd, and wechat into off, since no wallet is left in USD.
 * PERSONAL_PASS_ENABLED=off still wins: no pass on sale means nothing to pay
 * for.
 *
 * ONE CURRENCY PER SESSION. A wallet session names its currency and is never
 * converted, since a VPN can place the buyer in any country. Stripe refuses a
 * price in yuan in a session that names EUR. And converted to CNY for a buyer
 * in China, or to NOK for one behind a Norwegian VPN, the $29 page has no
 * Alipay left on it, and nothing in the created session says so (both seen in
 * the Stripe sandbox, 2026-12-27).
 *
 * WHY CNY IS NOT A CURRENCY OPTION, as BRL, JPY and INR are. An option can
 * never be removed from a Stripe price, and Stripe then localizes Chinese
 * buyers by itself, switch or no switch (inr.ts, ONE WAY). Inline `price_data`
 * on the pass's own product leaves nothing behind when the switch goes off.
 *
 * WHO. Mainland China only, not Hong Kong, Macao, Taiwan or Singapore:
 * `x-vercel-ip-country` CN, or the browser's time zone, because many people
 * there reach us through a VPN. The zone is the browser's own word, so it only
 * decides which offer is shown. A forged one gets the same pass at about the
 * same price.
 *
 * WHEN STRIPE SAYS NO. A session Stripe refuses is replaced by the card-only
 * USD session, with a log line, so a wrong switch never leaves a buyer without
 * a checkout (runPassCheckout). More often Stripe does not refuse:
 * `allowed_payment_method_types` is a filter, and a wallet it cannot offer is
 * dropped while the card stays. missingWallets() is what notices that.
 *
 * The dashboard imports this file in the browser too, so it takes the
 * environment as an argument and calls no server module.
 */
import type Stripe from 'stripe';
import { PERSONAL_PASS_3M } from '@/lib/stripe/plans';

type Env = Record<string, string | undefined>;

export type ChinaWalletsMode = 'usd' | 'wechat' | 'cny';

/** The arm in checkout metadata. Never an arm of the holdout experiment. */
export const CHINA_ARM = 'china';

/** The CNY price of the pass, in fen: CNY 199, close to the $29 it replaces. */
export const CNY_PASS_AMOUNT = 19900;

/** The country shown the wallets. */
export const CHINA_WALLETS_COUNTRIES: ReadonlySet<string> = new Set(['CN']);

/**
 * Mainland China's time zones: the two current names, and the old ones the
 * IANA database keeps as links to them, which some systems still report. Not
 * Asia/Hong_Kong, Asia/Macau, Asia/Taipei or Asia/Singapore, which share the
 * clock but not the wallets.
 */
export const MAINLAND_TIME_ZONES: ReadonlySet<string> = new Set([
  'Asia/Shanghai',
  'Asia/Urumqi',
  'Asia/Chongqing',
  'Asia/Chungking',
  'Asia/Harbin',
  'Asia/Kashgar',
  'PRC',
]);

/** The payment methods of a pass session for mainland China, per mode. */
export const CHINA_PASS_METHODS = {
  usd: ['card', 'alipay'],
  wechat: ['card', 'wechat_pay'],
  cny: ['card', 'alipay', 'wechat_pay'],
} as const;

/** STRIPE_CHINA_WALLETS_TEST_COUNTRIES: staging only, like STRIPE_BRL_TEST_COUNTRIES. */
function extraChinaCountries(env: Env): Set<string> {
  return new Set(
    (env.STRIPE_CHINA_WALLETS_TEST_COUNTRIES ?? '')
      .split(',')
      .map((c) => c.trim().toUpperCase())
      .filter((c) => /^[A-Z]{2}$/.test(c)),
  );
}

/** STRIPE_CHINA_WALLETS: what mainland China is sold, or null when off. */
export function chinaWalletsMode(env: Env, forceUsd = false): ChinaWalletsMode | null {
  const value = env.STRIPE_CHINA_WALLETS?.trim().toLowerCase();
  if (value === 'cny') return forceUsd ? 'usd' : 'cny';
  if (value === 'wechat') return forceUsd ? null : 'wechat';
  return value === 'usd' ? 'usd' : null;
}

/** Whether the pass costs CNY 199 in this mode, and not its normal $29. */
export function chargesCny(mode: ChinaWalletsMode | null | undefined): boolean {
  return mode === 'wechat' || mode === 'cny';
}

const WALLETS_KEY_END = { usd: '', wechat: 'Wechat', cny: 'Cny' } as const;

/**
 * The key of a text that names the wallets, for this mode: the plain key names
 * Alipay (usd), `...Wechat` WeChat Pay and `...Cny` both. Every such text goes
 * through here, on the pages and in the emails, so none can name a wallet the
 * checkout does not take.
 */
export function walletsKey<Key extends string>(key: Key, mode: ChinaWalletsMode) {
  return `${key}${WALLETS_KEY_END[mode]}` as const;
}

/**
 * The value when it is one of mainland China's time zones, else null. Every
 * zone we send, accept or put in a link goes through here, so nothing but
 * these few names ever travels.
 */
export function mainlandTimeZone(value: unknown): string | null {
  return typeof value === 'string' && MAINLAND_TIME_ZONES.has(value) ? value : null;
}

/** This browser's time zone when it is mainland China's, else null. */
export function browserMainlandTimeZone(): string | null {
  try {
    return mainlandTimeZone(new Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return null;
  }
}

/** Whether a country code is mainland China (or a staging test country). */
export function mainlandCountry(country: string | null | undefined, env: Env): boolean {
  if (!country) return false;
  const code = country.toUpperCase();
  return CHINA_WALLETS_COUNTRIES.has(code) || extraChinaCountries(env).has(code);
}

/**
 * What this visitor is sold: null for everyone outside mainland China and
 * whenever the switch is off, otherwise the switch's mode.
 */
export function chinaWalletsFor(
  visitor: { country?: string | null; timeZone?: unknown },
  env: Env,
  forceUsd = false,
): ChinaWalletsMode | null {
  const mode = chinaWalletsMode(env, forceUsd);
  if (!mode) return null;
  return mainlandCountry(visitor.country, env) || mainlandTimeZone(visitor.timeZone) ? mode : null;
}

/**
 * The CNY price as text: ¥199 in Chinese, CN¥199 in every other language,
 * where a bare ¥ also means yen.
 */
export function cnyPassPrice(locale: string | null | undefined): string {
  return `${locale === 'zh' ? '¥' : 'CN¥'}${CNY_PASS_AMOUNT / 100}`;
}

/**
 * The wallet checkout link, for every place that shows the offer: the
 * dashboard and the emails. It carries a mainland zone itself, so the checkout
 * matches the offer the reader saw, also behind a VPN and from an email, where
 * there is no browser to ask. A plain anchor to the GET start route, like
 * every buy link.
 */
export function chinaPassHref(options: { base?: string; locale?: string | null; surface: string }): string {
  const params = new URLSearchParams({ product: PERSONAL_PASS_3M.id });
  if (options.locale && options.locale !== 'en') params.set('lang', options.locale);
  params.set('arm', CHINA_ARM);
  params.set('from', options.surface);
  params.set('tz', 'Asia/Shanghai');
  return `${options.base ?? ''}/api/stripe/checkout/start?${params.toString()}`;
}

type PassSessionParams = Pick<
  Stripe.Checkout.SessionCreateParams,
  'currency' | 'line_items' | 'allowed_payment_method_types' | 'payment_method_options' | 'adaptive_pricing'
>;

/**
 * What a wallet session changes in the ordinary pass session. Throws when the
 * pass's product cannot be read, which the caller answers like a refusal: the
 * card-only USD session.
 */
export async function chinaPassSessionParams(
  stripe: Pick<Stripe, 'prices'>,
  priceId: string,
  mode: ChinaWalletsMode,
): Promise<PassSessionParams> {
  const allowed_payment_method_types = [...CHINA_PASS_METHODS[mode]];
  // See ONE CURRENCY PER SESSION above.
  const adaptive_pricing = { enabled: false };
  if (!chargesCny(mode)) {
    return { currency: 'usd', allowed_payment_method_types, adaptive_pricing };
  }
  const { product } = await stripe.prices.retrieve(priceId);
  return {
    currency: 'cny',
    line_items: [
      {
        price_data: {
          currency: 'cny',
          unit_amount: CNY_PASS_AMOUNT,
          product: typeof product === 'string' ? product : product.id,
        },
        quantity: 1,
      },
    ],
    allowed_payment_method_types,
    payment_method_options: { wechat_pay: { client: 'web' } },
    adaptive_pricing,
  };
}

/** The wallets a created session was asked for but does not offer. */
export function missingWallets(offered: readonly string[] | null | undefined, mode: ChinaWalletsMode): string[] {
  if (!offered) return [];
  return CHINA_PASS_METHODS[mode].filter((method) => !offered.includes(method));
}
