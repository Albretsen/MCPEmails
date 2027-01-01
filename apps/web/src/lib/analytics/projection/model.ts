/**
 * The model behind /admin/growth/projection.
 *
 * One run is one possible future, played month by month: people sign up, some
 * of them start paying, monthly customers renew or cancel, yearly ones come
 * back after twelve months. `project` plays thousands of futures from a fixed
 * seed and reports the middle and the range, so the answer moves only when the
 * inputs do.
 *
 * NO BUSINESS NUMBERS LIVE IN THIS FILE, because this repository is public.
 * Rates, prices and starting customers come from the private
 * `growth_projections` row (load.ts); the tests use made-up ones.
 *
 * TIME. Month 0 is the month the projection was made in, and `t` counts months
 * from the end of it. `from` is the month being lived: only its remaining days
 * are played, because what already happened is in the starting customers.
 */

import { addMonths, daysIn } from './calendar.ts';

/**
 * Every rate the projection assumes. Spreads are log-normal unless noted, and
 * arrays marked "per month" have one value for each month of the projection.
 */
export type Assumptions = {
  signups: {
    levelSpread: number;
    /** Signups a week when the projection was made, how many times that each source can reach, and how fast. */
    sources: { weekly: number; ceiling: number; spread: number; halfLife: number }[];
    ceilingSpread: number;
    halfLifeSpread: number;
    /** Sources that did not exist yet. */
    fresh: { weekly: number; spread: number; halfLife: number; halfLifeSpread: number };
    /** Extra growth a year; the spread is a plain step. */
    yearlyGrowth: { mid: number; spread: number };
    /** A slow decline some futures run into. */
    fade: { chance: number; start: Range; monthly: Range };
    noise: { carry: number; month: number; single: number; walk: number };
    /** Per month: 1 is an ordinary month. */
    season: number[];
  };
  paying: {
    /** Chance per day that someone who has not paid starts to, `rates[i]` from `ages[i]` to `ages[i + 1]` days after signup. */
    ages: number[];
    rates: number[];
    level: number;
    spread: number;
    drift: number;
    driftSpread: number;
    /** Per month: 1 is an ordinary month. */
    season: number[];
  };
  price: { monthly: number; monthlySpread: number; yearly: number; yearlySpread: number; drift: number; driftSpread: number };
  /** Share of new customers who pay for a year. `bump` is added per month. */
  yearlyShare: { mid: number; spread: number; min: number; max: number; bump: number[] };
  cancel: {
    shared: number;
    lateShared: number;
    /** At the 1st, 2nd, 3rd-6th, 7th-12th and later renewals. */
    steps: { mid: number; spread: number; min: number; max: number }[];
    /** Most that cancellations can fall over two years. */
    improvement: number;
  };
  /** Share of yearly customers who renew; the spread is a plain step. */
  renew: { first: number; spread: number; min: number; max: number; laterGain: number; laterMax: number };
  /** Monthly growth in what a customer pays, early and later. */
  upgrades: { early: number; earlySpread: number; later: number; laterSpread: number };
  events: {
    severe: { chance: number; level: Range; cancel: Range };
    setback: { chance: number; level: Range; cancel: Range };
    /** `chance` a month in the first year, `laterChance` after. */
    boost: { chance: number; laterChance: number; level: Range };
  };
  cash: {
    /** Per month: share of the list price that arrives from new customers. */
    monthly: number[];
    yearly: number[];
    /** One-time passes sold per new customer, and their price. */
    passes: { share: number; price: number };
    keptAfterRefunds: number;
  };
};

type Range = [low: number, high: number];

/** Where a projection starts: real customers, real cash, people who may still start paying. */
export type Start = {
  /** `YYYY-MM` of month 0. */
  firstMonth: string;
  /** The month being lived, counted from month 0, and the days left of it. */
  from: number;
  daysLeft: number;
  /** Months since the end of month 0; 0 while it lasts. */
  t: number;
  /** Monthly customers by the month they started, and the share of them that still renews this month. */
  monthly: { month: number; count: number; price: number; renewing: number; scheduled?: number }[];
  /** Yearly customers by the month they next renew, and how often they have. */
  yearly: { due: number; count: number; price: number; renewals: number }[];
  /** Signups a week the original expects by now, in an ordinary month. */
  weekly: number;
  /** People already signed up who are expected to start paying, by month. */
  waiting: number[];
  /** All cash collected so far. */
  cash: number;
};

/** What live data did to one assumption: `factor` moves the middle, `spread` narrows the range. */
export type Correction = { factor: number; spread: number };

export type Corrections = Record<
  'signups' | 'paying' | 'priceMonthly' | 'priceYearly' | 'yearlyShare' | 'cancelFirst' | 'cancelLater' | 'renewYearly',
  Correction
>;

const SERIES = ['signups', 'started', 'left', 'cash', 'paying', 'mrr'] as const;
type Series = (typeof SERIES)[number];

/** Arrays by month from month 0; months before `from` are 0. In `from`, flows cover its remaining days only. */
export type Projection = Record<Series | 'totalCash' | 'mrrLow' | 'mrrHigh' | 'cashLow' | 'cashHigh', number[]>;

type Random = { uniform: () => number; normal: () => number };

/** Seeded, so the same inputs always meet the same futures. */
function random(seed: number): Random {
  let state = seed >>> 0;
  let spare: number | null = null;
  const uniform = () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => {
    if (spare !== null) {
      const kept = spare;
      spare = null;
      return kept;
    }
    let a: number;
    let b: number;
    let r: number;
    do {
      a = 2 * uniform() - 1;
      b = 2 * uniform() - 1;
      r = a * a + b * b;
    } while (r >= 1 || r === 0);
    const f = Math.sqrt((-2 * Math.log(r)) / r);
    spare = b * f;
    return a * f;
  };
  return { uniform, normal };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const within = ([low, high]: Range, share: number) => low + (high - low) * share;
/** Share of the way to a ceiling after `t` months. */
const settled = (t: number, halfLife: number) => 1 - 0.5 ** (Math.max(0, t) / halfLife);
/** Moves a drawn value to the measured middle and pulls it closer to it. */
const corrected = (drawn: number, mid: number, by: Correction) => mid * by.factor * (drawn / mid) ** by.spread;

/** Share of people who have started paying `age` days after signing up. */
export function paidBy({ ages, rates }: Assumptions['paying'], age: number): number {
  let expected = 0;
  for (let i = 0; i < rates.length && ages[i] < age; i += 1) {
    expected += rates[i] * (Math.min(age, ages[i + 1]) - ages[i]);
  }
  return 1 - Math.exp(-expected);
}

const MONTH = 30.4;

/** Payers per signup in the month of signup and each month after, for signups spread over the last `days` of a month. */
function payersByMonth(paying: Assumptions['paying'], days: number, months: number): number[] {
  const steps = 30;
  const share = (later: number) => {
    let total = 0;
    for (let step = 0; step < steps; step += 1) total += paidBy(paying, ((step + 0.5) / steps) * days + later * MONTH);
    return total / steps;
  };
  const totals = Array.from({ length: months + 1 }, (_, later) => share(later));
  return totals.map((total, later) => total - (totals[later - 1] ?? 0));
}

/** Which cancel rate applies at a customer's nth renewal. */
export const cancelStep = (renewal: number) => (renewal <= 1 ? 0 : renewal === 2 ? 1 : renewal <= 6 ? 2 : renewal <= 12 ? 3 : 4);

type Future = ReturnType<typeof drawFuture>;

/** Everything uncertain about one future. The order of the draws is what the seed reproduces, so keep it. */
function drawFuture(a: Assumptions, { uniform, normal }: Random, months: number) {
  const vary = (spread: number) => Math.exp(spread * normal());

  const sharedCeiling = a.signups.ceilingSpread * normal();
  const level = vary(a.signups.levelSpread);
  const ceilings = a.signups.sources.map((source) => source.ceiling * Math.exp(sharedCeiling + source.spread * normal()));
  const pace = vary(a.signups.halfLifeSpread);
  const fresh = a.signups.fresh.weekly * vary(a.signups.fresh.spread);
  const freshHalfLife = a.signups.fresh.halfLife * vary(a.signups.fresh.halfLifeSpread);
  const yearlyGrowth = a.signups.yearlyGrowth.mid + a.signups.yearlyGrowth.spread * normal();
  const fade = uniform() < a.signups.fade.chance
    ? { start: within(a.signups.fade.start, uniform()), monthly: within(a.signups.fade.monthly, uniform()) }
    : null;

  const paying = vary(a.paying.spread);
  const payingDrift = a.paying.driftSpread * normal();
  const priceMonthly = vary(a.price.monthlySpread);
  const priceYearly = vary(a.price.yearlySpread);
  const priceDrift = a.price.driftSpread * normal();
  const yearlyShare = clamp(a.yearlyShare.mid + a.yearlyShare.spread * normal(), a.yearlyShare.min, a.yearlyShare.max);

  const sharedCancel = a.cancel.shared * normal();
  let late = 0;
  const cancel = a.cancel.steps.map((step, index) => {
    if (index === 2) late = a.cancel.lateShared * normal();
    return clamp(step.mid * Math.exp(sharedCancel + late + step.spread * normal()), step.min, step.max);
  });
  const improvement = a.cancel.improvement * uniform();
  const renewFirst = clamp(a.renew.first + a.renew.spread * normal(), a.renew.min, a.renew.max);
  const upgradeEarly = a.upgrades.early * vary(a.upgrades.earlySpread);
  const upgradeLater = a.upgrades.later * vary(a.upgrades.laterSpread);

  // Things that change signups for good, and cancellations for a while.
  const { severe, setback, boost } = a.events;
  const events: { at: number; level: number; cancel: number; cancelMonths: number }[] = [];
  let hadSevere = false;
  for (let at = 1; at <= months; at += 1) {
    if (!hadSevere && uniform() < severe.chance) {
      hadSevere = true;
      events.push({ at, level: within(severe.level, uniform()), cancel: within(severe.cancel, uniform()), cancelMonths: 12 });
    }
    if (uniform() < setback.chance) {
      events.push({ at, level: within(setback.level, uniform()), cancel: within(setback.cancel, uniform()), cancelMonths: 6 });
    }
    if (uniform() < (at <= 12 ? boost.chance : boost.laterChance)) {
      events.push({ at, level: within(boost.level, uniform()), cancel: 1, cancelMonths: 0 });
    }
  }

  const noise: number[] = [];
  const walk: number[] = [];
  let carried = 0;
  let walked = 0;
  for (let step = 0; step <= months; step += 1) {
    carried = a.signups.noise.carry * carried + a.signups.noise.month * normal();
    noise.push(Math.exp(carried + a.signups.noise.single * normal()));
    walked += a.signups.noise.walk * normal();
    walk.push(Math.exp(walked));
  }

  return {
    level, ceilings, pace, fresh, freshHalfLife, yearlyGrowth, fade, paying, payingDrift, priceMonthly, priceYearly, priceDrift,
    yearlyShare, cancel, improvement, renewFirst, upgradeEarly, upgradeLater, events, noise, walk,
  };
}

/** What every future shares, worked out once. */
function timetable(start: Start, a: Assumptions, months: number) {
  return {
    /** By month: days played, share of the month that is, and the middle of them in `t`. */
    months: Array.from({ length: months + 1 }, (_, i) => {
      const full = daysIn(addMonths(start.firstMonth, i));
      const days = i === start.from ? start.daysLeft : full;
      return { days, part: days / full, t: Math.max(0, i - days / full / 2) };
    }),
    payersNow: payersByMonth(a.paying, start.daysLeft, months),
    payers: payersByMonth(a.paying, 30, months),
  };
}

/** Plays one future and writes it into `out[series][run * width + month]`. */
function play(
  start: Start, a: Assumptions, by: Corrections, future: Future, calendar: ReturnType<typeof timetable>,
  run: number, out: Record<Series, Float64Array>,
) {
  const width = calendar.months.length;
  const { from } = start;

  const sourcesAt = (t: number) => a.signups.sources.reduce(
    (total, source, s) => total + source.weekly * future.ceilings[s] ** settled(t, source.halfLife * future.pace), 0);
  const freshAt = (t: number) => future.fresh * settled(t, future.freshHalfLife);
  const { fade } = future;
  const fadeAt = (t: number) => (fade && t > fade.start ? Math.exp(-fade.monthly * (t - fade.start)) : 1);
  const level = future.level ** by.signups.spread;
  const weeklyNow = (start.weekly * by.signups.factor) / ((sourcesAt(start.t) + freshAt(start.t)) * fadeAt(start.t));

  // Until today a drift is what was assumed; the drawn part counts from today.
  const drifted = (mid: number, drawn: number, t: number) => Math.exp((mid * t + drawn * (t - start.t)) / 12);
  const paying = a.paying.level * corrected(future.paying, 1, by.paying);
  const priceMonthly = a.price.monthly * corrected(future.priceMonthly, 1, by.priceMonthly);
  const priceYearly = a.price.yearly * corrected(future.priceYearly, 1, by.priceYearly);
  const yearlyShare = corrected(future.yearlyShare, a.yearlyShare.mid, by.yearlyShare);
  const cancel = future.cancel.map((rate, step) =>
    corrected(rate, a.cancel.steps[step].mid, step === 0 ? by.cancelFirst : by.cancelLater));
  const renewFirst = clamp(corrected(future.renewFirst, a.renew.first, by.renewYearly), a.renew.min, a.renew.max);
  const renewLater = clamp(renewFirst + a.renew.laterGain, a.renew.min, a.renew.laterMax);

  const monthly = start.monthly.map((cohort) => ({ ...cohort }));
  const yearly = start.yearly.map((cohort) => ({ ...cohort }));
  const signups: number[] = [];

  for (let i = from; i < width; i += 1) {
    const { days, part, t } = calendar.months[i];

    let weekly = weeklyNow * (level * sourcesAt(t) + freshAt(t)) * fadeAt(t);
    weekly *= Math.exp((future.yearlyGrowth * (t - start.t)) / 12) * future.walk[i - from];
    let cancelMore = 1 - future.improvement * Math.min(1, i / 24);
    for (const event of future.events) {
      // Whatever has struck by now is in the start already.
      if (event.at <= from || i < event.at) continue;
      weekly *= i === event.at ? (1 + event.level) / 2 : event.level;
      if (i < event.at + event.cancelMonths) cancelMore *= event.cancel;
    }
    signups[i] = ((weekly * days) / 7) * a.signups.season[i] * future.noise[i - from];

    // New customers: people already waiting, then this future's own signups.
    const payingNow = a.paying.season[i] * paying;
    let started = (start.waiting[i] ?? 0) * payingNow * drifted(a.paying.drift, 0, start.t);
    const share = payingNow * drifted(a.paying.drift, future.payingDrift, t);
    for (let j = from; j <= i; j += 1) {
      started += signups[j] * (j === from ? calendar.payersNow : calendar.payers)[i - j] * share;
    }

    let cash = 0;
    let left = 0;
    for (const cohort of monthly) {
      const renewal = i - cohort.month;
      if (renewal < 1) continue;
      const renewing = i === from ? cohort.renewing : 1;
      const due = cohort.count * renewing;
      // Churn already includes scheduled departures. Count them as a floor
      // at the next renewal only, without adding them to historical churn.
      const expected = due * clamp(cancel[cancelStep(renewal)] * cancelMore, 0, 0.6);
      const lost = Math.max(expected, Math.min(due, cohort.scheduled ?? 0));
      if (due > 0) cohort.scheduled = 0;
      cohort.count -= lost;
      left += lost;
      cash += (due - lost) * cohort.price;
      cohort.price *= 1 + (renewal <= 6 ? future.upgradeEarly : future.upgradeLater) * part;
    }
    for (const cohort of yearly) {
      if (cohort.due === i) {
        const lost = cohort.count * (1 - (cohort.renewals === 0 ? renewFirst : renewLater));
        cohort.count -= lost;
        cohort.renewals += 1;
        cohort.due += 12;
        left += lost;
        cash += cohort.count * cohort.price * 12;
      }
      // A yearly upgrade is paid at once, for the nine months left on average.
      const upgrade = (cohort.renewals === 0 ? future.upgradeEarly * 0.6 : future.upgradeLater) * part;
      cash += cohort.count * cohort.price * upgrade * 9;
      cohort.price *= 1 + upgrade;
    }

    const newYearly = started * clamp(yearlyShare + a.yearlyShare.bump[i], 0, 1);
    const newMonthly = started - newYearly;
    const drift = drifted(a.price.drift, future.priceDrift, t);
    monthly.push({ month: i, count: newMonthly, price: priceMonthly * drift, renewing: 1 });
    yearly.push({ due: i + 12, count: newYearly, price: priceYearly * drift, renewals: 0 });
    cash += newMonthly * priceMonthly * drift * a.cash.monthly[i];
    cash += newYearly * priceYearly * drift * 12 * a.cash.yearly[i];
    cash += started * a.cash.passes.share * a.cash.passes.price;

    let mrr = 0;
    let customers = 0;
    for (const cohorts of [monthly, yearly]) {
      for (const cohort of cohorts) {
        mrr += cohort.count * cohort.price;
        customers += cohort.count;
      }
    }
    const at = run * width + i;
    out.signups[at] = signups[i];
    out.started[at] = started;
    out.left[at] = left;
    out.cash[at] = cash * a.cash.keptAfterRefunds;
    out.paying[at] = customers;
    out.mrr[at] = mrr;
  }
}

/** Value at `share` of the way through a sorted list. */
function percentile(sorted: ArrayLike<number>, share: number): number {
  const at = (sorted.length - 1) * share;
  const low = Math.floor(at);
  const high = Math.min(low + 1, sorted.length - 1);
  return sorted[low] + (sorted[high] - sorted[low]) * (at - low);
}

/** Share of futures, those closest to the middle, that are averaged into the reported one. */
const MIDDLE_SHARE = 0.02;
/** Futures played between two pauses, so other requests on the instance get their turn. */
const BATCH = 250;

/**
 * Plays `runs` futures and reports the middle one and the range 8 in 10 fall in.
 *
 * The middle is the average of the futures closest to the median of both MRR
 * and total cash, not the median of each column on its own, so the columns of
 * the table add up: customers + new - lost, cash + cash.
 */
export async function project(
  start: Start, a: Assumptions, corrections: Corrections, options: { seed: number; runs: number; months: number },
): Promise<Projection> {
  const { runs, months } = options;
  const { from } = start;
  const width = months + 1;
  const calendar = timetable(start, a, months);
  const out = Object.fromEntries(
    SERIES.map((name) => [name, new Float64Array(runs * width)])) as Record<Series, Float64Array>;
  const source = random(options.seed);
  for (let run = 0; run < runs; run += 1) {
    play(start, a, corrections, drawFuture(a, source, months), calendar, run, out);
    if (run % BATCH === BATCH - 1) await new Promise((resolve) => setImmediate(resolve));
  }

  const totalCash = new Float64Array(runs * width);
  for (let run = 0; run < runs; run += 1) {
    let sum = start.cash;
    for (let i = from; i < width; i += 1) {
      sum += out.cash[run * width + i];
      totalCash[run * width + i] = sum;
    }
  }

  const empty = () => new Array<number>(width).fill(0);
  const result: Projection = {
    signups: empty(), started: empty(), left: empty(), cash: empty(), paying: empty(), mrr: empty(),
    totalCash: empty(), mrrLow: empty(), mrrHigh: empty(), cashLow: empty(), cashHigh: empty(),
  };

  const distance = new Float64Array(runs);
  const column = new Float64Array(runs);
  const readRange = (values: Float64Array, i: number, low: number[], high: number[]) => {
    for (let run = 0; run < runs; run += 1) column[run] = values[run * width + i];
    column.sort();
    low[i] = percentile(column, 0.1);
    high[i] = percentile(column, 0.9);
    // The month being lived is nearly the same in every future, so it says nothing about which is typical.
    if (i === from && i < months) return;
    const middle = percentile(column, 0.5);
    for (let run = 0; run < runs; run += 1) distance[run] += Math.log(values[run * width + i] / middle) ** 2;
  };
  for (let i = from; i < width; i += 1) {
    readRange(out.mrr, i, result.mrrLow, result.mrrHigh);
    readRange(totalCash, i, result.cashLow, result.cashHigh);
  }

  const middle = Array.from({ length: runs }, (_, run) => run)
    .sort((x, y) => distance[x] - distance[y])
    .slice(0, Math.max(1, Math.round(runs * MIDDLE_SHARE)));
  for (let i = from; i < width; i += 1) {
    const average = (values: Float64Array) => middle.reduce((sum, run) => sum + values[run * width + i], 0) / middle.length;
    for (const name of SERIES) result[name][i] = average(out[name]);
    result.totalCash[i] = average(totalCash);
  }
  return result;
}
