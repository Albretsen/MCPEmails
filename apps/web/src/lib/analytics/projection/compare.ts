/**
 * What /admin/growth/projection shows: the original projection beside what has
 * happened and what the live projection says now. All money comes out in NOK,
 * at the one rate the original was made with.
 */

import { DAY, addMonths, calendarMonth, dayStart, monthStart, nextDay, osloMonth } from './calendar.ts';
import type { Customer, Flows, Live, Measures, Original, People } from './live.ts';

/** `ahead` is always the good side: more money, or fewer cancellations. */
export type Status = 'on' | 'ahead' | 'behind' | 'farAhead' | 'farBehind';

/** `status` is null while it is too early in the month to tell. */
export type Compared = { actual: number; projected: number; diff: number; status: Status | null };

type Money = { mrr: number; totalCash: number };
type Figures = Money & Flows & { paying: number };

export type MonthRow = {
  /** `YYYY-MM` */
  month: string;
  when: 'past' | 'now' | 'coming';
  original: Figures & { mrrLow: number; mrrHigh: number };
  /** What happened in a past month, the live projection otherwise. Null if no day of it was recorded. */
  latest: Figures | null;
};

export type OutlookRow = {
  month: string;
  original: Money;
  live: Money;
  /** Of the live projection's MRR, against the original. */
  status: Status;
  /** What the live projection said a week or so ago. */
  before: Money | null;
};

/** A point on a chart line, `at` in Unix seconds. */
export type Point = Money & { at: number };
export type OriginalPoint = Point & { paying: number; mrrLow: number; mrrHigh: number; cashLow: number; cashHigh: number };

export type Board = {
  madeAt: number;
  asOf: number;
  nokPerUsd: number;
  /** The worst of MRR today, total cash today and the live projection at `goal`. */
  verdict: Status;
  now: Record<'mrr' | 'totalCash' | 'paying' | 'signups' | 'started' | 'left', Compared>;
  /** The next end of a year. */
  goal: OutlookRow;
  outlook: OutlookRow[];
  /** The day `before` was recorded. */
  beforeDay: string | null;
  measures: Measures;
  months: MonthRow[];
  lines: { actual: Point[]; original: OriginalPoint[]; live: Point[] };
};

/** One day of `growth_projection_days`, oldest first. USD. */
export type DayRow = Money & { day: string; paying: number };
/** The live projection of an earlier day, by projection month. USD. */
export type Before = { day: string; mrr: number[]; totalCash: number[] };

/** Differences up to 3% are noise, and up to 10% are close. */
const NOISE = 0.03;
const CLOSE = 0.1;
/** Days into a month before its running counts say anything. */
const SETTLED_DAYS = 7;

/**
 * On track means within 10% of the original and inside its low to high range,
 * or within 3% whatever the range. Missing one of the two is ahead or behind,
 * missing both is far ahead or far behind.
 */
export function judge(actual: number, projected: number, low = -Infinity, high = Infinity): Status {
  const diff = actual / projected - 1;
  const far = Math.abs(diff) > CLOSE;
  const outside = actual < low || actual > high;
  if (Math.abs(diff) <= NOISE || (!far && !outside)) return 'on';
  if (far && outside) return diff > 0 ? 'farAhead' : 'farBehind';
  return diff > 0 ? 'ahead' : 'behind';
}

/** For a count that runs through the month. Chance alone stays within 1.64 standard deviations 9 times in 10. */
export function judgeCount(actual: number, projected: number, days: number): Status | null {
  if (days < SETTLED_DAYS || projected <= 0) return null;
  const diff = actual / projected - 1;
  if (Math.abs(diff) <= Math.max(CLOSE, 1.64 / Math.sqrt(projected))) return 'on';
  return diff > 0 ? 'ahead' : 'behind';
}

const WORST_FIRST: Status[] = ['farBehind', 'behind', 'on', 'ahead', 'farAhead'];
const FLIP: Record<Status, Status> = { on: 'on', ahead: 'behind', behind: 'ahead', farAhead: 'farBehind', farBehind: 'farAhead' };

/** The original as a line in time: its starting point, then the end of each month. */
function originalLine({ madeAt, start, projection, months }: Original): OriginalPoint[] {
  const cohorts = [...start.monthly, ...start.yearly];
  const mrr = cohorts.reduce((total, cohort) => total + cohort.count * cohort.price, 0);
  const paying = cohorts.reduce((total, cohort) => total + cohort.count, 0);
  const line: OriginalPoint[] = [{
    at: Date.parse(madeAt) / 1000, paying,
    mrr, mrrLow: mrr, mrrHigh: mrr, totalCash: start.cash, cashLow: start.cash, cashHigh: start.cash,
  }];
  for (let i = 0; i <= months; i += 1) {
    line.push({
      at: monthStart(addMonths(start.firstMonth, i + 1)),
      paying: projection.paying[i],
      mrr: projection.mrr[i], mrrLow: projection.mrrLow[i], mrrHigh: projection.mrrHigh[i],
      totalCash: projection.totalCash[i], cashLow: projection.cashLow[i], cashHigh: projection.cashHigh[i],
    });
  }
  return line;
}

/** A line's value at a moment between two of its points. */
export function valueAt<P extends { at: number }>(line: P[], at: number, read: (point: P) => number): number {
  const next = line.findIndex((point) => point.at >= at);
  if (next === -1) return read(line[line.length - 1]);
  if (next === 0) return read(line[0]);
  const [a, b] = [line[next - 1], line[next]];
  return read(a) + ((read(b) - read(a)) * (at - a.at)) / (b.at - a.at);
}

export function buildBoard({ original, live, customers, people, totalCash, days, before, now }: {
  original: Original; live: Live; customers: Customer[]; people: People; totalCash: number;
  days: DayRow[]; before: Before | null; now: number;
}): Board {
  const { projection, start, soFar, months } = original;
  const { from } = live;
  const kr = (usd: number) => usd * original.nokPerUsd;
  const madeAt = Date.parse(original.madeAt) / 1000;
  const monthOf = (i: number) => addMonths(start.firstMonth, i);
  const line = originalLine(original);

  /** The last recorded day of each month. */
  const closing = new Map(days.map((row) => [row.day.slice(0, 7), row]));
  const counts = new Map<string, Omit<Flows, 'cash'>>();
  const add = (month: string, key: 'signups' | 'started' | 'left', by: number) => {
    const row = counts.get(month) ?? { signups: 0, started: 0, left: 0 };
    row[key] += by;
    counts.set(month, row);
  };
  for (const row of people.days) add(row.day.slice(0, 7), 'signups', row.joined);
  for (const customer of customers) {
    add(osloMonth(customer.started), 'started', 1);
    if (customer.ended !== null) add(osloMonth(customer.ended), 'left', 1);
  }
  /** Total cash as a month began: the last day recorded before it, else what the original started its first month with. */
  const cashBefore = (month: string) =>
    days.findLast((row) => row.day < `${month}-01`)?.totalCash ?? start.cash - soFar.cash;
  const happened = (month: string, closedAt: number): Flows => ({
    signups: 0, started: 0, left: 0, ...counts.get(month), cash: closedAt - cashBefore(month),
  });
  const soFarThisMonth = happened(monthOf(from), totalCash);

  const figures = (of: typeof projection, i: number, already: Flows | null): Figures => ({
    mrr: kr(of.mrr[i]), totalCash: kr(of.totalCash[i]), paying: of.paying[i],
    signups: of.signups[i] + (already?.signups ?? 0), started: of.started[i] + (already?.started ?? 0),
    left: of.left[i] + (already?.left ?? 0), cash: kr(of.cash[i] + (already?.cash ?? 0)),
  });
  const rows = Array.from({ length: months + 1 }, (_, i): MonthRow => {
    const month = monthOf(i);
    const first = figures(projection, i, i === 0 ? soFar : null);
    const closed = closing.get(month);
    const past = (): Figures | null => {
      if (!closed) return null;
      const flows = happened(month, closed.totalCash);
      return { ...flows, cash: kr(flows.cash), mrr: kr(closed.mrr), totalCash: kr(closed.totalCash), paying: closed.paying };
    };
    return {
      month, when: i < from ? 'past' : i === from ? 'now' : 'coming',
      original: { ...first, mrrLow: kr(projection.mrrLow[i]), mrrHigh: kr(projection.mrrHigh[i]) },
      latest: i < from ? past() : figures(live.projection, i, i === from ? soFarThisMonth : null),
    };
  });

  // Where things stand now, against the original at this very moment.
  const paying = customers.filter((customer) => customer.ended === null);
  const mrr = paying.reduce((total, customer) => total + customer.price, 0);
  const against = (actual: number, projected: number, status: Status | null): Compared =>
    ({ actual, projected, diff: projected > 0 ? actual / projected - 1 : 0, status });
  const level = (actual: number, read: (p: OriginalPoint) => number, low?: (p: OriginalPoint) => number, high?: (p: OriginalPoint) => number) => {
    const projected = valueAt(line, now, read);
    return against(actual, projected, judge(actual, projected, low && valueAt(line, now, low), high && valueAt(line, now, high)));
  };
  const begins = Math.max(monthStart(monthOf(from)), from === 0 ? madeAt : 0);
  const gone = (now - begins) / (monthStart(monthOf(from + 1)) - begins);
  const count = (key: 'signups' | 'started' | 'left') => {
    const projected = projection[key][from] * gone + (from === 0 ? soFar[key] : 0);
    const status = judgeCount(soFarThisMonth[key], projected, (now - monthStart(monthOf(from))) / DAY);
    return against(soFarThisMonth[key], projected, key === 'left' && status ? FLIP[status] : status);
  };
  const inKr = ({ actual, projected, ...rest }: Compared): Compared => ({ actual: kr(actual), projected: kr(projected), ...rest });
  const money = ({ at, mrr: m, totalCash: c }: Point): Point => ({ at, mrr: kr(m), totalCash: kr(c) });
  const today = { at: now, mrr, totalCash };

  const priced = (measure: Measures['priceMonthly']) => ({
    ...measure, assumed: kr(measure.assumed), used: kr(measure.used),
    measured: measure.measured === null ? null : kr(measure.measured),
  });

  // This month's end, then the end of every quarter.
  const outlook = rows.flatMap((row, i): OutlookRow[] => {
    if (!row.latest || i < from || (i > from && calendarMonth(row.month) % 3 !== 2)) return [];
    return [{
      month: row.month,
      original: { mrr: row.original.mrr, totalCash: row.original.totalCash },
      live: { mrr: row.latest.mrr, totalCash: row.latest.totalCash },
      status: judge(row.latest.mrr, row.original.mrr, row.original.mrrLow, row.original.mrrHigh),
      before: before && before.mrr[i] ? { mrr: kr(before.mrr[i]), totalCash: kr(before.totalCash[i]) } : null,
    }];
  });
  const goal = outlook.find((row, i) => i > 0 && calendarMonth(row.month) === 11) ?? outlook[outlook.length - 1];
  const mrrNow = level(mrr, (p) => p.mrr, (p) => p.mrrLow, (p) => p.mrrHigh);
  const cashNow = level(totalCash, (p) => p.totalCash, (p) => p.cashLow, (p) => p.cashHigh);

  return {
    madeAt, asOf: now, nokPerUsd: original.nokPerUsd, goal, outlook,
    verdict: WORST_FIRST.find((status) => [mrrNow.status, cashNow.status, goal.status].includes(status)) ?? 'on',
    now: {
      mrr: inKr(mrrNow), totalCash: inKr(cashNow),
      paying: level(paying.length, (p) => p.paying),
      signups: count('signups'), started: count('started'), left: count('left'),
    },
    beforeDay: before?.day ?? null,
    measures: { ...live.measures, priceMonthly: priced(live.measures.priceMonthly), priceYearly: priced(live.measures.priceYearly) },
    months: rows,
    lines: {
      actual: [...days.map((row) => ({ at: dayStart(nextDay(row.day)), mrr: row.mrr, totalCash: row.totalCash })).filter((p) => p.at < now), today].map(money),
      original: line.map((p) => ({
        ...money(p), paying: p.paying,
        mrrLow: kr(p.mrrLow), mrrHigh: kr(p.mrrHigh), cashLow: kr(p.cashLow), cashHigh: kr(p.cashHigh),
      })),
      live: [today, ...rows.flatMap((_, i) => (i < from ? []
        : [{ at: monthStart(monthOf(i + 1)), mrr: live.projection.mrr[i], totalCash: live.projection.totalCash[i] }]))].map(money),
    },
  };
}
