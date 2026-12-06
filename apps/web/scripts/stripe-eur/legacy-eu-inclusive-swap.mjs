#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Move every billing EU subscription onto the USD inclusive twins made by
// legacy-eu-inclusive-twins.mjs, with proration_behavior=none, and turn on
// automatic_tax for it. The subscriber keeps paying the same amount; Stripe
// Tax extracts the VAT from it. Runbook: docs/RUNBOOK-eur-launch.md.
//
// GUARDS
//   - Refuses --apply while the account has zero active Stripe Tax
//     registrations, and skips any subscription whose country no registration
//     covers (a non-Union OSS registration covers all 27).
//   - Skips a subscription whose customer Stripe Tax cannot locate
//     (customer.tax.automatic_tax not `supported`): turning automatic_tax on
//     for it would fail.
//   - Skips a subscription with a schedule, or with any item that has no twin
//     (never half-swapped).
//   - The STRIPE_PRICE_TWINS env with the same mapping must be live in the web
//     app BEFORE --apply, or the webhook cannot resolve the twin prices.
//
// --all (MCPE-28, 2026-12-06): every billing MCPEmails subscription, whatever
// the country, with the mapping from `legacy-eu-inclusive-twins.mjs --all`
// (default ../../Documents/stripe/inclusive-twins.<mode>.json). Zero
// registrations is allowed then: Stripe Tax calculates 0 until a registration
// exists, and the amount stays the same either way, so nobody needs a second
// swap when the OSS or UK number arrives. A customer Stripe Tax cannot locate
// is still skipped (automatic_tax would refuse the update). Every planned swap
// is checked to bill the same amount in the subscription's currency before
// it is sent, and every applied one is checked to keep its renewal date.
//
// DRY-RUN BY DEFAULT. Prints counts only, never names, emails or ids of
// customers. `--apply --live` executes in live mode.
//
//   node scripts/stripe-eur/legacy-eu-inclusive-swap.mjs --twins ../../Documents/stripe/legacy-eu-twins.live.json --prices ... --live
// ---------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  EU_COUNTRIES,
  REPO_ROOT,
  coveredCountries,
  listAll,
  loadBillingSubscriptions,
  loadCatalogueIds,
  loadPriceEnv,
  makeStripe,
  modeLabel,
  parseArgs,
  planSwap,
} from './lib.mjs';

function bump(map, key) {
  map[key] = (map[key] ?? 0) + 1;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Usage: legacy-eu-inclusive-swap.mjs [--all] [--twins mapping.json] [--prices file.json] [--live] [--apply]');
    return 0;
  }
  const stripe = makeStripe({ live: args.live });
  console.log(`# Legacy EU inclusive swap, ${modeLabel(args.live)} mode, ${args.apply ? 'APPLY' : 'dry run'} (${stripe.transport})`);

  const twinsFile = args.twins ?? resolve(REPO_ROOT, 'Documents', 'stripe', `${args.all ? 'inclusive-twins' : 'legacy-eu-twins'}.${args.live ? 'live' : 'test'}.json`);
  const mapping = JSON.parse(readFileSync(twinsFile, 'utf8'));
  const placeholders = Object.keys(mapping).filter((k) => !k.startsWith('price_'));
  if (placeholders.length && args.apply) {
    console.error('The twin mapping is from a dry run (placeholder ids). Run the twins script with --apply first.');
    return 2;
  }
  const originalByTwin = new Map(Object.entries(mapping));
  const twinByOriginal = new Map(Object.entries(mapping).map(([twin, original]) => [original, twin]));

  const registrations = await listAll(stripe, '/v1/tax/registrations', { status: 'active' });
  const covered = coveredCountries(registrations);
  console.log(`active Stripe Tax registrations: ${registrations.length}`);
  if (registrations.length === 0 && !args.all) {
    if (args.apply) {
      console.error('Refusing to apply: no active Stripe Tax registrations. Add oss_non_union first (runbook step 3).');
      return 2;
    }
    console.log('WARNING: no registrations yet; counting as if every EU country were covered.');
    for (const c of EU_COUNTRIES) covered.add(c);
  }

  const catalogue = await loadCatalogueIds(loadPriceEnv(args.prices));
  const rows = await loadBillingSubscriptions(stripe, catalogue, originalByTwin);

  // Every twin with its currency options, to prove each swap bills the same
  // amount in the subscription's own currency before anything is sent.
  const twinPrice = new Map();
  for (const twinId of originalByTwin.keys()) {
    if (!twinId.startsWith('price_')) continue;
    twinPrice.set(twinId, await stripe.request('GET', `/v1/prices/${twinId}`, { expand: ['currency_options'] }));
  }
  const amountIn = (price, currency) =>
    price.currency === currency ? price.unit_amount : price.currency_options?.[currency]?.unit_amount ?? null;
  // A subscription lists its prices WITHOUT currency options, so an EUR
  // subscription's original amount is read from the price itself.
  const originalPrice = new Map();
  const withOptions = async (price) => {
    if (price.currency_options) return price;
    if (!originalPrice.has(price.id)) {
      originalPrice.set(price.id, await stripe.request('GET', `/v1/prices/${price.id}`, { expand: ['currency_options'] }));
    }
    return originalPrice.get(price.id);
  };

  const counts = { billingSubs: rows.length, inScope: 0, eu: 0, toSwap: 0, swapped: 0, failed: 0, renewalMoved: 0 };
  const skipped = {};
  const currencyCount = {};
  const countrySource = {};
  const taxStatus = {};
  for (const { sub, customer, country, source } of rows) {
    const isEu = !!country && EU_COUNTRIES.has(country);
    if (!args.all && !isEu) continue;
    if (isEu) counts.eu++;
    counts.inScope++;
    bump(countrySource, source);
    if (!args.all && !covered.has(country)) {
      bump(skipped, 'country_not_registered');
      continue;
    }
    const automaticTax = customer?.tax?.automatic_tax ?? 'unknown';
    bump(taxStatus, automaticTax);
    // `not_collecting` = located, no registration there yet: fine under --all.
    const locatable = args.all ? ['supported', 'not_collecting'].includes(automaticTax) : automaticTax === 'supported';
    if ((registrations.length > 0 || args.all) && !locatable) {
      bump(skipped, `tax_location_${automaticTax}`);
      continue;
    }
    const plan = planSwap(sub, { twinByOriginal, originalByTwin, catalogue });
    if (plan.action === 'skip') {
      bump(skipped, plan.reason);
      continue;
    }
    // Same amount in the subscription's currency, item by item. A twin that
    // is not loaded (dry run) is checked against the original's own amount.
    const byItem = new Map();
    for (const it of sub.items?.data ?? []) {
      byItem.set(it.id, sub.currency === it.price?.currency ? it.price : await withOptions(it.price));
    }
    const mismatch = plan.items.some((it) => {
      const from = byItem.get(it.id);
      const to = twinPrice.get(it.price);
      if (!to) return args.apply;
      return amountIn(from, sub.currency) == null || amountIn(from, sub.currency) !== amountIn(to, sub.currency) ||
        from.recurring?.interval !== to.recurring?.interval ||
        (from.recurring?.interval_count ?? 1) !== (to.recurring?.interval_count ?? 1);
    });
    if (mismatch) {
      bump(skipped, 'amount_would_change');
      continue;
    }
    counts.toSwap++;
    bump(currencyCount, sub.currency);
    if (!args.apply) continue;
    const params = { proration_behavior: 'none', 'automatic_tax[enabled]': 'true' };
    plan.items.forEach((it, i) => {
      params[`items[${i}][id]`] = it.id;
      params[`items[${i}][price]`] = it.price;
    });
    try {
      const updated = await stripe.request('POST', `/v1/subscriptions/${sub.id}`, params, {
        idempotencyKey: `${args.all ? 'incl' : 'eu'}-swap-${sub.id}-${plan.items.map((it) => it.price).join('-')}`,
      });
      counts.swapped++;
      const periodEnd = (s) => s.items?.data?.[0]?.current_period_end ?? s.current_period_end;
      if (periodEnd(updated) !== periodEnd(sub) || updated.billing_cycle_anchor !== sub.billing_cycle_anchor) {
        counts.renewalMoved++;
        console.error('  a swap moved the renewal date (check by hand)');
      }
    } catch (err) {
      counts.failed++;
      console.error(`  a swap failed: ${err.message.replace(/sub_[A-Za-z0-9]+|cus_[A-Za-z0-9]+/g, '<id>')}`);
    }
  }

  console.log(`country source (subs in scope): ${JSON.stringify(countrySource)}`);
  console.log(`Stripe Tax customer location status (subs in scope): ${JSON.stringify(taxStatus)}`);
  console.log(`skipped: ${JSON.stringify(skipped)}`);
  console.log(`to swap by currency: ${JSON.stringify(currencyCount)}`);
  console.log(`SUMMARY ${JSON.stringify(counts)}`);
  return counts.failed ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err.message.replace(/sub_[A-Za-z0-9]+|cus_[A-Za-z0-9]+/g, '<id>'));
    process.exit(1);
  },
);
