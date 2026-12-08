// node --test scripts/vat-returns/lib.test.mjs
// Fixtures are made-up Stripe charges in the shape the CLI fetches
// (API version 2024-06-20, customer/invoice/refunds expanded).

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyVies, buildOssReturn, buildUkReturn, chargeVat, classifyCustomer, csv, euRateFor,
  inclusiveVat, parseEcbCsv, parseHmrcMonthlyCsv, pickEcbRate, quarterBounds, renderOssMarkdown,
  renderUkMarkdown, resolveCountry, vatCandidate, vatTerritory,
} from './lib.mjs';

const ts = (iso) => Math.floor(new Date(iso).getTime() / 1000);
let n = 0;

function charge({
  day = '2026-11-15', amount = 1500, currency = 'eur', country = 'DE', postal = null,
  card = null, taxIds = [], invoice = null, refunds = [], status = 'succeeded', dispute = null,
  amountRefunded = null, taxLocation = country,
} = {}) {
  n += 1;
  return {
    id: `ch_${n}`,
    created: ts(`${day}T12:00:00Z`),
    amount,
    currency,
    status,
    amount_refunded: amountRefunded ?? refunds.reduce((s, r) => s + r.amount, 0),
    billing_details: { address: { country, postal_code: postal } },
    payment_method_details: card ? { type: 'card', card: { country: card } } : { type: 'link' },
    customer: {
      id: `cus_${n}`,
      address: { country, postal_code: postal },
      tax: taxLocation ? { location: { country: taxLocation, source: 'billing_address' } } : null,
      tax_ids: { data: taxIds },
      tax_exempt: 'none',
    },
    invoice,
    refunds: { data: refunds.map((r, i) => ({ id: `re_${n}_${i}`, status: 'succeeded', ...r, created: ts(`${r.day}T12:00:00Z`) })) },
    dispute,
  };
}

const FX_Q4 = { '2026Q4': { USD: 1.08, GBP: 0.84 } };

test('quarter bounds and due dates', () => {
  const q = quarterBounds('2026Q4');
  assert.equal(q.lastDay, '2026-12-31');
  assert.equal(q.due, '2027-01-31');
  assert.equal(quarterBounds('2027q1').due, '2027-04-30');
  assert.equal(quarterBounds('2027Q2').due, '2027-07-31');
  assert.equal(quarterBounds('2027-Q3').due, '2027-10-31');
  assert.throws(() => quarterBounds('2026-12'));
});

test('rate table follows effective dates', () => {
  assert.equal(euRateFor('DE', '2026-11-01'), 19);
  assert.equal(euRateFor('EE', '2025-06-30'), 22);
  assert.equal(euRateFor('EE', '2025-07-01'), 24);
  assert.equal(euRateFor('FI', '2026-11-01'), 25.5);
  assert.equal(euRateFor('RO', '2026-11-01'), 21);
  assert.equal(euRateFor('NO', '2026-11-01'), null);
});

test('VAT inside an inclusive price', () => {
  assert.equal(inclusiveVat(1500, 19), 239); // 15.00 incl 19% -> 2.39
  assert.equal(inclusiveVat(900, 25.5), 183);
  assert.equal(inclusiveVat(1500, 20), 250);
});

test('Stripe Tax amounts win over the formula, scaled to the part paid', () => {
  const inv = { amount_paid: 1500, total: 1500, total_tax_amounts: [{ amount: 240, inclusive: true, tax_rate: { percentage: 19 } }] };
  const c = charge({ invoice: inv });
  assert.deepEqual(chargeVat(c, 19), { vat: 240, source: 'stripe_tax', stripeRate: 19, inclusive: true });
  const half = charge({ amount: 750, invoice: inv });
  assert.equal(chargeVat(half, 19).vat, 120);
  assert.equal(chargeVat(charge(), 19).source, 'inclusive_formula');
});

test('country: Stripe tax location first, conflicts reported', () => {
  const c = charge({ country: 'NL', card: 'BE' });
  const r = resolveCountry(c);
  assert.equal(r.country, 'NL');
  assert.equal(r.source, 'stripe_tax_location');
  assert.ok(r.conflicts.some((x) => x === 'card_country=BE'));
  const cardOnly = charge({ country: null, card: 'AT', taxLocation: null });
  cardOnly.billing_details.address = null;
  cardOnly.customer.address = null;
  assert.equal(resolveCountry(cardOnly).country, 'AT');
});

test('special territories', () => {
  assert.equal(vatTerritory('ES', '38001').outside.includes('Canary'), true);
  assert.equal(vatTerritory('ES', '28001').outside, null);
  assert.equal(vatTerritory('FI', '22100').outside.includes('Aland'), true);
  assert.equal(vatTerritory('MC', null).country, 'FR');
  assert.equal(vatTerritory('IM', null).country, 'GB');
});

test('B2B only with a verified VAT id', () => {
  const ok = charge({ taxIds: [{ type: 'eu_vat', value: 'DE123456789', verification: { status: 'verified' } }] });
  assert.equal(classifyCustomer(ok).b2b, true);
  const unv = charge({ taxIds: [{ type: 'eu_vat', value: 'DE1', verification: { status: 'pending' } }] });
  assert.equal(classifyCustomer(unv).b2b, false);
  assert.match(classifyCustomer(unv).warning, /did not verify/);
  const cif = charge({ taxIds: [{ type: 'es_cif', value: 'B12345678', verification: { status: 'unavailable' } }] });
  assert.match(classifyCustomer(cif).warning, /es_cif/);
});

test('VIES candidates from national business ids', () => {
  assert.deepEqual(vatCandidate({ type: 'eu_vat', value: 'IT 01234567890' }), { cc: 'IT', number: '01234567890' });
  assert.deepEqual(vatCandidate({ type: 'eu_vat', value: 'EL123456789' }), { cc: 'EL', number: '123456789' });
  assert.deepEqual(vatCandidate({ type: 'es_cif', value: 'B12345674' }), { cc: 'ES', number: 'B12345674' });
  assert.deepEqual(vatCandidate({ type: 'pl_nip', value: '123-456-78-90' }), { cc: 'PL', number: '1234567890' });
  // SIREN 404833048 -> key (12 + 3 * (404833048 % 97)) % 97 = 83
  assert.deepEqual(vatCandidate({ type: 'fr_siret', value: '40483304800022' }), { cc: 'FR', number: '83404833048' });
  assert.equal(vatCandidate({ type: 'us_ein', value: '12-3456789' }), null);
});

test('VIES answers turn a national id into B2B, or confirm B2C', () => {
  const a = charge({ country: 'ES', taxIds: [{ type: 'es_cif', value: 'B12345674', verification: { status: 'unavailable' } }] });
  const b = charge({ country: 'IT', taxIds: [{ type: 'eu_vat', value: 'IT01234567890', verification: { status: 'unverified' } }] });
  applyVies([a, b], { ESB12345674: { valid: true, error: null }, IT01234567890: { valid: false, error: 'not valid' } });
  assert.equal(classifyCustomer(a).b2b, true);
  assert.match(classifyCustomer(a).note, /VIES/);
  assert.equal(classifyCustomer(b).b2b, false);
  assert.match(classifyCustomer(b).warning, /VIES says not valid/);
});

test('ECB parsing and the next-publication-day rule', () => {
  const s = parseEcbCsv([
    'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE',
    'EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-12-30,1.0811',
    'EXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2027-01-04,1.0799',
  ].join('\n'));
  assert.deepEqual(pickEcbRate(s.USD, '2026-12-30'), { day: '2026-12-30', rate: 1.0811 });
  // Nothing on 12-31 or 01-01: the next publication is used, not the day before.
  assert.deepEqual(pickEcbRate(s.USD, '2026-12-31'), { day: '2027-01-04', rate: 1.0799 });
});

test('HMRC monthly CSV', () => {
  const r = parseHmrcMonthlyCsv([
    'Country/Territories,Currency,Currency Code,Currency Units per £1,Start date,End date',
    'Eurozone,Euro,EUR,1.1930,01/11/2026,30/11/2026',
    'USA,Dollar,USD,1.3396,01/11/2026,30/11/2026',
  ].join('\n'));
  assert.deepEqual(r, { EUR: 1.193, USD: 1.3396 });
});

test('OSS return: per-country rows, B2B and non-EU left out, FX at quarter end', () => {
  const charges = [
    charge({ day: '2026-10-20', amount: 1500 }), // before the scheme start: ignored
    charge({ day: '2026-11-02', amount: 1500 }), // DE EUR 15.00 -> VAT 2.39
    charge({ day: '2026-11-03', amount: 1080, currency: 'usd' }), // DE USD 10.80 -> EUR 10.00, VAT 1.72 USD -> 1.59 EUR
    charge({ day: '2026-11-04', amount: 900, country: 'FR' }), // FR VAT 1.50
    charge({ day: '2026-11-05', amount: 900, country: 'NO' }), // Norway: domestic, not OSS
    charge({ day: '2026-11-06', amount: 900, country: 'US' }),
    charge({ day: '2026-11-07', amount: 8640, taxIds: [{ type: 'eu_vat', value: 'DE1', verification: { status: 'verified' } }] }),
    charge({ day: '2026-11-08', amount: 900, status: 'failed' }),
    charge({ day: '2026-11-09', amount: 900, status: 'pending' }),
    charge({ day: '2026-11-10', amount: 8640, country: 'ES', postal: '35001' }),
  ];
  const ret = buildOssReturn({ charges, quarter: '2026Q4', schemeStart: '2026-11-01', fx: FX_Q4 });
  assert.equal(ret.periodStart, '2026-11-01');
  assert.deepEqual(ret.rows.map((r) => [r.country, r.rate, r.gross, r.vat, r.taxable, r.count]), [
    ['DE', 19, 1500 + 1000, 239 + 159, 2500 - 398, 2],
    ['FR', 20, 900, 150, 750, 1],
  ]);
  assert.equal(ret.totals.vat, 239 + 159 + 150);
  assert.equal(ret.totals.payable, ret.totals.vat);
  assert.equal(ret.excluded.length, 2);
  assert.match(ret.excluded[0].excluded, /B2B/);
  assert.match(ret.excluded[1].excluded, /Canary/);
  assert.equal(ret.pending.length, 1);
});

test('OSS refunds: same quarter nets out, later quarter is a correction at the old rate', () => {
  const full = charge({ day: '2026-11-02', amount: 1500, refunds: [{ amount: 1500, day: '2026-11-20' }] });
  const part = charge({ day: '2026-11-03', amount: 1500, refunds: [{ amount: 500, day: '2026-12-01' }] });
  const late = charge({ day: '2026-12-10', amount: 1080, currency: 'usd', country: 'FR', refunds: [{ amount: 1080, day: '2027-01-15' }] });
  const charges = [full, part, late];
  const q4 = buildOssReturn({ charges, quarter: '2026Q4', schemeStart: '2026-11-01', fx: FX_Q4 });
  // full refund: gone; partial: 10.00 left with VAT 2.39 - 0.80 = 1.59; late refund still counted in Q4.
  assert.deepEqual(q4.rows.map((r) => [r.country, r.gross, r.vat]), [['DE', 1000, 159], ['FR', 1000, 167]]);
  assert.equal(q4.corrections.length, 0);

  const fx = { ...FX_Q4, '2027Q1': { USD: 1.2 } };
  const q1 = buildOssReturn({ charges, quarter: '2027Q1', schemeStart: '2026-11-01', fx });
  assert.equal(q1.rows.length, 0);
  // USD 1.80 VAT at the Q4 rate 1.08 -> EUR 1.67 back.
  assert.deepEqual(q1.corrections.map((c) => [c.country, c.period, c.vat]), [['FR', '2026Q4', -167]]);
  assert.equal(q1.totals.payable, -167);
});

test('OSS lost dispute counts as a refund', () => {
  const c = charge({ day: '2026-11-02', amount: 1500, dispute: { id: 'dp_1', status: 'lost', amount: 1500, created: ts('2026-11-25T00:00:00Z') } });
  const ret = buildOssReturn({ charges: [c], quarter: '2026Q4', schemeStart: '2026-11-01', fx: FX_Q4 });
  assert.equal(ret.rows.length, 0);
});

test('OSS uses Stripe Tax figures once Stripe collects', () => {
  const inv = { amount_paid: 1500, total: 1500, total_tax_amounts: [{ amount: 240, inclusive: true, tax_rate: { percentage: 19 } }] };
  const ret = buildOssReturn({ charges: [charge({ day: '2026-12-15', invoice: inv })], quarter: '2026Q4', schemeStart: '2026-11-01', fx: FX_Q4 });
  assert.equal(ret.rows[0].vat, 240);
  assert.equal(ret.lines[0].vatSource, 'stripe_tax');
});

test('OSS refuses to guess a missing exchange rate', () => {
  assert.throws(
    () => buildOssReturn({ charges: [charge({ currency: 'sek' })], quarter: '2026Q4', schemeStart: '2026-11-01', fx: FX_Q4 }),
    /no ECB rate for SEK/,
  );
});

test('OSS markdown carries the ROS columns and the amount to pay', () => {
  const ret = buildOssReturn({ charges: [charge({ day: '2026-11-02' })], quarter: '2026Q4', schemeStart: '2026-11-01', fx: FX_Q4 });
  const md = renderOssMarkdown(ret, { fxUsed: { USD: { day: '2026-12-31', rate: 1.08 } }, provisional: null, generatedAt: 'now' });
  assert.match(md, /Member State of consumption \| Rate type \| VAT rate % \| Taxable amount \(EUR\) \| VAT amount \(EUR\)/);
  assert.match(md, /\| Germany \(DE\) \| Standard \| 19 \| 12\.61 \| 2\.39 \| 1 \|/);
  assert.match(md, /Amount to pay: EUR 2\.39/);
  assert.match(md, /Due 2027-01-31/);
});

test('UK return: 9 boxes, GB consumers only, refunds in the period they happen', () => {
  const charges = [
    charge({ day: '2027-01-05', amount: 1200, currency: 'gbp', country: 'GB' }), // VAT 2.00
    charge({ day: '2027-01-06', amount: 1340, currency: 'usd', country: 'GB' }), // USD 13.40 -> 10.00 GBP; VAT 2.23 USD -> 1.66
    charge({ day: '2027-01-07', amount: 1200, currency: 'gbp', country: 'IM' }), // Isle of Man = UK VAT
    charge({ day: '2027-01-08', amount: 1200, currency: 'gbp', country: 'GB', taxIds: [{ type: 'gb_vat', value: 'GB1', verification: { status: 'verified' } }] }),
    charge({ day: '2027-01-09', amount: 1200, currency: 'eur', country: 'DE' }),
    charge({ day: '2026-12-20', amount: 1200, currency: 'gbp', country: 'GB', refunds: [{ amount: 1200, day: '2027-02-01' }] }),
  ];
  const fxMonthly = { '2027-01': { USD: 1.34, EUR: 1.19 }, '2026-12': { USD: 1.34 } };
  const ret = buildUkReturn({ charges, from: '2027-01-01', to: '2027-03-31', registeredFrom: '2026-12-01', fxMonthly, box4: 0 });
  // Sales: 2.00 + 1.66 + 2.00 = 5.66; refund of the Dec sale: -2.00 -> 3.66
  assert.equal(ret.boxes.box1, 3.66);
  assert.equal(ret.boxes.box3, 3.66);
  assert.equal(ret.boxes.box5, 3.66);
  // Net: 10.00 + 8.34 + 10.00 - 10.00 = 18.34 -> 18
  assert.equal(ret.boxes.box6, 18);
  assert.equal(ret.count, 3);
  assert.equal(ret.excluded.length, 1);
  const md = renderUkMarkdown(ret, { generatedAt: 'now', provisional: null });
  assert.match(md, /\| 1 \| VAT due on sales \| 3\.66 \|/);
  assert.match(md, /\| 6 \| Total sales excluding VAT \(whole pounds\) \| 18 \|/);
});

test('csv escapes', () => {
  assert.equal(csv([{ a: 'x,y', b: 'q"' }], ['a', 'b']), 'a,b\n"x,y","q"""\n');
});
