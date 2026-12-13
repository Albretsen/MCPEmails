#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Add the BRL currency option to the prices Brazil buys (src/lib/stripe/brl.ts):
// Personal and Pro monthly/yearly, the 3-month pass, and each of those prices'
// tax-inclusive twins (found by metadata.twin_of), which is what Checkout
// actually sells while Stripe Tax is on.
//
// DRY-RUN BY DEFAULT. `--apply` writes. `--live` targets live mode. Idempotent:
// a price that already has the right BRL amount is skipped; a price with a
// DIFFERENT BRL amount is reported and never touched.
//
// ONE WAY. A currency option can never be removed or changed. Once a price has
// BRL, Stripe shows Brazilian buyers BRL on its own, so run --apply --live
// only after the code that adds the Pix mandate is deployed.
//
// Key: STRIPE_SECRET_KEY in the environment (a write key: Prices write),
// otherwise the Stripe CLI's stored key.
//
//   cd apps/web
//   node scripts/stripe-brl/brl-currency-options.mjs [--prices file.json] [--live] [--apply]
// ---------------------------------------------------------------------------
import { makeStripe, modeLabel, parseArgs } from '../stripe-eur/lib.mjs';
import { readFileSync } from 'node:fs';
import { BRL_AMOUNTS } from '../../src/lib/stripe/brl.ts';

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

function planFor(price, amount) {
  const brl = price.currency_options?.brl;
  if (brl) {
    if (brl.unit_amount === amount) return { ok: true };
    return { problem: `has brl ${brl.unit_amount}, wanted ${amount}; not touched (options are permanent)` };
  }
  const params = { [`currency_options[brl][unit_amount]`]: String(amount) };
  // Inclusive, like the EUR amounts: the round reais on the page is what the
  // buyer pays, whatever a future Brazilian registration would extract.
  params['currency_options[brl][tax_behavior]'] = 'inclusive';
  return { params };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const stripe = makeStripe({ live: args.live });
  const fromFile = args.prices ? JSON.parse(readFileSync(args.prices, 'utf8')) : {};
  console.log(`# BRL currency options, ${modeLabel(args.live)} mode, ${args.apply ? 'APPLY' : 'dry run'} (${stripe.transport})`);

  let failed = false;
  for (const [env, amount] of Object.entries(BRL_AMOUNTS)) {
    const id = (fromFile[env] ?? process.env[env] ?? '').trim();
    if (!id) {
      console.error(`${env}: missing price id`);
      failed = true;
      continue;
    }
    const ids = [id, ...(await twinsOf(stripe, id))];
    for (const pid of ids) {
      const price = await stripe.request('GET', `/v1/prices/${pid}`, { expand: ['currency_options'] });
      const label = `${env}${pid === id ? '' : ' (twin)'} ${pid}: ${price.currency} ${price.unit_amount} ${price.tax_behavior} active=${price.active}`;
      const plan = planFor(price, amount);
      if (plan.ok) { console.log(`${label} | brl ${amount} ok`); continue; }
      if (plan.problem) { console.log(`${label} | PROBLEM ${plan.problem}`); failed = true; continue; }
      console.log(`${label} | ${args.apply ? 'UPDATE' : 'would update'} ${JSON.stringify(plan.params)}`);
      if (args.apply) {
        await stripe.request('POST', `/v1/prices/${pid}`, plan.params, { idempotencyKey: `brl-option-${pid}-${amount}` });
        const after = await stripe.request('GET', `/v1/prices/${pid}`, { expand: ['currency_options'] });
        console.log(`  now brl ${after.currency_options?.brl?.unit_amount ?? 'none'}`);
      }
    }
  }
  return failed ? 1 : 0;
}

main().then((code) => process.exit(code), (err) => { console.error(err); process.exit(1); });
