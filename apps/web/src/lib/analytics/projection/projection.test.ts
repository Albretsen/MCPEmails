/** Every number here is made up. The real ones live in the database only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DAY, addMonths, dayStart, daysIn, monthStart, nextDay, osloDay, osloMonth, renewalAt } from './calendar.ts';
import { buildBoard, judge, judgeCount, valueAt, type DayRow } from './compare.ts';
import { customersFrom, measure, measuredFrom, projectLive, startFrom, type Customer, type Original, type People } from './live.ts';
import { cancelStep, paidBy, project, type Assumptions, type Corrections, type Start } from './model.ts';

const MONTHS = 14;
const MADE_AT = '2030-03-20T12:00:00+01:00';
const FIRST_MONTH = '2030-03';
const madeAt = Date.parse(MADE_AT) / 1000;
const every = (value: number) => new Array<number>(MONTHS + 1).fill(value);

/** `spread` scales everything uncertain: near 0 there is only one future. */
function assumptions(spread: number): Assumptions {
  return {
    signups: {
      levelSpread: 0.3 * spread,
      sources: [{ weekly: 5_000, ceiling: 1.6, spread: 0.3 * spread, halfLife: 4 }, { weekly: 2_000, ceiling: 1.1, spread: 0.3 * spread, halfLife: 2 }],
      ceilingSpread: 0.2 * spread, halfLifeSpread: 0.3 * spread,
      fresh: { weekly: 300, spread: 0.5 * spread, halfLife: 6, halfLifeSpread: 0.2 * spread },
      yearlyGrowth: { mid: 0.1, spread: 0.1 * spread },
      fade: { chance: 0.2 * spread, start: [2, 9], monthly: [0.02, 0.05] },
      noise: { carry: 0.5, month: 0.05 * spread, single: 0.03 * spread, walk: 0.03 * spread },
      season: [0.8, 1, 1.1, 0.9, 1, 0.8, 0.9, 1, 1.1, 1, 0.8, 1, 1, 1.1, 1],
    },
    paying: {
      ages: [0, 1, 7, 30, 90, 365], rates: [0.03, 0.005, 0.002, 0.0005, 0.0001],
      level: 1, spread: 0.1 * spread, drift: 0, driftSpread: 0.05 * spread, season: every(1),
    },
    price: { monthly: 20, monthlySpread: 0.05 * spread, yearly: 15, yearlySpread: 0.05 * spread, drift: 0, driftSpread: 0.03 * spread },
    yearlyShare: { mid: 0.3, spread: 0.05 * spread, min: 0.1, max: 0.5, bump: every(0).map((_, i) => (i === 8 ? 0.1 : 0)) },
    cancel: {
      shared: 0.1 * spread, lateShared: 0.2 * spread, improvement: 0,
      steps: [0.12, 0.1, 0.08, 0.06, 0.05].map((mid) => ({ mid, spread: 0.1 * spread, min: 0.01, max: 0.4 })),
    },
    renew: { first: 0.6, spread: 0.1 * spread, min: 0.3, max: 0.9, laterGain: 0.1, laterMax: 0.95 },
    upgrades: { early: 0, earlySpread: 0, later: 0, laterSpread: 0 },
    events: {
      severe: { chance: 0.01 * spread, level: [0.2, 0.5], cancel: [1.5, 2] },
      setback: { chance: 0.03 * spread, level: [0.5, 0.9], cancel: [1.1, 1.4] },
      boost: { chance: 0.03 * spread, laterChance: 0.01 * spread, level: [1.1, 1.4] },
    },
    cash: { monthly: every(1), yearly: every(1), passes: { share: 0, price: 0 }, keptAfterRefunds: 1 },
  };
}

const NO_CHANGE = Object.fromEntries((['signups', 'paying', 'priceMonthly', 'priceYearly', 'yearlyShare', 'cancelFirst', 'cancelLater', 'renewYearly'] as const)
  .map((key) => [key, { factor: 1, spread: 1 }])) as Corrections;

/** Every `1 / share`th caller, evenly. */
function oneIn() {
  const owed = new Map<string, number>();
  return (group: string, share: number) => {
    const total = (owed.get(group) ?? 0.5) + share;
    owed.set(group, total % 1);
    return total >= 1;
  };
}

type Signups = { day: string; joined: number }[];

/** The unpaid, by signup day, and what they did between `since` and `now`. */
function peopleFrom(signups: Signups, a: Assumptions, since: number, now: number, payFaster = 1): People {
  const ages = a.paying.rates.map(() => ({ days: 0, paid: 0 }));
  const paid = (age: number) => 1 - (1 - paidBy(a.paying, age)) ** payFaster;
  for (const { day, joined } of signups) {
    const at = dayStart(day) + DAY / 2;
    for (let from = Math.max(since, at); from < now; from += DAY / 4) {
      const [age, later] = [(from - at) / DAY, (Math.min(now, from + DAY / 4) - at) / DAY];
      const range = ages[a.paying.ages.findLastIndex((low) => low <= age)];
      if (!range) continue;
      range.days += joined * (1 - paid(age)) * (later - age);
      range.paid += joined * (paid(later) - paid(age));
    }
  }
  return {
    ages,
    days: signups.map(({ day, joined }) => ({ day, joined, open: joined * (1 - paid(Math.max(0, now - dayStart(day) - DAY / 2) / DAY)) })),
  };
}

const EARLIER = 100;
const earlierSignups: Signups = Array.from({ length: EARLIER }, (_, i) => ({ day: osloDay(madeAt - (EARLIER - i) * DAY), joined: 900 }));

/** An original made on MADE_AT for a business with a few months behind it. */
async function originalWith(spread: number, runs: number): Promise<Original> {
  const a = assumptions(spread);
  const customers: Customer[] = Array.from({ length: 3_000 }, (_, i) => {
    const started = madeAt - (1 - i / 3_000) * 110 * DAY - 60;
    const yearly = i % 10 < 3;
    return { started, ended: null, yearly, price: yearly ? 15 : 20 };
  });
  const empty = { weekly: 7_000, firstMonth: FIRST_MONTH } as Start;
  const draft = { madeAt: MADE_AT, nokPerUsd: 10, seed: 7, runs, months: MONTHS, assumptions: a, start: empty,
    soFar: { signups: 17_000, started: 700, left: 40, cash: 30_000 }, projection: { signups: every(1) } } as Original;
  const start = startFrom(draft, customers, peopleFrom(earlierSignups, a, madeAt, madeAt), 100_000, madeAt);
  return { ...draft, start, projection: await project(start, a, NO_CHANGE, draft) };
}

/** A business that does what the original said, until `now`. */
function followed(original: Original, now: number, { signups = 1, payFaster = 1 } = {}) {
  const { projection, assumptions: a, start } = original;
  const leaves = oneIn();
  const joined: Signups = [...earlierSignups];
  const customers: Customer[] = [];
  const settle = (customer: Customer) => {
    for (let n = 1; ; n += 1) {
      const at = renewalAt(customer.started, customer.yearly ? 12 * n : n);
      if (at > now) break;
      if (at <= madeAt) continue;
      if (leaves(customer.yearly ? 'yearly' : `${cancelStep(n)}`, customer.yearly ? 1 - a.renew.first : a.cancel.steps[cancelStep(n)].mid)) {
        customers.push({ ...customer, ended: at });
        return;
      }
    }
    customers.push(customer);
  };
  for (let i = 0; i < 3_000; i += 1) {
    const yearly = i % 10 < 3;
    settle({ started: madeAt - (1 - i / 3_000) * 110 * DAY - 60, ended: null, yearly, price: yearly ? 15 : 20 });
  }
  const isYearly = oneIn();
  for (let i = 0; i <= MONTHS; i += 1) {
    const month = addMonths(FIRST_MONTH, i);
    const begins = i === 0 ? madeAt : monthStart(month);
    const ends = monthStart(addMonths(month, 1));
    if (begins >= now) break;
    for (let day = i === 0 ? osloDay(madeAt) : `${month}-01`; day.startsWith(month) && dayStart(day) < now; day = nextDay(day)) {
      const length = (Math.min(ends, dayStart(nextDay(day)), now) - Math.max(begins, dayStart(day))) / (ends - begins);
      joined.push({ day, joined: projection.signups[i] * length * signups });
    }
    const count = Math.round(projection.started[i]);
    for (let k = 0; k < count; k += 1) {
      const started = begins + ((ends - begins) * (k + 0.5)) / count;
      if (started > now) break;
      const yearly = isYearly('new', a.yearlyShare.mid + a.yearlyShare.bump[i]);
      const drift = Math.exp((a.price.drift * Math.max(0, i - 0.5)) / 12);
      settle({ started, ended: null, yearly, price: (yearly ? a.price.yearly : a.price.monthly) * drift });
    }
  }
  const people = peopleFrom(joined, a, measuredFrom(original, now), now, payFaster);
  const line = [{ at: madeAt, cash: start.cash }, ...projection.totalCash.map((cash, i) => ({ at: monthStart(addMonths(FIRST_MONTH, i + 1)), cash }))];
  return { customers, people, cash: valueAt(line, now, (point) => point.cash) };
}

const near = (actual: number, expected: number, share: number, what: string) =>
  assert.ok(Math.abs(actual / expected - 1) <= share, `${what}: ${actual} is not within ${share * 100}% of ${expected}`);

const certain = originalWith(0.001, 50);
const uncertain = originalWith(1, 2_000);

test('days and months are Oslo days and months, through both clock changes', () => {
  assert.equal(osloDay(Date.parse('2030-01-31T23:30:00Z') / 1000), '2030-02-01');
  assert.equal(osloMonth(Date.parse('2030-06-30T21:59:00Z') / 1000), '2030-06');
  assert.equal(dayStart('2030-03-31'), Date.parse('2030-03-30T23:00:00Z') / 1000);
  assert.equal(dayStart('2030-04-01'), Date.parse('2030-03-31T22:00:00Z') / 1000);
  assert.equal(dayStart('2030-10-28'), Date.parse('2030-10-27T23:00:00Z') / 1000);
  assert.equal(addMonths('2030-11', 3), '2031-02');
  assert.equal(daysIn('2032-02'), 29);
});

test('a subscription started on the 31st renews on the last day of shorter months', () => {
  const started = Date.parse('2030-01-31T10:00:00Z') / 1000;
  assert.equal(new Date(renewalAt(started, 1) * 1000).toISOString(), '2030-02-28T10:00:00.000Z');
  assert.equal(new Date(renewalAt(started, 2) * 1000).toISOString(), '2030-03-31T10:00:00.000Z');
});

test('the same inputs give the same projection, its columns add up and the range holds the middle', async () => {
  const { projection: p, start, assumptions: a, seed, runs } = await uncertain;
  assert.deepEqual(await project(start, a, NO_CHANGE, { seed, runs, months: MONTHS }), p);
  let paying = [...start.monthly, ...start.yearly].reduce((total, cohort) => total + cohort.count, 0);
  let cash = start.cash;
  for (let i = 0; i <= MONTHS; i += 1) {
    paying += p.started[i] - p.left[i];
    cash += p.cash[i];
    near(p.paying[i], paying, 1e-9, `customers in month ${i}`);
    near(p.totalCash[i], cash, 1e-9, `cash in month ${i}`);
    assert.ok(p.mrrLow[i] < p.mrr[i] && p.mrr[i] < p.mrrHigh[i], `month ${i} is inside its range`);
  }
});

test('the model starts where we are in the month, with the signups who can still pay', async () => {
  const original = await certain;
  const now = Date.parse('2030-06-16T00:00:00+02:00') / 1000;
  const day = '2030-04-17';
  const { t, daysLeft, weekly, waiting } = startFrom(original, [], { ages: [], days: [{ day, joined: 1_200, open: 1_000 }] }, 0, now);
  near(t, 2.5, 1e-9, 'half of the third month after the first is left');
  near(daysLeft, 15, 1e-9, 'days left');
  near(weekly, (original.projection.signups[3] * 7) / 30 / original.assumptions.signups.season[3], 1e-9, 'the level of the month we are in');

  const { paying } = original.assumptions;
  const age = (at: number) => (at - dayStart(day)) / DAY - 0.5;
  const unpaidAt = (at: number) => 1 - paidBy(paying, age(at));
  const coming = waiting.reduce((total, count) => total + count, 0);
  near(coming, 1_000 * (1 - unpaidAt(monthStart(addMonths(FIRST_MONTH, MONTHS + 1))) / unpaidAt(now)), 1e-9, 'of those still unpaid, how many will');
  assert.deepEqual(waiting.slice(0, 3), [0, 0, 0]);
});

test('a customer renews in the month Stripe says, however close to midnight they started', async () => {
  const original = await certain;
  const now = Date.parse('2030-04-10T12:00:00+02:00') / 1000;
  const cohorts = (started: string) => startFrom(original, [{ started: Date.parse(started) / 1000, ended: null, yearly: false, price: 10 }],
    { ages: [], days: [] }, 0, now).monthly.map(({ month, renewing }) => [month, renewing]);
  assert.deepEqual(cohorts('2030-03-05T12:00:00+01:00'), [[0, 0]], 'renewed on the 5th');
  assert.deepEqual(cohorts('2030-03-20T12:00:00+01:00'), [[0, 1]], 'renews on the 20th');
  assert.deepEqual(cohorts('2030-04-02T12:00:00+02:00'), [[1, 0]], 'started this month');
  // 28 February in UTC, so it renews on 28 March and again on 28 April.
  assert.deepEqual(cohorts('2030-03-01T00:30:00+01:00'), [[-1, 1]], 'started at half past midnight');
});

test('nothing has been measured on day one, so the live projection is the original', async () => {
  const original = await uncertain;
  const { customers, people, cash } = followed(original, madeAt);
  const live = await projectLive(original, customers, people, cash, madeAt);
  for (const measured of Object.values(live.measures)) assert.equal(measured.used, measured.assumed);
  for (const i of [0, 1, 6, MONTHS]) near(live.projection.mrr[i], original.projection.mrr[i], 0.005, `MRR in month ${i}`);
});

for (const [when, now] of [['mid-month', '2030-08-11T09:00:00+02:00'], ['the first hour of a month', '2030-10-01T00:30:00+02:00'], ['a year on', '2031-04-05T12:00:00+02:00']] as const) {
  test(`a business that does what the original said keeps the two together (${when})`, async () => {
    const original = await certain;
    const at = Date.parse(now) / 1000;
    const { customers, people, cash } = followed(original, at);
    const live = await projectLive(original, customers, people, cash, at);
    for (const [key, { assumed, measured }] of Object.entries(live.measures)) {
      if (measured !== null) near(measured, assumed, 0.06, key);
    }
    for (let i = live.from; i <= MONTHS; i += 1) {
      for (const key of ['mrr', 'totalCash', 'paying'] as const) near(live.projection[key][i], original.projection[key][i], 0.02, `${key} in month ${i}`);
    }
  });
}

test('live data moves an assumption, more as there is more of it', async () => {
  const original = await uncertain;
  const measured = (now: number) => {
    const { customers, people } = followed(original, now, { signups: 2, payFaster: 0.5 });
    return measure(original, customers, people, now).measures;
  };
  const [week, months] = [measured(madeAt + 8 * DAY), measured(madeAt + 120 * DAY)];
  near(months.signups.measured ?? 0, months.signups.assumed * 2, 0.05, 'twice the signups');
  near(months.paying.measured ?? 0, months.paying.assumed / 2, 0.05, 'half as likely to pay');
  const moved = ({ signups: { assumed, used } }: typeof week) => used / assumed - 1;
  assert.ok(moved(week) > 0.3 && moved(week) < 0.9, `after a week: ${moved(week)}`);
  assert.ok(moved(months) > 0.9, `after four months: ${moved(months)}`);
});

test('leaving before the first renewal counts at it, and a late failed payment at the renewal it missed', async () => {
  const original = await uncertain;
  const started = madeAt + DAY;
  const customer = (days: number | null): Customer => ({ started, yearly: false, price: 20, ended: days === null ? null : started + days * DAY });
  const people = { days: [], ages: [] };
  const at = (now: number, ...customers: Customer[]) => {
    const { cancelFirst, cancelLater } = measure(original, customers, people, now).measures;
    return { first: cancelFirst.measured, later: cancelLater.measured, seen: cancelFirst.seen };
  };
  assert.deepEqual(at(started + 10 * DAY, customer(2), customer(null)), { first: null, later: null, seen: 0 });
  const after = at(started + 50 * DAY, customer(2), customer(45), customer(null), customer(null));
  assert.equal(after.seen, 4);
  near(after.first ?? 0, 0.5, 1e-9, 'two of four left at their first renewal');
});

test('customers are the ones the board counts: real, paying, priced in dollars', () => {
  const facts = { id: 'x', status: 'active', createdAt: 100, endedAt: null, cancelAtPeriodEnd: true, canceledAt: null, currency: 'usd',
    grossMonthlyMinor: 2_000, discount: { percentOff: 50, amountOffMonthlyMinor: 0 }, billingInterval: 'month', planLabel: '', internal: false };
  const list = customersFrom([
    facts,
    { ...facts, billingInterval: 'year', status: 'canceled', endedAt: 900 },
    { ...facts, internal: true },
    { ...facts, paused: true },
    { ...facts, status: 'incomplete_expired', endedAt: 200 },
    { ...facts, discount: { percentOff: 100, amountOffMonthlyMinor: 0 } },
  ], 1_000);
  assert.deepEqual(list, [
    { started: 100, ended: null, yearly: false, price: 10, stopping: true },
    { started: 100, ended: 900, yearly: true, price: 10 },
  ]);
});

test('on track is within 10% and inside the range, and 3% is always noise', () => {
  assert.equal(judge(102, 100, 99, 101), 'on');
  assert.equal(judge(109, 100, 50, 200), 'on');
  assert.equal(judge(93, 100, 95, 105), 'behind');
  assert.equal(judge(130, 100, 50, 200), 'ahead');
  assert.equal(judge(130, 100, 90, 110), 'farAhead');
  assert.equal(judge(60, 100, 90, 110), 'farBehind');
  assert.equal(judgeCount(5, 50, 3), null);
  assert.equal(judgeCount(42, 50, 10), 'on');
  assert.equal(judgeCount(420, 500, 10), 'behind');
});

test('the board shows past months as they were, this month half lived and the rest as projected', async () => {
  const original = await uncertain;
  const now = Date.parse('2030-06-16T00:00:00+02:00') / 1000;
  const { customers, people, cash } = followed(original, now);
  const live = await projectLive(original, customers, people, cash, now);
  const line = [{ at: madeAt, v: original.start.cash }, ...original.projection.totalCash.map((v, i) => ({ at: monthStart(addMonths(FIRST_MONTH, i + 1)), v }))];
  const days: DayRow[] = [];
  for (let day = '2030-02-28'; dayStart(day) < now; day = nextDay(day)) {
    const at = dayStart(nextDay(day));
    days.push({ day, mrr: 1, paying: 2, totalCash: at < madeAt ? 70_000 : valueAt(line, at, (p) => p.v) });
  }
  const before = { day: '2030-06-08', mrr: every(50), totalCash: every(60) };
  const board = buildBoard({ original, live, customers, people, totalCash: cash, days, before, now });

  assert.deepEqual(board.months.map((row) => row.when), ['past', 'past', 'past', 'now', ...new Array(MONTHS - 3).fill('coming')]);
  const [march, april] = board.months;
  assert.equal(march.latest?.mrr, 10, 'money is in kroner');
  assert.equal(march.latest?.paying, 2);
  near(march.original.signups, 17_000 + original.projection.signups[0], 1e-9, 'the first month includes what had happened');
  near(april.latest?.cash ?? 0, april.original.cash, 0.001, 'cash is the change in the total');
  near(april.latest?.started ?? 0, april.original.started, 0.01, 'new customers');

  const june = board.months[3];
  near(june.latest?.signups ?? 0, june.original.signups, 0.06, 'half counted, half projected');
  near(board.now.signups.projected, june.original.signups / 2, 0.01, 'half the month has gone');
  assert.equal(board.now.signups.status, 'on');
  near(board.now.mrr.actual, live.projection.mrr[2 + 1] * 10, 0.2, 'MRR is on its way to the month end');
  assert.equal(board.now.totalCash.status, 'on');

  assert.deepEqual(board.outlook.map((row) => row.month), ['2030-06', '2030-09', '2030-12', '2031-03']);
  assert.equal(board.goal.month, '2030-12');
  assert.equal(board.verdict, 'on');
  assert.deepEqual(board.outlook[0].before, { mrr: 500, totalCash: 600 });
  assert.equal(board.lines.live[0].at, now);
  assert.equal(board.lines.actual.at(-1)?.mrr, board.now.mrr.actual);
  assert.equal(board.lines.original.length, MONTHS + 2);
});

test('fewer cancellations than projected is ahead, and a month nobody recorded stays empty', async () => {
  const original = await uncertain;
  const now = Date.parse('2030-06-25T00:00:00+02:00') / 1000;
  const { customers, people, cash } = followed(original, now);
  const staying = customers.map((customer) => ({ ...customer, ended: null }));
  const live = await projectLive(original, staying, people, cash, now);
  const board = buildBoard({ original, live, customers: staying, people, totalCash: cash, days: [], before: null, now });
  assert.equal(board.now.left.actual, 0);
  assert.equal(board.now.left.status, 'ahead');
  assert.equal(board.months[0].latest, null);
  assert.equal(board.outlook[0].before, null);
});

test('cash in starts from the last day recorded before the month', async () => {
  const original = await uncertain;
  const boardOn = async (now: number, days: DayRow[]) => {
    const { customers, people, cash } = followed(original, now);
    const live = await projectLive(original, customers, people, cash, now);
    return { board: buildBoard({ original, live, customers, people, totalCash: cash, days, before: null, now }), cash, live };
  };
  const first = (await boardOn(madeAt, [])).board.months[0];
  near(first.latest?.cash ?? 0, first.original.cash, 0.01, 'nothing recorded yet');

  const now = Date.parse('2030-06-16T00:00:00+02:00') / 1000;
  const april = { day: '2030-04-30', mrr: 1, paying: 1, totalCash: 90_000 };
  const { board, cash, live } = await boardOn(now, [april]);
  assert.equal(board.months[2].latest, null, 'nobody recorded May');
  near(board.months[3].latest?.cash ?? 0, (cash - 90_000 + live.projection.cash[3]) * 10, 1e-9, 'June counts from April');
});

test('fading signups turn the headline while MRR is still on track', async () => {
  const original = await uncertain;
  const now = Date.parse('2030-06-25T00:00:00+02:00') / 1000;
  const { customers, people, cash } = followed(original, now, { signups: 0.6, payFaster: 0.7 });
  const live = await projectLive(original, customers, people, cash, now);
  const board = buildBoard({ original, live, customers, people, totalCash: cash, days: [], before: null, now });
  assert.equal(board.now.mrr.status, 'on');
  assert.equal(board.now.totalCash.status, 'on');
  assert.equal(board.now.signups.status, 'behind');
  assert.match(board.goal.status, /behind/i);
  assert.equal(board.verdict, board.goal.status);
});

test('Christmas and incomplete weeks cannot move the normal signup baseline', async () => {
  const original = await uncertain;
  const christmas = { ...original, madeAt: '2030-12-23T10:00:00Z' };
  const days = Array.from({ length: 16 }, (_, i) => ({
    day: osloDay(dayStart('2030-12-24') + i * DAY), joined: i < 9 ? 99_999 : 500, open: 0,
  }));
  const signups = (day: string) => measure(christmas, [], { days, ages: [] }, dayStart(day)).measures.signups;
  assert.equal(signups('2031-01-08').measured, null);
  assert.equal(signups('2031-01-09').seen, 3_500);
  assert.ok(signups('2031-01-09').used < signups('2031-01-09').assumed);
});

test('recent traffic mix changes conversion at fixed volume, including sparse and unseen channels', async () => {
  const original = await uncertain;
  const bands = [{ strong: { exposed: 5000, paid: 500 }, weak: { exposed: 5000, paid: 50 },
    tiny: { exposed: 1, paid: 1 } }];
  const estimate = (source: string) => measure(original, [], {
    days: [], ages: [], bands, mix: { [source]: 1000 },
  }, madeAt).assumptions.paying;
  const strong = estimate('strong');
  const weak = estimate('weak');
  const unseen = estimate('unseen');
  assert.ok(paidBy(strong, 365) > paidBy(unseen, 365));
  assert.ok(paidBy(unseen, 365) > paidBy(weak, 365));
  assert.ok(paidBy(estimate('tiny'), 1) < paidBy(strong, 1));
  assert.equal(strong.rates[1], weak.rates[1]);
  const start = { ...(await certain).start, monthly: [], yearly: [], waiting: every(0) };
  const future = async (paying: Assumptions['paying']) =>
    project(start, { ...original.assumptions, paying }, NO_CHANGE, { seed: 2, runs: 250, months: MONTHS });
  assert.ok((await future(strong)).mrr[6] > (await future(weak)).mrr[6]);
});

test('live calibration preserves the original, with flat prices and no assumed improvement', async () => {
  const original = structuredClone(await uncertain);
  original.assumptions.price.drift = 0.12;
  original.assumptions.upgrades.early = 0.03;
  original.assumptions.upgrades.later = 0.01;
  original.assumptions.cancel.improvement = 0.2;
  const before = structuredClone(original);
  const { assumptions: live } = measure(original, [], { days: [], ages: [] }, madeAt);
  assert.deepEqual(original, before);
  assert.equal(live.price.drift, 0);
  assert.equal(live.upgrades.early + live.upgrades.later, 0);
  assert.equal(live.cancel.improvement, 0);
  assert.deepEqual(live.renew, original.assumptions.renew);
});

test('Stripe billing boundaries and scheduled departures apply only at the next renewal', async () => {
  const original = await certain;
  const periodEnd = monthStart('2030-04') + DAY;
  const customers = Array.from({ length: 10 }, (_, i) => ({
    started: madeAt - 25 * DAY, ended: null, yearly: false, price: 20, periodEnd, stopping: i < 4,
  }));
  const start = startFrom(original, customers, { days: [], ages: [] }, 0, madeAt);
  const a = structuredClone(original.assumptions);
  a.paying.level = 0;
  const result = await project(start, a, NO_CHANGE, { seed: 2, runs: 100, months: 2 });
  assert.equal(result.left[0], 0);
  assert.equal(result.left[1], 4);
  assert.ok(result.left[2] < 1);
});
