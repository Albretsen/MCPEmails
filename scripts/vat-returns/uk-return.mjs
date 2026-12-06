#!/usr/bin/env node
// UK VAT return (MTD, 9 boxes) for one VAT period. Linear MCPE-27/MCPE-30.
// Read-only: lists Stripe charges, writes files outside the repo.
//
//   node scripts/vat-returns/uk-return.mjs --from 2027-01-01 --to 2027-03-31 \
//     --registered-from 2027-01-01
//
// Options:
//   --from / --to DATE         the period HMRC set (inclusive dates)
//   --registered-from DATE     UK VAT registration effective date; sales
//                              before it are never on a return (default --from)
//   --box4 N                   UK VAT reclaimed on purchases, GBP (default 0)
//   --box7 N                   purchases excluding VAT, GBP (default 0)
//   --out DIR                  default: ~/Documents/mcpemails-vat/uk-<from>_<to>
//
// UK consumer sales only (customer in GB or the Isle of Man, no verified GB
// VAT number). Non-GBP charges convert at HMRC's monthly rate for the month
// of the sale. Refunds made in the period reduce this period (UK credit-note
// rule), whatever period the sale was in.

import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { buildUkReturn, csv, isoDay, money, monthOf, renderUkMarkdown } from './lib.mjs';
import { hmrcMonthlyRates, listCharges } from './fetch.mjs';
import { assertOutsideRepo, parseArgs } from './cli-util.mjs';

const args = parseArgs(process.argv.slice(2));
if (!args.from || !args.to) {
  process.stderr.write('usage: uk-return.mjs --from YYYY-MM-DD --to YYYY-MM-DD [--registered-from DATE] [--box4 N] [--box7 N]\n');
  process.exit(2);
}
const registeredFrom = args['registered-from'] ?? args.from;
const outDir = args.out ?? join(homedir(), 'Documents', 'mcpemails-vat', `uk-${args.from}_${args.to}`);
assertOutsideRepo(outDir);
const log = (m) => process.stderr.write(`${m}\n`);

const fromS = Math.floor(new Date(`${registeredFrom}T00:00:00Z`).getTime() / 1000);
const toS = Math.floor(new Date(`${args.to}T00:00:00Z`).getTime() / 1000) + 86400;
const charges = await listCharges(fromS, toS, log);

const months = new Set(charges.filter((c) => c.currency !== 'gbp').map((c) => monthOf(new Date(c.created * 1000))));
const fxMonthly = {};
for (const m of months) fxMonthly[m] = await hmrcMonthlyRates(m);

const ret = buildUkReturn({
  charges, from: args.from, to: args.to, registeredFrom, fxMonthly,
  box4: Number(args.box4 ?? 0), box7: Number(args.box7 ?? 0),
});
const provisional = Date.now() < toS * 1000 ? `period not finished (run ${isoDay(new Date())})` : null;

mkdirSync(outDir, { recursive: true });
const generatedAt = new Date().toISOString();
const md = renderUkMarkdown(ret, { generatedAt, provisional });
writeFileSync(join(outDir, 'return.md'), md);
writeFileSync(join(outDir, 'lines.csv'), csv(ret.lines.map((l) => ({
  day: l.day, charge: l.charge, customer: l.customer, kind: l.reduction ?? 'sale', currency: l.currency,
  gross: money(l.gross), gross_gbp: money(l.grossGbp), vat_gbp: money(l.vatGbp), vat_source: l.vatSource,
})), ['day', 'charge', 'customer', 'kind', 'currency', 'gross', 'gross_gbp', 'vat_gbp', 'vat_source']));
writeFileSync(join(outDir, 'summary.json'), `${JSON.stringify({ ...ret, lines: undefined, generatedAt, provisional }, null, 2)}\n`);
process.stdout.write(md);
log(`\nwrote ${outDir}`);
