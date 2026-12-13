#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Add one local currency option (src/lib/stripe/local-currency.ts) to the
// prices a country buys: Personal and Pro monthly/yearly, the 3-month pass,
// and each of those prices' tax-inclusive twins (found by metadata.twin_of,
// plus STRIPE_PRICE_TWINS), which is what Checkout sells while Stripe Tax is on.
//
// The generic form of scripts/stripe-brl/brl-currency-options.mjs (kept as it
// ran for Brazil). Amounts come from the country's module (jpy.ts, brl.ts), so
// code and Stripe can never disagree.
//
// DRY-RUN BY DEFAULT. `--apply` writes. `--live` targets live mode. Idempotent:
// a price that already has the right amount is skipped; a price with a
// DIFFERENT amount is reported and never touched.
//
// ONE WAY. A currency option can never be removed or changed. Check the dry
// run's amounts before `--apply --live`.
//
// `--sessions` (with `--live` or not) then creates one unpaid hosted Checkout
// session per sold monthly price and the pass, in that currency, shaped like
// production's, and prints their URLs and payment methods to look at. They
// expire unpaid by themselves.
//
// Key: STRIPE_SECRET_KEY in the environment (Prices write; Checkout Sessions
// write for --sessions), otherwise the Stripe CLI's stored key.
//
//   cd apps/web
//   node --import ./scripts/register-ts-alias.mjs scripts/stripe-local-currency/currency-options.mjs jpy [--prices file.json] [--live] [--apply] [--sessions]
// ---------------------------------------------------------------------------
import { makeStripe, modeLabel } from '../stripe-eur/lib.mjs';
import { readFileSync } from 'node:fs';
import { BRL_AMOUNTS } from '../../src/lib/stripe/brl.ts';
import { JPY_AMOUNTS } from '../../src/lib/stripe/jpy.ts';

const AMOUNTS = { brl: BRL_AMOUNTS, jpy: JPY_AMOUNTS };

function parse(argv) {
  const out = { currency: null, apply: false, live: false, sessions: false, prices: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') out.apply = true;
    else if (a === '--live') out.live = true;
    else if (a === '--sessions') out.sessions = true;
    else if (a === '--prices') out.prices = argv[++i];
    else if (!a.startsWith('-') && !out.currency) out.currency = a.toLowerCase();
    else throw new Error(`unknown argument ${a}`);
  }
  if (!AMOUNTS[out.currency]) throw new Error(`first argument: one of ${Object.keys(AMOUNTS).join(', ')}`);
  return out;
}

// Twins named in STRIPE_PRICE_TWINS ({"twinId":"originalId"}), as Vercel holds it.
function envTwins(priceId) {
  try {
    const map = JSON.parse(process.env.STRIPE_PRICE_TWINS || '{}');
    return Object.entries(map).filter(([, orig]) => orig === priceId).map(([twin]) => twin);
  } catch {
    return [];
  }
}

async function twinsOf(stripe, priceId) {
  const res = await stripe.request('GET', '/v1/prices/search', {
    query: `metadata['twin_of']:'${priceId}'`,
    limit: 10,
  });
  return [...new Set([...(res.data ?? []).map((p) => p.id), ...envTwins(priceId)])];
}

export function planFor(price, currency, amount) {
  const opt = price.currency_options?.[currency];
  if (price.currency === currency) {
    return price.unit_amount === amount ? { ok: true } : { problem: `priced in ${currency} ${price.unit_amount}, wanted ${amount}` };
  }
  if (opt) {
    if (opt.unit_amount === amount) return { ok: true };
    return { problem: `has ${currency} ${opt.unit_amount}, wanted ${amount}; not touched (options are permanent)` };
  }
  // Inclusive, like the EUR and BRL amounts: the round figure on the page is
  // what the buyer pays, whatever a future local registration would extract.
  return {
    params: {
      [`currency_options[${currency}][unit_amount]`]: String(amount),
      [`currency_options[${currency}][tax_behavior]`]: 'inclusive',
    },
  };
}

async function sessions(stripe, currency, ids) {
  const appUrl = 'https://mcpemails.com';
  const subs = ['STRIPE_PRICE_PERSONAL_MONTHLY_V2', 'STRIPE_PRICE_SOLO_MONTHLY_V2'];
  for (const env of [...subs, 'STRIPE_PRICE_PERSONAL_PASS_3M']) {
    const sub = subs.includes(env);
    const params = {
      mode: sub ? 'subscription' : 'payment',
      'line_items[0][price]': ids[env],
      'line_items[0][quantity]': '1',
      currency,
      'adaptive_pricing[enabled]': 'true',
      billing_address_collection: 'auto',
      locale: currency === 'jpy' ? 'ja' : 'auto',
      success_url: `${appUrl}/dashboard?checkout=success&currency=${currency}`,
      cancel_url: `${appUrl}/dashboard?checkout=cancelled`,
      'metadata[purpose]': `${currency}-prod-check`,
      ...(sub ? {} : { 'allowed_payment_method_types[0]': 'card', submit_type: 'pay' }),
    };
    if (sub && process.env.STRIPE_PMC_ID) params.payment_method_configuration = process.env.STRIPE_PMC_ID;
    const s = await stripe.request('POST', '/v1/checkout/sessions', params);
    console.log(`${env}: ${s.id} ${s.currency} ${s.amount_total} methods=${(s.payment_method_types ?? []).join(',')}\n  ${s.url}`);
  }
}

async function main() {
  const args = parse(process.argv.slice(2));
  const { currency } = args;
  const stripe = makeStripe({ live: args.live });
  const fromFile = args.prices ? JSON.parse(readFileSync(args.prices, 'utf8')) : {};
  console.log(`# ${currency.toUpperCase()} currency options, ${modeLabel(args.live)} mode, ${args.apply ? 'APPLY' : 'dry run'} (${stripe.transport})`);

  let failed = false;
  const ids = {};
  for (const [env, amount] of Object.entries(AMOUNTS[currency])) {
    const id = (fromFile[env] ?? process.env[env] ?? '').trim();
    if (!id) {
      console.error(`${env}: missing price id`);
      failed = true;
      continue;
    }
    ids[env] = id;
    const all = [id, ...(await twinsOf(stripe, id))];
    for (const pid of all) {
      const price = await stripe.request('GET', `/v1/prices/${pid}`, { expand: ['currency_options'] });
      const label = `${env}${pid === id ? '' : ' (twin)'} ${pid}: ${price.currency} ${price.unit_amount} ${price.tax_behavior} active=${price.active}`;
      const plan = planFor(price, currency, amount);
      if (plan.ok) { console.log(`${label} | ${currency} ${amount} ok`); continue; }
      if (plan.problem) { console.log(`${label} | PROBLEM ${plan.problem}`); failed = true; continue; }
      console.log(`${label} | ${args.apply ? 'UPDATE' : 'would update'} ${JSON.stringify(plan.params)}`);
      if (args.apply) {
        await stripe.request('POST', `/v1/prices/${pid}`, plan.params, { idempotencyKey: `${currency}-option-${pid}-${amount}` });
        const after = await stripe.request('GET', `/v1/prices/${pid}`, { expand: ['currency_options'] });
        console.log(`  now ${currency} ${after.currency_options?.[currency]?.unit_amount ?? 'none'}`);
      }
    }
  }
  if (args.sessions && !failed) await sessions(stripe, currency, ids);
  return failed ? 1 : 0;
}

if (process.argv[1]?.endsWith('currency-options.mjs')) {
  main().then((code) => process.exit(code), (err) => { console.error(err); process.exit(1); });
}
