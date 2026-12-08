// Network side of the VAT return scripts: Stripe (read-only) and exchange
// rates. Kept apart from lib.mjs so the tests never touch the network.
//
// Stripe access, in order:
//   1. STRIPE_API_KEY in the environment (a read-only rk_live key is enough);
//   2. otherwise the Stripe CLI (`stripe get --live`), which uses the key the
//      CLI stores for the default profile.
// Every call only reads. The API version is pinned so the field names in
// lib.mjs (charge.invoice, invoice.total_tax_amounts) stay valid.

import { spawnSync } from 'node:child_process';
import { parseEcbCsv, parseHmrcMonthlyCsv, pickEcbRate } from './lib.mjs';

export const STRIPE_VERSION = '2024-06-20';

const CHARGE_EXPAND = [
  'data.customer',
  'data.customer.tax_ids',
  'data.customer.tax',
  'data.invoice',
  'data.invoice.total_tax_amounts.tax_rate',
  'data.refunds',
  'data.dispute',
];

async function stripeGet(path, params, expand) {
  const key = process.env.STRIPE_API_KEY;
  if (key) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) qs.append(k, String(v));
    for (const e of expand) qs.append('expand[]', e);
    const res = await fetch(`https://api.stripe.com${path}?${qs}`, {
      headers: { Authorization: `Bearer ${key}`, 'Stripe-Version': STRIPE_VERSION },
    });
    const body = await res.json();
    if (body.error) throw new Error(`Stripe: ${body.error.message}`);
    return body;
  }
  const args = ['get', path, '--live', '--stripe-version', STRIPE_VERSION];
  for (const [k, v] of Object.entries(params)) args.push('-d', `${k}=${v}`);
  for (const e of expand) args.push('-e', e);
  const r = spawnSync('stripe', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new Error(`stripe CLI not usable (${r.error.message}); set STRIPE_API_KEY to a read-only live key`);
  let body;
  try {
    body = JSON.parse(r.stdout);
  } catch {
    throw new Error(`stripe CLI returned no JSON: ${(r.stderr || r.stdout).slice(0, 300)}`);
  }
  if (body.error) throw new Error(`Stripe: ${body.error.message}`);
  return body;
}

// All charges created in [fromSec, toSec), oldest first.
export async function listCharges(fromSec, toSec, log = () => {}) {
  const out = [];
  let after = null;
  for (;;) {
    const params = { limit: 100, 'created[gte]': fromSec, 'created[lt]': toSec };
    if (after) params.starting_after = after;
    const page = await stripeGet('/v1/charges', params, CHARGE_EXPAND);
    out.push(...page.data);
    log(`  fetched ${out.length} charges`);
    if (!page.has_more || !page.data.length) break;
    after = page.data[page.data.length - 1].id;
  }
  return out.sort((a, b) => a.created - b.created);
}

// ECB reference rates (units per EUR) for the Revenue rule: the rate on the
// quarter's last day, or the next day one was published. Returns
// { rates: { CUR: rate }, used: { CUR: { day, rate } }, provisional }.
export async function ecbRatesForQuarterEnd(currencies, lastDay) {
  const need = [...new Set(currencies.map((c) => c.toUpperCase()))].filter((c) => c !== 'EUR');
  if (!need.length) return { rates: {}, used: {}, provisional: null };
  const end = new Date(`${lastDay}T00:00:00Z`);
  const to = new Date(end.getTime() + 14 * 86400000).toISOString().slice(0, 10);
  // Dry runs before the quarter ends still need the latest published rate.
  const anchor = Math.min(end.getTime(), Date.now());
  const from = new Date(anchor - 14 * 86400000).toISOString().slice(0, 10);
  const url = `https://data-api.ecb.europa.eu/service/data/EXR/D.${need.join('+')}.EUR.SP00.A?startPeriod=${from}&endPeriod=${to}&format=csvdata`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`ECB ${res.status} for ${url}`);
  const series = parseEcbCsv(await res.text());
  const rates = {};
  const used = {};
  let provisional = null;
  for (const c of need) {
    let pick = pickEcbRate(series[c], lastDay);
    if (!pick) {
      // Quarter not over yet (dry run): use the latest published rate.
      const days = Object.keys(series[c] ?? {}).sort();
      if (!days.length) throw new Error(`ECB has no ${c} rate near ${lastDay}`);
      pick = { day: days[days.length - 1], rate: series[c][days[days.length - 1]] };
      provisional = `ECB rate for ${lastDay} not published yet; used the latest (${pick.day}). Re-run after ${lastDay}.`;
    }
    rates[c] = pick.rate;
    used[c] = pick;
  }
  return { rates, used, provisional };
}

// HMRC monthly exchange rates (units per GBP) for one month 'YYYY-MM'.
export async function hmrcMonthlyRates(month) {
  const url = `https://www.trade-tariff.service.gov.uk/api/v2/exchange_rates/files/monthly_csv_${month}.csv`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HMRC rates ${res.status} for ${month}`);
  return parseHmrcMonthlyCsv(await res.text());
}

// VIES check for one EU VAT number. { valid, error } where error is
// 'unavailable' when the member state's service is down (retry later).
export async function viesCheck(cc, number) {
  try {
    const res = await fetch('https://ec.europa.eu/taxation_customs/vies/rest-api/check-vat-number', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ countryCode: cc, vatNumber: number }),
    });
    const body = await res.json();
    if (body.valid === true) return { valid: true, error: null };
    if (body.errorWrappers || body.actionSucceed === false) return { valid: false, error: 'unavailable' };
    return { valid: false, error: 'not valid' };
  } catch {
    return { valid: false, error: 'unavailable' };
  }
}

// Look up every unverified id that maps to a VAT number, once each.
export async function viesAnswersFor(charges, vatCandidate, log = () => {}) {
  const seen = new Map();
  for (const ch of charges) {
    for (const t of ch.customer?.tax_ids?.data ?? []) {
      if (t.verification?.status === 'verified') continue;
      const c = vatCandidate(t);
      if (c) seen.set(`${c.cc}${c.number}`, c);
    }
  }
  const answers = {};
  for (const [k, c] of seen) {
    answers[k] = await viesCheck(c.cc, c.number);
    log(`  VIES ${k}: ${answers[k].valid ? 'valid' : answers[k].error}`);
  }
  return answers;
}
