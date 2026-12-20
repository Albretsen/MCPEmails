type Week = {
  paid: number; conversion_base: number; activated: number; activation_base: number;
  signups: number; established: number; coverage: number;
};
export type Inputs = {
  weeks: Week[];
  channels: { src: string; recent: number; baseline: number }[];
  feedback: number; switches: string[];
};
export type Signal = {
  name: string; current: string; reference: string; change: string;
  level: 'Urgent' | 'Investigate' | 'Normal' | 'Limited' | 'Unavailable';
  thresholds: string; action: string;
};
type Money = { lost: number; added: number; switches: string[]; feedback: number };
const round = (n: number) => Number(n.toFixed(1));
const pct = (n: number) => round(n * 100) + '%';

export function evaluate(input: Inputs, money: Money | null): Signal[] {
  const [now, ...prior] = input.weeks;
  if (prior.length !== 4) throw Error('Missing weeks');
  const sum = (key: keyof Week) => prior.reduce((n, w) => n + w[key], 0);
  const rows: Signal[] = [];
  function compare(name: string, value: number, base: number, warn: number, urgent: number,
    action: string, mode: 'count' | 'rate' | 'points' = 'count', enough = true) {
    const points = mode === 'points';
    const drop = points ? base - value : base ? (base - value) / base : 0;
    const format = mode === 'count' ? round : pct;
    const unit = points ? ' pp' : '%';
    rows.push({ name, current: String(format(value)), reference: String(format(base)),
      thresholds: warn + ' / ' + urgent + unit + ' down', action,
      change: enough && base ? round(-drop * 100) + unit : '—',
      level: !enough || !base ? 'Limited' : drop * 100 + 1e-8 >= urgent ? 'Urgent'
        : drop * 100 + 1e-8 >= warn ? 'Investigate' : 'Normal' });
  }
  compare('Established activity', now.established, sum('established') / 4, 10, 20,
    'Compare returning workspaces by client and provider.', 'count', sum('established') >= 200);
  if (input.weeks.some(w => w.coverage !== 7)) {
    Object.assign(rows[0], { level: 'Unavailable', change: 'Incomplete days', action: 'Check activity rollups.' });
  }
  compare('Signups', now.signups, sum('signups') / 4, 15, 30, 'Check traffic and signup failures.', 'count', sum('signups') >= 200);
  compare('24h activation', now.activated / (now.activation_base || 1), sum('activated') / (sum('activation_base') || 1),
    5, 10, 'Check inbox connections and first successful actions.', 'points', now.activation_base >= 100 && sum('activation_base') >= 400);
  compare('7d checkout conversion', now.paid / (now.conversion_base || 1), sum('paid') / (sum('conversion_base') || 1),
    15, 30, 'Review checkout errors, plan mix and pricing.', 'rate', now.conversion_base >= 100 && sum('paid') >= 40);
  for (const c of input.channels) compare('Source · ' + c.src, c.recent, c.baseline, 20, 40,
    'Check referral traffic, search visibility and listing changes.');
  const ratio = money && money.added ? money.lost / money.added : 0;
  rows.push({ name: 'Churn / new MRR', current: !money ? '—' : money.added ? pct(ratio) : money.lost ? 'Loss only' : '—',
    reference: money ? '$' + round(money.lost / 100) + ' lost' : '—', change: money ? '$' + round(money.added / 100) + ' new' : '—',
    level: !money ? 'Unavailable' : !money.added ? money.lost ? 'Urgent' : 'Limited'
      : ratio >= .5 ? 'Urgent' : ratio >= .25 ? 'Investigate' : 'Normal',
    thresholds: '25 / 50% or higher', action: 'Separate failed renewals from voluntary exits.' });
  const switches = new Set([...input.switches, ...(money?.switches ?? [])]).size;
  rows.push({ name: 'Reported switches', current: String(switches), reference: input.feedback + ' app replies',
    change: money ? money.feedback + ' Stripe replies' : 'Stripe offline', thresholds: '2 / 5 per week',
    level: switches >= 5 ? 'Urgent' : switches >= 2 ? 'Investigate' : 'Limited',
    action: 'Review cancellation feedback. Sparse replies cannot rule out switching.' });
  return rows;
}

export function compose(rows: Signal[], previous: Signal[], day: string) {
  const alerts = rows.filter(r => {
    if (r.level === 'Limited' || r.level === 'Normal') return false;
    const last = previous.find(p => p.name === r.name)?.level;
    return last !== r.level && !(last === 'Urgent' && r.level === 'Investigate');
  });
  if (!alerts.length) return null;
  return ['MCPEmails · ' + day + ' UTC', ...alerts.map(r =>
    [r.level + ' · ' + r.name, [r.current, r.reference, r.change].join(' | '), r.thresholds, r.action].join('\n')),
    'https://mcpemails.com/admin/growth/watch'].join('\n\n');
}
