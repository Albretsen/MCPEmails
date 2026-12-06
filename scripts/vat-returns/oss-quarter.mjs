#!/usr/bin/env node
// EU non-Union OSS return (Ireland, ROS) for one calendar quarter.
// Linear MCPE-30. Read-only: lists Stripe charges, writes files outside the
// repo, changes nothing anywhere.
//
//   node scripts/vat-returns/oss-quarter.mjs --quarter 2026Q4
//
// Options:
//   --quarter 2026Q4        default: the current quarter
//   --scheme-start DATE     first day covered by the OSS registration (2026-11-01)
//   --out DIR               default: ~/Documents/mcpemails-vat/oss-<quarter>
//
// Writes return.md (the ROS table + what to check), rows.csv, lines.csv (one
// row per charge), excluded.csv and summary.json. Customer ids stay in those
// files, which is why they never go in the repo.

import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  applyVies, buildOssReturn, csv, vatCandidate, money, quarterBounds, quarterOf, renderOssMarkdown, isoDay,
} from './lib.mjs';
import { ecbRatesForQuarterEnd, listCharges, viesAnswersFor } from './fetch.mjs';
import { assertOutsideRepo, parseArgs } from './cli-util.mjs';

const args = parseArgs(process.argv.slice(2));
const quarter = args.quarter ?? quarterOf(new Date());
const schemeStart = args['scheme-start'] ?? '2026-11-01';
const q = quarterBounds(quarter);
const outDir = args.out ?? join(homedir(), 'Documents', 'mcpemails-vat', `oss-${q.label}`);
assertOutsideRepo(outDir);

const log = (m) => process.stderr.write(`${m}\n`);
log(`OSS ${q.label}: charges from ${schemeStart} to ${isoDay(q.end)} (exclusive)`);
const fromS = Math.floor(new Date(`${schemeStart}T00:00:00Z`).getTime() / 1000);
const charges = await listCharges(fromS, Math.floor(q.end.getTime() / 1000), log);

// Business ids Stripe could not verify: ask VIES directly.
applyVies(charges, await viesAnswersFor(charges, vatCandidate, log));

// ECB rates for this quarter and for every earlier quarter a refund may
// correct (each correction uses its own quarter's rate).
const byQuarter = {};
for (const ch of charges) (byQuarter[quarterOf(new Date(ch.created * 1000))] ??= new Set()).add(ch.currency.toUpperCase());
byQuarter[q.label] ??= new Set();
const fx = {};
let fxUsed = {};
let provisional = null;
for (const [ql, curs] of Object.entries(byQuarter)) {
  const r = await ecbRatesForQuarterEnd([...curs], quarterBounds(ql).lastDay);
  fx[ql] = r.rates;
  if (ql === q.label) { fxUsed = r.used; provisional = r.provisional; }
}

const ret = buildOssReturn({ charges, quarter: q.label, schemeStart, fx });
if (Date.now() < q.end.getTime()) {
  provisional = `quarter not finished (run ${isoDay(new Date())}): sales after today are missing. ${provisional ?? ''}`.trim();
}

mkdirSync(outDir, { recursive: true });
const generatedAt = new Date().toISOString();
const md = renderOssMarkdown(ret, { fxUsed, provisional, generatedAt });
writeFileSync(join(outDir, 'return.md'), md);
writeFileSync(join(outDir, 'rows.csv'), csv(ret.rows.map((r) => ({
  member_state: r.country, name: r.name, rate_type: r.rateType, rate: r.rate,
  taxable_eur: money(r.taxable), vat_eur: money(r.vat), gross_eur: money(r.gross), charges: r.count,
})), ['member_state', 'name', 'rate_type', 'rate', 'taxable_eur', 'vat_eur', 'gross_eur', 'charges']));
writeFileSync(join(outDir, 'lines.csv'), csv(ret.lines.map((l) => ({
  day: l.day, charge: l.charge, customer: l.customer, country: l.country, country_source: l.countrySource,
  currency: l.currency, gross: money(l.gross), refunded_in_period: money(l.refundedInPeriod),
  net_of_refunds: money(l.netOfRefunds), rate: l.rate, vat: money(l.vatOfNet), vat_source: l.vatSource,
})), ['day', 'charge', 'customer', 'country', 'country_source', 'currency', 'gross', 'refunded_in_period', 'net_of_refunds', 'rate', 'vat', 'vat_source']));
writeFileSync(join(outDir, 'excluded.csv'), csv(ret.excluded.map((e) => ({
  day: e.day, charge: e.charge, customer: e.customer, country: e.country, currency: e.currency, gross: money(e.gross), reason: e.excluded,
})), ['day', 'charge', 'customer', 'country', 'currency', 'gross', 'reason']));
writeFileSync(join(outDir, 'summary.json'), `${JSON.stringify({
  quarter: ret.quarter, periodStart: ret.periodStart, periodEnd: ret.periodEnd, due: ret.due,
  generatedAt, provisional, fxUsed, totals: ret.totals,
  rows: ret.rows.map(({ byCurrency, ...r }) => r), corrections: ret.corrections,
  warnings: ret.warnings, excludedCount: ret.excluded.length, pending: ret.pending,
}, null, 2)}\n`);

process.stdout.write(md);
log(`\nwrote ${outDir}`);
