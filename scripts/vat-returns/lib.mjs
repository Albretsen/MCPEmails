// Pure helpers for the quarterly VAT returns (Linear MCPE-30).
//
// Everything here is deterministic and network-free so it can be unit tested
// with fixtures. The CLIs (oss-quarter.mjs, uk-return.mjs) do the Stripe and
// exchange-rate fetching and call into this file.
//
// Money is kept in integer minor units (cents/pence) of the charge currency
// until the last step, where per-currency sums are converted once.

// ---------------------------------------------------------------------------
// VAT rates
// ---------------------------------------------------------------------------

// EU standard VAT rates, with the date each took effect. The product (an
// electronically supplied service) is standard-rated everywhere. Check this
// table against the Commission's TEDB once a quarter; the CLI prints the
// rates it used so the check is a glance.
export const EU_STANDARD_RATES = {
  AT: [{ from: '2016-01-01', rate: 20 }],
  BE: [{ from: '1996-01-01', rate: 21 }],
  BG: [{ from: '2007-01-01', rate: 20 }],
  CY: [{ from: '2014-01-13', rate: 19 }],
  CZ: [{ from: '2013-01-01', rate: 21 }],
  DE: [{ from: '2021-01-01', rate: 19 }],
  DK: [{ from: '1992-01-01', rate: 25 }],
  EE: [{ from: '2024-01-01', rate: 22 }, { from: '2025-07-01', rate: 24 }],
  ES: [{ from: '2012-09-01', rate: 21 }],
  FI: [{ from: '2024-09-01', rate: 25.5 }],
  FR: [{ from: '2014-01-01', rate: 20 }],
  GR: [{ from: '2016-06-01', rate: 24 }],
  HR: [{ from: '2012-03-01', rate: 25 }],
  HU: [{ from: '2012-01-01', rate: 27 }],
  IE: [{ from: '2021-03-01', rate: 23 }],
  IT: [{ from: '2013-10-01', rate: 22 }],
  LT: [{ from: '2009-09-01', rate: 21 }],
  LU: [{ from: '2024-01-01', rate: 17 }],
  LV: [{ from: '2009-01-01', rate: 21 }],
  MT: [{ from: '2004-01-01', rate: 18 }],
  NL: [{ from: '2012-10-01', rate: 21 }],
  PL: [{ from: '2011-01-01', rate: 23 }],
  PT: [{ from: '2011-07-01', rate: 23 }],
  RO: [{ from: '2017-01-01', rate: 19 }, { from: '2025-08-01', rate: 21 }],
  SE: [{ from: '1990-07-01', rate: 25 }],
  SI: [{ from: '2013-07-01', rate: 22 }],
  SK: [{ from: '2011-01-01', rate: 20 }, { from: '2025-01-01', rate: 23 }],
};

export const UK_STANDARD_RATE = 20;

export const EU_COUNTRIES = Object.keys(EU_STANDARD_RATES);

// Revenue's ROS shows member states by name; the return asks per state.
export const COUNTRY_NAMES = {
  AT: 'Austria', BE: 'Belgium', BG: 'Bulgaria', CY: 'Cyprus', CZ: 'Czechia',
  DE: 'Germany', DK: 'Denmark', EE: 'Estonia', ES: 'Spain', FI: 'Finland',
  FR: 'France', GR: 'Greece', HR: 'Croatia', HU: 'Hungary', IE: 'Ireland',
  IT: 'Italy', LT: 'Lithuania', LU: 'Luxembourg', LV: 'Latvia', MT: 'Malta',
  NL: 'Netherlands', PL: 'Poland', PT: 'Portugal', RO: 'Romania', SE: 'Sweden',
  SI: 'Slovenia', SK: 'Slovakia', GB: 'United Kingdom',
};

export function euRateFor(country, isoDate) {
  const steps = EU_STANDARD_RATES[country];
  if (!steps) return null;
  let rate = null;
  for (const s of steps) if (isoDate >= s.from) rate = s.rate;
  return rate;
}

// ---------------------------------------------------------------------------
// Periods
// ---------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, '0');
export const isoDay = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;

// "2026Q4" -> calendar quarter in UTC. end is exclusive.
export function quarterBounds(label) {
  const m = /^(\d{4})-?Q([1-4])$/i.exec(String(label).trim());
  if (!m) throw new Error(`quarter must look like 2026Q4, got "${label}"`);
  const year = Number(m[1]);
  const q = Number(m[2]);
  const start = new Date(Date.UTC(year, (q - 1) * 3, 1));
  const end = new Date(Date.UTC(year, q * 3, 1));
  const lastDay = new Date(end.getTime() - 86400000);
  // Due the last day of the month after the quarter.
  const due = new Date(Date.UTC(year, q * 3 + 1, 0));
  return { label: `${year}Q${q}`, start, end, lastDay: isoDay(lastDay), due: isoDay(due) };
}

export function quarterOf(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getUTCFullYear()}Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

export const monthOf = (date) => isoDay(date instanceof Date ? date : new Date(date)).slice(0, 7);

// ---------------------------------------------------------------------------
// Customer location and B2B status
// ---------------------------------------------------------------------------

// Places with an ISO code of their own that fall inside another state's VAT
// territory for services, and parts of a state that are outside the EU VAT
// territory (postal-code ranges). Excluded supplies are listed, not dropped
// silently.
const VAT_TERRITORY_ALIAS = { MC: 'FR', IM: 'GB' };

export function vatTerritory(country, postalCode) {
  if (!country) return { country: null, outside: null };
  const c = VAT_TERRITORY_ALIAS[country] ?? country;
  const pc = String(postalCode ?? '').replace(/\s+/g, '');
  if (c === 'ES' && /^(35|38|51|52)/.test(pc)) {
    return { country: c, outside: 'Canary Islands / Ceuta / Melilla (outside EU VAT territory)' };
  }
  if (c === 'FI' && /^22/.test(pc)) {
    return { country: c, outside: 'Aland Islands (outside EU VAT territory)' };
  }
  return { country: c, outside: null };
}

const obj = (v) => (v && typeof v === 'object' ? v : null);

// Stripe's tax location first (what Stripe Tax itself would use), then the
// address on the invoice, the customer, the payment, and last the card's
// issuing country. Returns the first hit plus any evidence that disagrees.
export function resolveCountry(charge) {
  const customer = obj(charge.customer);
  const invoice = obj(charge.invoice);
  const candidates = [
    ['stripe_tax_location', customer?.tax?.location?.country, null],
    ['invoice_address', invoice?.customer_address?.country, invoice?.customer_address?.postal_code],
    ['customer_address', customer?.address?.country, customer?.address?.postal_code],
    ['billing_details', charge.billing_details?.address?.country, charge.billing_details?.address?.postal_code],
    ['card_country', charge.payment_method_details?.card?.country, null],
  ].filter(([, c]) => c);
  if (!candidates.length) return { country: null, source: null, postalCode: null, conflicts: [] };
  const [source, country, postalCode] = candidates[0];
  const evidence = [...new Set(candidates.map(([, c]) => c))];
  const conflicts = evidence.length > 1 ? candidates.map(([s, c]) => `${s}=${c}`) : [];
  // The postal code may come from a later source when the first had none.
  const pc = postalCode ?? candidates.find(([, c, p]) => c === country && p)?.[2] ?? null;
  return { country, source, postalCode: pc, conflicts };
}

// B2B = a verified VAT id of the right kind on the customer. Unverified ids
// are B2C with a warning: the owner checks them on VIES before filing.
export function classifyCustomer(charge, idType = 'eu_vat') {
  const customer = obj(charge.customer);
  const all = [
    ...(customer?.tax_ids?.data ?? []),
    ...(obj(charge.invoice)?.customer_tax_ids ?? []).map((t) => ({ ...t, verification: t.verification ?? null })),
  ].filter(Boolean);
  const ids = all.filter((t) => t.type === idType);
  const verified = ids.find((t) => t.verification?.status === 'verified');
  if (verified) {
    const note = verified.verification.source === 'vies' ? 'confirmed valid on VIES by this script' : null;
    return { b2b: true, taxId: verified.value, warning: null, note };
  }
  const viesNo = all.find((t) => t.vies && !t.vies.valid);
  if (viesNo) {
    return { b2b: false, taxId: viesNo.value, warning: `${viesNo.type} ${viesNo.value}: VIES says ${viesNo.vies.error ?? 'not valid'}, treated as B2C` };
  }
  if (ids.length) {
    return { b2b: false, taxId: ids[0].value, warning: `has ${idType} ${ids[0].value} that Stripe did not verify: check on VIES/HMRC, B2B only if valid` };
  }
  if (all.length) {
    const t = all[0];
    return { b2b: false, taxId: t.value, warning: `has ${t.type} ${t.value} (not a VAT id Stripe can verify): treated as B2C; B2B only if the business has a valid VAT number on VIES/HMRC` };
  }
  if (customer?.tax_exempt === 'reverse') {
    return { b2b: false, taxId: null, warning: 'customer marked tax_exempt=reverse but has no VAT id: treated as B2C' };
  }
  return { b2b: false, taxId: null, warning: null };
}

// The VIES number to check for a Stripe tax id, or null. Stripe verifies
// eu_vat ids itself, but customers often enter a national business id
// (Spanish CIF, Polish NIP, French SIRET) that maps onto their VAT number.
export function vatCandidate(taxId) {
  const raw = String(taxId?.value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!raw) return null;
  switch (taxId.type) {
    case 'eu_vat': {
      const cc = raw.slice(0, 2) === 'EL' ? 'EL' : raw.slice(0, 2);
      return /^[A-Z]{2}$/.test(cc) ? { cc, number: raw.slice(2) } : null;
    }
    case 'es_cif':
      return { cc: 'ES', number: raw.replace(/^ES/, '') };
    case 'pl_nip':
      return /^\d{10}$/.test(raw.replace(/^PL/, '')) ? { cc: 'PL', number: raw.replace(/^PL/, '') } : null;
    case 'fr_siret':
    case 'fr_siren': {
      const siren = raw.replace(/^FR/, '').slice(0, 9);
      if (!/^\d{9}$/.test(siren)) return null;
      const key = (12 + 3 * (Number(siren) % 97)) % 97;
      return { cc: 'FR', number: `${String(key).padStart(2, '0')}${siren}` };
    }
    default:
      return null;
  }
}

// Apply VIES answers ({ 'CCNUMBER': { valid, error } }) to the tax ids on the
// expanded customers, so classifyCustomer sees them.
export function applyVies(charges, answers) {
  for (const ch of charges) {
    const list = obj(ch.customer)?.tax_ids?.data;
    if (!list) continue;
    for (const t of [...list]) {
      if (t.verification?.status === 'verified') continue;
      const c = vatCandidate(t);
      const a = c && answers[`${c.cc}${c.number}`];
      if (!a) continue;
      if (a.valid) list.push({ type: 'eu_vat', value: `${c.cc}${c.number}`, verification: { status: 'verified', source: 'vies' } });
      else if (a.error !== 'unavailable') t.vies = a;
    }
  }
}

// ---------------------------------------------------------------------------
// VAT on one charge
// ---------------------------------------------------------------------------

// VAT inside a VAT-inclusive gross: gross x rate / (100 + rate).
export function inclusiveVat(grossMinor, ratePct) {
  return Math.round((grossMinor * ratePct) / (100 + ratePct));
}

// Stripe Tax amounts on the invoice when present (scaled to the part of the
// invoice this charge paid), otherwise the inclusive formula. Prices are
// VAT-inclusive either way, so the two agree up to rounding.
export function chargeVat(charge, ratePct) {
  const invoice = obj(charge.invoice);
  const taxLines = (invoice?.total_tax_amounts ?? []).filter((t) => t.amount > 0);
  if (taxLines.length) {
    const tax = taxLines.reduce((s, t) => s + t.amount, 0);
    const paid = invoice.amount_paid || invoice.total || charge.amount;
    const vat = paid ? Math.round((tax * charge.amount) / paid) : tax;
    const stripeRate = obj(taxLines[0].tax_rate)?.percentage ?? null;
    return { vat, source: 'stripe_tax', stripeRate, inclusive: taxLines.every((t) => t.inclusive !== false) };
  }
  return { vat: inclusiveVat(charge.amount, ratePct), source: 'inclusive_formula', stripeRate: null, inclusive: true };
}

// Refunds and lost disputes as dated reductions of the charge's gross.
export function reductions(charge) {
  const out = [];
  for (const r of charge.refunds?.data ?? []) {
    if (r.status === 'succeeded' || r.status === 'pending') out.push({ kind: 'refund', id: r.id, amount: r.amount, created: r.created });
  }
  const dispute = obj(charge.dispute);
  if (dispute && dispute.status === 'lost') {
    out.push({ kind: 'dispute_lost', id: dispute.id, amount: dispute.amount, created: dispute.created });
  }
  // charge.refunds is capped at 10 entries; fall back on amount_refunded.
  const listed = out.filter((r) => r.kind === 'refund').reduce((s, r) => s + r.amount, 0);
  if (charge.amount_refunded > listed) {
    out.push({ kind: 'refund_unlisted', id: null, amount: charge.amount_refunded - listed, created: charge.created });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Exchange rates
// ---------------------------------------------------------------------------

// ECB SDMX csvdata -> { CUR: { 'YYYY-MM-DD': unitsPerEur } }
export function parseEcbCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const head = lines.shift().split(',');
  const iCur = head.indexOf('CURRENCY');
  const iDay = head.indexOf('TIME_PERIOD');
  const iVal = head.indexOf('OBS_VALUE');
  const out = {};
  for (const line of lines) {
    const f = line.split(',');
    const v = Number(f[iVal]);
    if (!Number.isFinite(v) || v <= 0) continue;
    (out[f[iCur]] ??= {})[f[iDay]] = v;
  }
  return out;
}

// Revenue: the ECB rate on the last day of the quarter; if none was
// published that day, the next publication day.
export function pickEcbRate(series, onOrAfter) {
  const days = Object.keys(series ?? {}).filter((d) => d >= onOrAfter).sort();
  return days.length ? { day: days[0], rate: series[days[0]] } : null;
}

// HMRC monthly CSV -> { CUR: unitsPerGbp }
export function parseHmrcMonthlyCsv(text) {
  const out = {};
  const lines = text.trim().split(/\r?\n/);
  const head = lines.shift().split(',');
  const iCode = head.findIndex((h) => /currency code/i.test(h));
  const iRate = head.findIndex((h) => /per £1|per 1/i.test(h));
  for (const line of lines) {
    const f = line.split(',');
    const code = f[iCode];
    const rate = Number(f[iRate]);
    if (code && Number.isFinite(rate) && rate > 0 && !(code in out)) out[code] = rate;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Line items
// ---------------------------------------------------------------------------

const cur = (c) => String(c).toUpperCase();
const sec = (d) => Math.floor(d.getTime() / 1000);

// Turn one Stripe charge into a classified line (or a reason it is left out).
export function classifyCharge(charge, { scheme }) {
  const day = isoDay(new Date(charge.created * 1000));
  const loc = resolveCountry(charge);
  const terr = vatTerritory(loc.country, loc.postalCode);
  const base = {
    charge: charge.id,
    customer: typeof charge.customer === 'string' ? charge.customer : obj(charge.customer)?.id ?? null,
    day,
    currency: cur(charge.currency),
    gross: charge.amount,
    country: terr.country,
    countrySource: loc.source,
    warnings: [],
  };
  if (loc.conflicts.length) base.warnings.push(`location evidence differs: ${loc.conflicts.join(', ')}`);
  const inScope = scheme === 'oss' ? EU_COUNTRIES.includes(terr.country) : terr.country === 'GB';
  if (!terr.country) return { ...base, excluded: 'no location evidence' };
  if (!inScope) return { ...base, excluded: null, outOfScope: true };
  if (terr.outside) return { ...base, excluded: terr.outside };
  const cls = classifyCustomer(charge, scheme === 'oss' ? 'eu_vat' : 'gb_vat');
  if (cls.warning) base.warnings.push(cls.warning);
  if (cls.b2b) return { ...base, excluded: `B2B, verified VAT id ${cls.taxId}${cls.note ? `, ${cls.note}` : ''} (reverse charge, not on this return)` };
  const rate = scheme === 'oss' ? euRateFor(terr.country, day) : UK_STANDARD_RATE;
  const v = chargeVat(charge, rate);
  if (v.stripeRate != null && Number(v.stripeRate) !== rate) {
    base.warnings.push(`Stripe Tax used ${v.stripeRate}% but the table says ${rate}%`);
  }
  if (v.source === 'stripe_tax' && !v.inclusive) {
    base.warnings.push('Stripe Tax was added on top of the price (exclusive): VAT still taken from Stripe');
  }
  return { ...base, excluded: null, rate, vat: v.vat, vatSource: v.source, reductions: reductions(charge) };
}

// Scale VAT on a partial reduction in proportion to the gross.
const vatShare = (line, amount) => (line.gross ? Math.round((line.vat * amount) / line.gross) : 0);

// ---------------------------------------------------------------------------
// EU non-Union OSS return
// ---------------------------------------------------------------------------

// charges: every Stripe charge created from schemeStart to the end of the
// quarter (status succeeded), expanded as the CLI does.
// fx: { 'YYYYQn': { CUR: unitsPerEur } } for this quarter and every earlier
// quarter a correction points at.
export function buildOssReturn({ charges, quarter, schemeStart, fx }) {
  const q = quarterBounds(quarter);
  const periodStart = new Date(Math.max(q.start.getTime(), new Date(`${schemeStart}T00:00:00Z`).getTime()));
  const startS = sec(periodStart);
  const endS = sec(q.end);
  const schemeS = sec(new Date(`${schemeStart}T00:00:00Z`));
  const toEur = (qLabel, currency, minor) => {
    if (currency === 'EUR') return minor;
    const r = fx[qLabel]?.[currency];
    if (!r) throw new Error(`no ECB rate for ${currency} in ${qLabel}`);
    return Math.round(minor / r);
  };

  const lines = [];
  const excluded = [];
  const warnings = [];
  const pending = [];
  // country -> currency -> { gross, vat, count }
  const acc = {};
  // `${country}|${origQuarter}` -> { vat EUR cents, gross EUR cents }
  const corr = {};

  for (const ch of charges) {
    if (ch.created < schemeS || ch.created >= endS) continue;
    if (ch.status === 'pending') { if (ch.created >= startS) pending.push(ch.id); continue; }
    if (ch.status !== 'succeeded') continue;
    const line = classifyCharge(ch, { scheme: 'oss' });
    if (line.outOfScope) continue;
    for (const w of line.warnings) warnings.push(`${line.charge} (${line.country ?? '??'}): ${w}`);
    const thisPeriod = ch.created >= startS;
    if (line.excluded) { if (thisPeriod) excluded.push(line); continue; }

    const origQ = quarterOf(new Date(ch.created * 1000));
    let reducedHere = 0;
    for (const r of line.reductions) {
      if (r.created < startS && thisPeriod) continue; // cannot happen, kept for clarity
      if (r.created >= endS) continue; // a later quarter's correction
      if (thisPeriod) { reducedHere += r.amount; continue; }
      if (r.created >= startS) {
        // Refund now, sale in an earlier OSS quarter: correction panel.
        const key = `${line.country}|${origQ}`;
        const c = (corr[key] ??= { country: line.country, period: origQ, vat: 0, gross: 0, items: [] });
        c.vat -= toEur(origQ, line.currency, vatShare(line, r.amount));
        c.gross -= toEur(origQ, line.currency, r.amount);
        c.items.push(`${line.charge} ${r.kind} ${r.amount} ${line.currency}`);
      }
    }
    if (!thisPeriod) continue;
    const gross = line.gross - reducedHere;
    const vat = line.vat - vatShare(line, reducedHere);
    const l = { ...line, netOfRefunds: gross, vatOfNet: vat, refundedInPeriod: reducedHere };
    lines.push(l);
    if (gross <= 0) continue;
    const a = ((acc[line.country] ??= {})[line.currency] ??= { gross: 0, vat: 0, count: 0, rate: line.rate });
    a.gross += gross;
    a.vat += vat;
    a.count += 1;
  }

  const rows = Object.entries(acc).map(([country, byCur]) => {
    let grossEur = 0;
    let vatEur = 0;
    let count = 0;
    const rates = new Set();
    for (const [currency, a] of Object.entries(byCur)) {
      grossEur += toEur(q.label, currency, a.gross);
      vatEur += toEur(q.label, currency, a.vat);
      count += a.count;
      rates.add(a.rate);
    }
    if (rates.size > 1) warnings.push(`${country}: rate changed inside the quarter (${[...rates].join(', ')}): split the row by rate in ROS`);
    return {
      country,
      name: COUNTRY_NAMES[country] ?? country,
      rateType: 'Standard',
      rate: [...rates][0],
      taxable: grossEur - vatEur,
      vat: vatEur,
      gross: grossEur,
      count,
      byCurrency: byCur,
    };
  }).sort((a, b) => a.country.localeCompare(b.country));

  const corrections = Object.values(corr).sort((a, b) => (a.period + a.country).localeCompare(b.period + b.country));
  const totalVat = rows.reduce((s, r) => s + r.vat, 0);
  const totalCorr = corrections.reduce((s, c) => s + c.vat, 0);
  return {
    quarter: q.label,
    periodStart: isoDay(periodStart),
    periodEnd: q.lastDay,
    due: q.due,
    rows,
    corrections,
    totals: {
      taxable: rows.reduce((s, r) => s + r.taxable, 0),
      vat: totalVat,
      corrections: totalCorr,
      payable: totalVat + totalCorr,
    },
    lines,
    excluded,
    pending,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// UK VAT return (MTD 9 boxes)
// ---------------------------------------------------------------------------

// UK credit notes adjust the period in which they are issued, so refunds made
// in the period reduce boxes 1 and 6 whatever period the sale was in (as long
// as the sale was made while registered).
// fxMonthly: { 'YYYY-MM': { CUR: unitsPerGbp } } (HMRC monthly rates).
export function buildUkReturn({ charges, from, to, registeredFrom, fxMonthly, box4 = 0, box7 = 0 }) {
  const startS = sec(new Date(`${from}T00:00:00Z`));
  const endS = sec(new Date(`${to}T00:00:00Z`)) + 86400;
  const regS = sec(new Date(`${(registeredFrom ?? from)}T00:00:00Z`));
  const toGbp = (month, currency, minor) => {
    if (currency === 'GBP') return minor;
    const r = fxMonthly[month]?.[currency];
    if (!r) throw new Error(`no HMRC rate for ${currency} in ${month}`);
    return Math.round(minor / r);
  };
  let vatP = 0;
  let netP = 0;
  let count = 0;
  const lines = [];
  const excluded = [];
  const warnings = [];
  for (const ch of charges) {
    if (ch.status !== 'succeeded' || ch.created < regS || ch.created >= endS) continue;
    const line = classifyCharge(ch, { scheme: 'uk' });
    if (line.outOfScope) continue;
    for (const w of line.warnings) warnings.push(`${line.charge}: ${w}`);
    const inPeriod = ch.created >= startS;
    if (line.excluded) { if (inPeriod) excluded.push(line); continue; }
    const month = line.day.slice(0, 7);
    if (inPeriod) {
      const vat = toGbp(month, line.currency, line.vat);
      const gross = toGbp(month, line.currency, line.gross);
      vatP += vat;
      netP += gross - vat;
      count += 1;
      lines.push({ ...line, vatGbp: vat, grossGbp: gross });
    }
    for (const r of line.reductions) {
      if (r.created < startS || r.created >= endS) continue;
      const vat = toGbp(month, line.currency, vatShare(line, r.amount));
      const gross = toGbp(month, line.currency, r.amount);
      vatP -= vat;
      netP -= gross - vat;
      lines.push({ ...line, reduction: r.kind, vatGbp: -vat, grossGbp: -gross });
    }
  }
  const box1 = vatP / 100;
  const box2 = 0;
  const box3 = box1 + box2;
  const box5 = Math.abs(box3 - box4);
  return {
    from,
    to,
    boxes: {
      box1: Number(box1.toFixed(2)),
      box2,
      box3: Number(box3.toFixed(2)),
      box4: Number(Number(box4).toFixed(2)),
      box5: Number(box5.toFixed(2)),
      box6: Math.floor(netP / 100),
      box7: Math.floor(Number(box7)),
      box8: 0,
      box9: 0,
    },
    count,
    lines,
    excluded,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

export const money = (minor) => (minor / 100).toFixed(2);

export function csv(rows, columns) {
  const esc = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.join(','), ...rows.map((r) => columns.map((c) => esc(r[c])).join(','))].join('\n') + '\n';
}

export function renderOssMarkdown(ret, { fxUsed, provisional, generatedAt }) {
  const out = [];
  out.push(`# EU non-Union OSS return ${ret.quarter} (Ireland, ROS)`);
  out.push('');
  if (provisional) out.push(`**PROVISIONAL**: ${provisional}`, '');
  out.push(`Period ${ret.periodStart} to ${ret.periodEnd}. Due ${ret.due} (file and pay by this day).`);
  out.push(`Generated ${generatedAt}. Exchange rates (ECB, units per EUR): ${Object.entries(fxUsed).map(([c, r]) => `${c} ${r.rate} (${r.day})`).join(', ') || 'none needed'}.`);
  out.push('');
  out.push('## Section: supplies of services (enter one row per line)');
  out.push('');
  out.push('| Member State of consumption | Rate type | VAT rate % | Taxable amount (EUR) | VAT amount (EUR) | Charges |');
  out.push('|---|---|---:|---:|---:|---:|');
  for (const r of ret.rows) {
    out.push(`| ${r.name} (${r.country}) | ${r.rateType} | ${r.rate} | ${money(r.taxable)} | ${money(r.vat)} | ${r.count} |`);
  }
  out.push(`| **Total** | | | **${money(ret.totals.taxable)}** | **${money(ret.totals.vat)}** | ${ret.rows.reduce((s, r) => s + r.count, 0)} |`);
  out.push('');
  out.push('## Section: corrections to earlier returns');
  out.push('');
  if (!ret.corrections.length) {
    out.push('None.');
  } else {
    out.push('| Member State | Period corrected | VAT correction (EUR) |');
    out.push('|---|---|---:|');
    for (const c of ret.corrections) out.push(`| ${COUNTRY_NAMES[c.country] ?? c.country} (${c.country}) | ${c.period} | ${money(c.vat)} |`);
  }
  out.push('');
  out.push(`## Amount to pay: EUR ${money(ret.totals.payable)}`);
  out.push('');
  out.push(`VAT on supplies EUR ${money(ret.totals.vat)} plus corrections EUR ${money(ret.totals.corrections)}.`);
  out.push('');
  out.push(`## Left out (${ret.excluded.length})`);
  out.push('');
  for (const e of ret.excluded) out.push(`- ${e.charge} ${e.country ?? '??'} ${money(e.gross)} ${e.currency}: ${e.excluded}`);
  if (ret.pending.length) out.push(`- still pending at run time (not counted): ${ret.pending.join(', ')}`);
  out.push('');
  out.push(`## Check before filing (${ret.warnings.length})`);
  out.push('');
  for (const w of ret.warnings) out.push(`- ${w}`);
  out.push('');
  return out.join('\n');
}

export function renderUkMarkdown(ret, { generatedAt, provisional }) {
  const b = ret.boxes;
  return [
    `# UK VAT return ${ret.from} to ${ret.to} (MTD, 9 boxes)`,
    '',
    provisional ? `**PROVISIONAL**: ${provisional}\n` : '',
    `Generated ${generatedAt}. Non-GBP sales converted at HMRC monthly rates for the month of each sale. ${ret.count} UK consumer sales.`,
    '',
    '| Box | What | Value (GBP) |',
    '|---|---|---:|',
    `| 1 | VAT due on sales | ${b.box1.toFixed(2)} |`,
    `| 2 | VAT due on acquisitions from EU member states | ${b.box2.toFixed(2)} |`,
    `| 3 | Total VAT due (1 + 2) | ${b.box3.toFixed(2)} |`,
    `| 4 | VAT reclaimed on purchases | ${b.box4.toFixed(2)} |`,
    `| 5 | Net VAT to pay (3 - 4) | ${b.box5.toFixed(2)} |`,
    `| 6 | Total sales excluding VAT (whole pounds) | ${b.box6} |`,
    `| 7 | Total purchases excluding VAT (whole pounds) | ${b.box7} |`,
    `| 8 | Supplies of goods to EU (whole pounds) | ${b.box8} |`,
    `| 9 | Acquisitions of goods from EU (whole pounds) | ${b.box9} |`,
    '',
    `## Left out (${ret.excluded.length})`,
    '',
    ...ret.excluded.map((e) => `- ${e.charge} ${money(e.gross)} ${e.currency}: ${e.excluded}`),
    '',
    `## Check before filing (${ret.warnings.length})`,
    '',
    ...ret.warnings.map((w) => `- ${w}`),
    '',
  ].join('\n');
}
