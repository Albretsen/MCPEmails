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
  }
  return { visitors, signups, activated, perThousand: complete && visitors ? (minor * 10) / visitors : null };
}

export type AirTest<Row> = {
  journey: boolean;
  status: 'draft' | 'running' | 'concluded';
  started_at: string | null;
  fixed_split: boolean;
  latest: string | null;
  rows: Row[];
};

export type DashboardCohort = {
  arm: Cohort['arm'];
  assigned: number;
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
