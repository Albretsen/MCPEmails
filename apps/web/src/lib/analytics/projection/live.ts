/** The frozen projection remains the comparison series. Live estimates use rolling cohorts. */
import { fitConversion, holiday, steadyPrices, type Acquisition } from './calibration.ts';
import { DAY, addMonths, dayStart, daysIn, monthStart, monthsBetween, nextDay, osloDay, osloMonth, renewalAt } from './calendar.ts';
import {
  cancelStep, paidBy, project, type Assumptions, type Correction, type Corrections, type Projection, type Start,
} from './model.ts';
import { monthOf, toUsdMinor } from '../fx.ts';
import { netMonthlyMinor, type SubscriptionFacts } from '../revenue-math.ts';

export type Flows = { signups: number; started: number; left: number; cash: number };

/** The projection as it was made: the payload of the private `growth_projections` row. Money in USD. */
export type Original = {
  madeAt: string;
  /** Fixed, so a move in the exchange rate never reads as growth. */
  nokPerUsd: number;
  seed: number;
  runs: number;
  months: number;
  assumptions: Assumptions;
  start: Start;
  /** Month 0 up to `madeAt`; `projection` holds the rest of it. */
  soFar: Flows;
  projection: Projection;
};

/** What `growth_projection_people` returns. */
export type People = Partial<Acquisition> & {
  /** Signups per Oslo day, and how many of them have not paid or left. */
  days: { day: string; joined: number; open: number }[];
  /** Per age range in `Assumptions.paying.ages`: days people spent in it without paying, and how many started to. */
  ages: { days: number; paid: number }[];
};

/** A customer who pays or has paid, in USD a month. Dates are Unix seconds. */
export type Customer = { started: number; ended: number | null; yearly: boolean; price: number; periodEnd?: number; stopping?: boolean };

const EVER_PAID = new Set(['active', 'past_due', 'unpaid', 'canceled']);

/** The customers the board counts in MRR, and those who have left. */
export function customersFrom(facts: SubscriptionFacts[], now: number): Customer[] {
  return facts.flatMap((sub) => {
    if (sub.internal || sub.paused || !EVER_PAID.has(sub.status)) return [];
    const minor = toUsdMinor(netMonthlyMinor(sub), sub.currency, monthOf(sub.endedAt ?? now));
    if (!minor) return [];
    const ended = sub.status === 'canceled' ? sub.endedAt : null;
    return [{ started: sub.createdAt, ended, yearly: sub.billingInterval === 'year', price: minor / 100,
      ...(sub.periodEnd && sub.periodEnd > now ? { periodEnd: sub.periodEnd } : {}),
      ...(ended === null && sub.cancelAtPeriodEnd && (!sub.cancelAt || !sub.periodEnd || sub.cancelAt <= sub.periodEnd)
        ? { stopping: true } : {}),
    }];
  });
}

/** How far back a rate is measured. Signups move faster than the rest. */
const SIGNUP_DAYS = 28;
const RATE_DAYS = 56;

/** Start of the period rates are measured over: whole days, so it holds still while the board is open. */
export function measuredFrom(original: Original, now: number): number {
  return Math.max(Date.parse(original.madeAt) / 1000, dayStart(osloDay(now - RATE_DAYS * DAY)));
}

/** Month of the projection `at` falls in, and months since the end of month 0. */
function position(original: Original, at: number): { month: number; t: number } {
  const calendar = osloMonth(at);
  const month = monthsBetween(original.start.firstMonth, calendar);
  const left = (monthStart(addMonths(calendar, 1)) - at) / DAY / daysIn(calendar);
  return { month, t: Math.max(0, month - left) };
}

/** Signups a week the original expects at `t`, in an ordinary month. */
function expectedWeekly({ start, assumptions, projection, months }: Original, t: number): number {
  // Month i is projected as a whole, so its level belongs to its middle: t = i - 0.5.
  const level = (i: number) => (i === 0 ? start.weekly
    : (projection.signups[i] * 7) / daysIn(addMonths(start.firstMonth, i)) / assumptions.signups.season[i]);
  if (t < 0.5) return level(0) + (level(1) - level(0)) * (t / 0.5);
  const i = Math.min(months, Math.floor(t + 0.5));
  const next = Math.min(months, i + 1);
  return level(i) + (level(next) - level(i)) * (t + 0.5 - i);
}

/** Today's customers, unpaid signups and cash as the model's starting point. */
export function startFrom(
  original: Original, customers: Customer[], people: People, cash: number, now: number,
): Start {
  const { firstMonth } = original.start;
  const { month: from, t } = position(original, now);
  const monthOfProjection = (at: number) => monthsBetween(firstMonth, osloMonth(at));
  const paying = customers.filter((customer) => customer.ended === null);

  const monthly = new Map<string, Start['monthly'][number]>();
  const yearly = new Map<string, Start['yearly'][number]>();
  for (const customer of paying) {
    const every = customer.yearly ? 12 : 1;
    let renewals = 0;
    while (renewalAt(customer.started, every * (renewals + 1)) <= now) renewals += 1;
    const due = monthOfProjection(customer.periodEnd ?? renewalAt(customer.started, every * (renewals + 1)));
    if (customer.yearly) {
      const key = `${due}:${renewals}`;
      const cohort = yearly.get(key) ?? { due, renewals, count: 0, price: 0 };
      cohort.count += 1;
      cohort.price += customer.price;
      yearly.set(key, cohort);
    } else {
      // The month renewals are counted from: the one it started in, except for a few
      // who started just after midnight on the 1st, when Stripe's UTC day was the month before.
      const month = due - renewals - 1;
      const key = `${month}:${due}`;
      const cohort = monthly.get(key) ?? { month, count: 0, price: 0, renewing: 0, scheduled: 0 };
      if (customer.stopping) cohort.scheduled = (cohort.scheduled ?? 0) + 1;
      cohort.count += 1;
      cohort.price += customer.price;
      if (due === from) cohort.renewing += 1;
      monthly.set(key, cohort);
    }
  }

  const waiting = new Array<number>(original.months + 1).fill(0);
  for (const { day, open } of people.days) {
    if (open === 0) continue;
    const joined = (dayStart(day) + Math.min(dayStart(nextDay(day)), now)) / 2;
    const paidAt = (at: number) => paidBy(original.assumptions.paying, (at - joined) / DAY);
    let paid = paidAt(now);
    const unpaid = 1 - paid;
    for (let i = from; i <= original.months; i += 1) {
      const next = paidAt(monthStart(addMonths(firstMonth, i + 1)));
      waiting[i] += (open * (next - paid)) / unpaid;
      paid = next;
    }
  }

  return {
    firstMonth, from, t,
    daysLeft: (monthStart(addMonths(firstMonth, from + 1)) - now) / DAY,
    monthly: [...monthly.values()].map((c) => ({ ...c, price: c.price / c.count, renewing: c.renewing / c.count })),
    yearly: [...yearly.values()].map((c) => ({ ...c, price: c.price / c.count })),
    weekly: expectedWeekly(original, t),
    waiting,
    cash,
  };
}

/** One assumption beside what was measured. `seen` is how many signups, sales or renewals that rests on. */
export type Measure = { assumed: number; measured: number | null; used: number; seen: number };
export type Measures = Record<keyof Corrections, Measure>;

/**
 * Blends an assumption with what was measured. The assumption counts as
 * `1 / spread²` observations, fewer as the projection ages, so a few days of
 * noise barely move it and a few months of data replace it.
 */
function learn(spread: number, t: number, observations: number, ratio: number): Correction {
  const prior = 1 / (spread ** 2 * (1 + t / 4));
  return {
    factor: (prior + observations * ratio) / (prior + observations),
    spread: Math.min(1, 1 / (spread * Math.sqrt(prior + observations))),
  };
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => sum(values) / values.length;

export function measure(
  original: Original, customers: Customer[], people: People, now: number,
): { corrections: Corrections; measures: Measures; assumptions: Assumptions } {
  const a = steadyPrices(original.assumptions);
  const { t } = position(original, now);
  const madeAt = Date.parse(original.madeAt) / 1000;
  const since = measuredFrom(original, now);
  const drift = (yearly: number) => Math.exp((yearly * t) / 12);

  const corrections = {} as Corrections;
  const measures = {} as Measures;
  /** `observed` against `expected`, where `observations` says how sure the comparison is. */
  const compare = (key: keyof Corrections, about: {
    assumed: number; spread: number; observed: number; expected: number; observations: number; seen: number;
  }) => {
    const { assumed, observed, expected, observations, seen } = about;
    const ratio = expected > 0 ? observed / expected : null;
    const correction = ratio === null ? { factor: 1, spread: 1 } : learn(about.spread, t, observations, ratio);
    corrections[key] = correction;
    measures[key] = { assumed, measured: ratio === null ? null : assumed * ratio, used: assumed * correction.factor, seen };
  };

  // Signups, over whole days only: today is not over, and a day's profile is not flat.
  const today = osloDay(now);
  const joined = new Map(people.days.map((row) => [row.day, row.joined]));
  // Balance weekdays. A few strong weekdays after Christmas must not
  // reset the acquisition baseline for the entire forecast.
  const weekdays = Array.from({ length: 7 }, () => [] as { expected: number; joined: number }[]);
  for (let day = nextDay(osloDay(madeAt)); day < today; day = nextDay(day)) {
    const noon = position(original, dayStart(day) + DAY / 2);
    if (holiday(day)) continue;
    weekdays[new Date(day).getUTCDay()].push({
      expected: (expectedWeekly(original, noon.t) / 7) * a.signups.season[noon.month],
      joined: joined.get(day) ?? 0,
    });
  }
  const weeks = Math.min(SIGNUP_DAYS / 7, ...weekdays.map((days) => days.length));
  const recent = weeks ? weekdays.flatMap((days) => days.slice(-weeks)) : [];
  const { carry, month, single } = a.signups.noise;
  compare('signups', {
    assumed: expectedWeekly(original, t), spread: a.signups.levelSpread,
    observed: sum(recent.map((day) => day.joined)), expected: sum(recent.map((day) => day.expected)),
    observations: recent.length / 30 / (month ** 2 / (1 - carry ** 2) + single ** 2),
    seen: sum(recent.map((day) => day.joined)),
  });

  // Compatibility with cached responses during a rolling migration.
  // Do not inflate conversions for a guessed year-end slowdown.
  const fitted = people.bands && people.mix ? fitConversion(a.paying, { bands: people.bands, mix: people.mix }) : null;
  if (fitted) {
    const used = paidBy(fitted.paying, 365);
    corrections.paying = { factor: 1, spread: 1 };
    measures.paying = {
      assumed: a.paying.level * drift(a.paying.drift) * paidBy(a.paying, 365),
      measured: fitted.seen ? used : null, used, seen: fitted.seen,
    };
  } else {
    const daily: number[] = [];
    for (let at = since; at < now; at += DAY) {
      daily.push(holiday(osloDay(at)) ? 1 : a.paying.season[position(original, at).month]);
    }
    const level = a.paying.level * drift(a.paying.drift);
    const payers = sum(people.ages.map((age) => age.paid));
    const expectedPayers = daily.length === 0 ? 0
      : sum(people.ages.map((age, i) => age.days * (a.paying.rates[i] ?? 0))) * level * mean(daily);
    compare('paying', {
      assumed: level * paidBy(a.paying, 365), spread: a.paying.spread,
      observed: payers, expected: expectedPayers, observations: expectedPayers, seen: payers,
    });
  }

  // What new customers buy.
  const fresh = customers.filter((customer) => customer.started > since && customer.started <= now);
  for (const [key, yearly, list, spread] of [
    ['priceMonthly', false, a.price.monthly, a.price.monthlySpread],
    ['priceYearly', true, a.price.yearly, a.price.yearlySpread],
  ] as const) {
    const prices = fresh.filter((customer) => customer.yearly === yearly).map((customer) => customer.price);
    const assumed = list * drift(a.price.drift);
    compare(key, {
      assumed, spread, observed: sum(prices), expected: prices.length * assumed,
      // Prices vary by about half their average, so four sales pin it down like one count of each.
      observations: prices.length * 4, seen: prices.length,
    });
  }
  const yearlyShares = fresh.map((customer) => a.yearlyShare.mid + a.yearlyShare.bump[position(original, customer.started).month]);
  compare('yearlyShare', {
    assumed: a.yearlyShare.mid, spread: a.yearlyShare.spread / a.yearlyShare.mid,
    observed: fresh.filter((customer) => customer.yearly).length, expected: sum(yearlyShares),
    observations: sum(yearlyShares) / (1 - a.yearlyShare.mid), seen: fresh.length,
  });

  // Renewals that came up, and who left at them.
  const { steps, shared, lateShared } = a.cancel;
  const group = () => ({ due: 0, expected: 0, left: 0 });
  const [first, later, yearly] = [group(), group(), group()];
  for (const customer of customers) {
    const every = customer.yearly ? 12 : 1;
    // Yearly renewals are few, so every one since the original counts.
    const from = customer.yearly ? madeAt : since;
    // Leaving before the first renewal counts as leaving at it, and a failed
    // renewal that ends weeks after it was due still belongs to that renewal.
    const ended = customer.ended === null ? Infinity : Math.max(customer.ended, renewalAt(customer.started, every));
    const groupOf = (renewal: number) => (customer.yearly ? yearly : renewal === 1 ? first : later);
    let renewal = 0;
    for (;;) {
      const at = renewalAt(customer.started, every * (renewal + 1));
      if (at > Math.min(now, ended)) break;
      renewal += 1;
      if (at <= from) continue;
      groupOf(renewal).due += 1;
      groupOf(renewal).expected += customer.yearly ? 1 - a.renew.first : steps[cancelStep(renewal)].mid;
    }
    if (ended > from && ended <= now) groupOf(renewal).left += 1;
  }
  for (const [key, counted, spread, usual] of [
    ['cancelFirst', first, Math.hypot(shared, steps[0].spread), steps[0].mid],
    ['cancelLater', later, Math.hypot(shared, lateShared, steps[2].spread), steps[2].mid],
  ] as const) {
    compare(key, {
      assumed: counted.due > 0 ? counted.expected / counted.due : usual, spread,
      observed: counted.left, expected: counted.expected, observations: counted.expected, seen: counted.due,
    });
  }
  compare('renewYearly', {
    assumed: a.renew.first, spread: a.renew.spread / a.renew.first,
    observed: yearly.due - yearly.left, expected: yearly.due * a.renew.first,
    observations: (yearly.due * a.renew.first) / (1 - a.renew.first), seen: yearly.due,
  });

  return { corrections, measures, assumptions: fitted ? { ...a, paying: fitted.paying } : a };
}

export type Live = { projection: Projection; measures: Measures; from: number };

export async function projectLive(
  original: Original, customers: Customer[], people: People, cash: number, now: number,
): Promise<Live> {
  const { corrections, measures, assumptions } = measure(original, customers, people, now);
  const start = startFrom({ ...original, assumptions }, customers, people, cash, now);
  const projection = await project(start, assumptions, corrections, original);
  return { projection, measures, from: start.from };
}
