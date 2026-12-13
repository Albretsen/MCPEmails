#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Add the INR currency option to the prices India buys (src/lib/stripe/inr.ts):
// Personal and Pro monthly/yearly, the 3-month pass, and each of those prices'
// tax-inclusive twins (found by metadata.twin_of), which is what Checkout
// actually sells while Stripe Tax is on.
//
// DRY-RUN BY DEFAULT. `--apply` writes. `--live` targets live mode. Idempotent:
// a price that already has the right INR amount is skipped; a price with a
// DIFFERENT INR amount is reported and never touched.
//
// ONE WAY. A currency option can never be removed or changed. Once a price has
// INR, Stripe shows Indian buyers INR on its own, so run --apply --live
// only after the owner has approved India pricing (a regional discount is his call).
//
// Key: STRIPE_SECRET_KEY in the environment (a write key: Prices write),
// otherwise the Stripe CLI's stored key.
//
//   cd apps/web
//   node --import ./scripts/register-ts-alias.mjs scripts/stripe-inr/inr-currency-options.mjs [--prices file.json] [--live] [--apply] [--owner-approved]
// ---------------------------------------------------------------------------
import { makeStripe, modeLabel, parseArgs } from '../stripe-eur/lib.mjs';
import { readFileSync } from 'node:fs';
import { INR_AMOUNTS } from '../../src/lib/stripe/inr.ts';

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
  const inr = price.currency_options?.inr;
  if (inr) {
    if (inr.unit_amount === amount) return { ok: true };
    return { problem: `has inr ${inr.unit_amount}, wanted ${amount}; not touched (options are permanent)` };
  }
  const params = { [`currency_options[inr][unit_amount]`]: String(amount) };
  // Inclusive, like the EUR amounts: the round rupees on the page is what the
  // buyer pays, whatever a future Indian GST registration would extract.
  params['currency_options[inr][tax_behavior]'] = 'inclusive';
  return { params };
}

async function main() {
  const ownerApproved = process.argv.includes('--owner-approved');
  const args = parseArgs(process.argv.slice(2).filter((a) => a !== '--owner-approved'));
  // Live INR options ARE the India launch (Stripe localizes Indian buyers by
  // itself once they exist), so a live write needs a second, explicit flag.
  if (args.live && args.apply && !ownerApproved) {
    console.error('Refusing --live --apply without --owner-approved: live INR prices launch India pricing.');
    return 1;
  }
  const stripe = makeStripe({ live: args.live });
  const fromFile = args.prices ? JSON.parse(readFileSync(args.prices, 'utf8')) : {};
  console.log(`# INR currency options, ${modeLabel(args.live)} mode, ${args.apply ? 'APPLY' : 'dry run'} (${stripe.transport})`);

  let failed = false;
  for (const [env, amount] of Object.entries(INR_AMOUNTS)) {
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
      if (plan.ok) { console.log(`${label} | inr ${amount} ok`); continue; }
      if (plan.problem) { console.log(`${label} | PROBLEM ${plan.problem}`); failed = true; continue; }
      console.log(`${label} | ${args.apply ? 'UPDATE' : 'would update'} ${JSON.stringify(plan.params)}`);
      if (args.apply) {
        await stripe.request('POST', `/v1/prices/${pid}`, plan.params, { idempotencyKey: `inr-option-${pid}-${amount}` });
        const after = await stripe.request('GET', `/v1/prices/${pid}`, { expand: ['currency_options'] });
        console.log(`  now inr ${after.currency_options?.inr?.unit_amount ?? 'none'}`);
      }
    }
  }
  return failed ? 1 : 0;
}

main().then((code) => process.exit(code), (err) => { console.error(err); process.exit(1); });
