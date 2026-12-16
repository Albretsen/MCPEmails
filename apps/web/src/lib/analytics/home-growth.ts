import type { RevenueCustomerRow } from './operator-revenue';

export type Cohort = {
  arm: 'control' | 'air';
  visitors: number;
  signups: number;
  activated: number;
  recent: number;
  subscriptions: Record<string, string>;
};

type Entry = Pick<
  RevenueCustomerRow,
  'subscriptionId' | 'startedAt' | 'status' | 'paused' | 'isInternal' | 'isComped' | 'monthlyUsdMinor'
>;

// Same definition as Growth's new MRR: currently billing subscriptions
// started in the window, at their current monthly value, net of tax and discounts.
export function homeMetrics(rows: Cohort[], customers: Entry[] | null) {
  const visitors = rows.reduce((n, r) => n + r.visitors, 0);
  const signups = rows.reduce((n, r) => n + r.signups, 0);
  const activated = rows.reduce((n, r) => n + r.activated, 0);
  const subs = new Map(customers?.map((c) => [c.subscriptionId, c]));
  const acquired = new Map(rows.flatMap((r) => Object.entries(r.subscriptions)));
  let minor = 0;
  let paid = 0;
  let complete = customers !== null;
  for (const [id, since] of acquired) {
    const c = subs.get(id);
    if (!c || !c.startedAt) {
      complete = false;
      continue;
    }
    if (
      Date.parse(c.startedAt) + 999 < Date.parse(since) ||
      c.isInternal ||
      c.isComped ||
      c.paused ||
      !['active', 'past_due', 'unpaid'].includes(c.status)
    )
      continue;
    if (c.monthlyUsdMinor === null) {
      complete = false;
      continue;
    }
    minor += c.monthlyUsdMinor;
    if (c.monthlyUsdMinor > 0) paid++;
  }
  return { visitors, signups, activated, paid: complete && visitors ? paid : null, perThousand: complete && visitors ? (minor * 10) / visitors : null };
}

export type AirTest<Row> = {
  journey: boolean;
  status: 'draft' | 'running' | 'concluded';
  started_at: string | null;
  fixed_split: boolean;
  latest: string | null;
  window_start?: string;
  as_of?: string;
  rows: Row[];
};

export type DashboardCohort = {
  arm: Cohort['arm'];
  assigned: number;
  active_so_far: number;
  eligible_day: number;
  active_day: number;
  eligible_week: number;
  active_week: number;
};

export function airStatus(test: AirTest<unknown>, enabled: boolean) {
  if (test.status === 'concluded') return 'Concluded';
  if (test.status === 'draft') return test.started_at ? 'Paused' : 'Draft';
  if (!test.fixed_split) return 'Blocked · expected 50/50';
  if (!test.started_at) return 'Missing start time';
  if (!enabled) return 'Running in database · release off';
  return test.latest ? 'Running' : 'Running · awaiting exposure';
}

// Production ready time for 8cd9146bb. Advance only on a new Air design release.
export const AIR_RELEASE = '2026-12-16T10:14:40.741Z';

// Newcombe difference of independent proportions using Wilson score bounds.
// Pointwise 95% intervals are descriptive, not a sequential stopping rule.
function wilson(rate: number, n: number) {
  const z = 1.96;
  const k = z * z / n;
  const center = (rate + k / 2) / (1 + k);
  const half = z * Math.sqrt((rate * (1 - rate) + k / 4) / n) / (1 + k);
  return [center - half, center + half];
}

export function airDifference(control: number, n: number, air: number, m: number) {
  if (!n || !m || control > n || air > m) return null;
  const c = control / n;
  const a = air / m;
  const diff = a - c;
  const [cl, cu] = wilson(c, n);
  const [al, au] = wilson(a, m);
  return {
    diff,
    lift: c ? diff / c : null,
    low: diff - Math.hypot(a - al, cu - c),
    high: diff + Math.hypot(au - a, c - cl),
  };
}
