import type { ReactNode } from 'react';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { fetchRevenueDetail } from '@/lib/analytics/operator-revenue';
import {
  AIR_RELEASE,
  airDifference,
  airStatus,
  homeMetrics,
  type AirTest,
  type Cohort,
  type DashboardCohort,
} from '@/lib/analytics/home-growth';
import { formatCount, formatPercent, NO_DATA } from '../../charts';
import { Tile, TileError } from '../../kiosk/primitives';

type Segment = {
  dimension: 'device' | 'landing' | 'source';
  bucket: string;
  arm: 'control' | 'air';
  visitors: number;
  signups: number;
  activated: number;
};

type Report = {
  homepage_air_night_v1?: AirTest<Cohort> & { breakdown?: Segment[] };
  air_dashboard_v1?: AirTest<DashboardCohort>;
};

async function read(days: number, boardWindow: boolean) {
  try {
    const client = createServiceRoleClient();
    const { data, error } = await client.rpc('air_growth_since', {
      // Supabase generates non-null RPC parameters even though this function
      // explicitly accepts SQL NULL to preserve the board exposure rules.
      p_since: boardWindow ? (null as unknown as string) : AIR_RELEASE,
      p_days: days,
    });
    if (error || !data) return null;
    const report = data as Report;
    const start = report.homepage_air_night_v1?.started_at;
    // Preserve the dashboard cutoff. The site RPC otherwise includes returning
    // browsers first assigned to an older design and seen in the new window.
    if (!boardWindow && start && Date.parse(start) > Date.parse(AIR_RELEASE)) {
      const site = await client.rpc('air_growth_since', { p_since: start, p_days: days });
      if (site.error || !site.data) return { air_dashboard_v1: report.air_dashboard_v1 };
      return {
        ...report,
        homepage_air_night_v1: (site.data as Report).homepage_air_night_v1,
      };
    }
    return report;
  } catch {
    return null;
  }
}

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});
const arms = ['control', 'air'] as const;
const utc = (iso: string) => new Date(iso).toISOString().slice(0, 19).replace('T', ' ');

function rate(n: number, total: number) {
  if (!total) return NO_DATA;
  const counts = formatCount(n) + ' / ' + formatCount(total);
  return counts + ' · ' + formatPercent(n / total, 1);
}

function Segments({ rows }: { rows: Segment[] }) {
  return (
    <div className="gb-cell gb-w12">
      <Tile label="Site journey by first exposure" aside="Standard vs Air">
        <p className="gb-big-note">Each browser counts once per breakdown. Rates use all visitors in that group. Small samples and recent signups can shift quickly.</p>
        {(['device', 'landing', 'source'] as const).map((dimension) => {
          const groups = new Map<string, Partial<Record<Segment['arm'], Segment>>>();
          for (const row of rows) {
            if (row.dimension !== dimension) continue;
            const group = groups.get(row.bucket) ?? {};
            group[row.arm] = row;
            groups.set(row.bucket, group);
          }
          const size = (group: Partial<Record<Segment['arm'], Segment>>) =>
            (group.air?.visitors ?? 0) + (group.control?.visitors ?? 0);
          const title = { device: 'Device', landing: 'Landing page', source: 'Acquisition source' }[dimension];
          return (
            <details className="gb-air-segment" key={dimension} open={dimension === 'device'}>
              <summary>{title} ({groups.size})</summary>
              <div className="gb-air-scroll">
                <table aria-label={title}>
                  <thead>
                    <tr><th scope="col">{title}</th><th scope="col">Standard signups / visitors</th>
                      <th scope="col">Air signups / visitors</th><th scope="col">Standard activated / visitors</th>
                      <th scope="col">Air activated / visitors</th></tr>
                  </thead>
                  <tbody>
                    {[...groups].sort((a, b) => size(b[1]) - size(a[1])).map(([bucket, group]) => (
                      <tr key={bucket}>
                        <th scope="row">{bucket}</th>
                        {(['signups', 'activated'] as const).map((metric) => arms.map((arm) => {
                          const row = group[arm];
                          return <td key={metric + arm}>{row ? rate(row[metric], row.visitors) : NO_DATA}</td>;
                        }))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          );
        })}
      </Tile>
    </div>
  );
}

const points = (n: number) => (n > 0 ? '+' : '') + (n * 100).toFixed(1) + ' pp';

function Comparison({ label, control, air }: {
  label: string;
  control: [number, number];
  air: [number, number];
}) {
  const gap = airDifference(...control, ...air);
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{rate(...control)}</td>
      <td>{rate(...air)}</td>
      <td>{gap ? points(gap.diff) : NO_DATA}</td>
      <td>{gap?.lift == null ? NO_DATA : (gap.lift > 0 ? '+' : '') + formatPercent(gap.lift, 1)}</td>
      <td>{gap ? points(gap.low) + ' to ' + points(gap.high) : NO_DATA}</td>
    </tr>
  );
}

function Panel({ label, test, enabled, children, note, summary }: {
  label: string;
  test?: AirTest<unknown>;
  enabled: boolean;
  children: ReactNode;
  note: ReactNode;
  summary: ReactNode;
}) {
  if (!test) return <div className="gb-cell gb-w12"><TileError label={label} message="Experiment data unavailable" /></div>;
  return (
    <div className="gb-cell gb-w12">
      <Tile label={label} aside={airStatus(test, enabled)}>
        <p className="gb-big-note">
          {test.window_start && 'From ' + utc(test.window_start) + ' UTC'}
          {test.latest && ' · Last new assignment ' + utc(test.latest) + ' UTC'}
          {' · '}{test.fixed_split ? 'Target 50/50' : 'Check allocation'}
        </p>
        {test.rows.length ? (
          <>
            <p className="gb-air-summary">{summary}</p>
            <div className="gb-air-scroll">
              <table aria-label={label}>
                <thead><tr>
                  {['Metric', 'Standard', 'Air', 'Air − Standard', 'Relative change', '95% interval for gap'].map((column) => (
                    <th key={column} scope="col">{column}</th>
                  ))}
                </tr></thead>
                <tbody>{children}</tbody>
              </table>
            </div>
            <p className="gb-big-note">{note}</p>
          </>
        ) : <p className="gb-big-note">No measured assignments in this window.</p>}
      </Tile>
    </div>
  );
}

export async function AirGrowth({ days, boardWindow }: { days: number; boardWindow: boolean }) {
  const report = await read(boardWindow ? days : 90, boardWindow);
  const site = report?.homepage_air_night_v1;
  const dashboard = report?.air_dashboard_v1;
  const pilot = site && !site.journey;
  const visits = site?.rows ?? [];
  const detail = visits.length ? await fetchRevenueDetail().catch(() => null) : null;
  const customers = detail?.ok ? detail.data.customers : null;
  const [c, a] = arms.map(arm => homeMetrics(visits.filter(r => r.arm === arm), customers));
  const recent = visits.reduce((n, r) => n + r.recent, 0);
  const [dc, da] = arms.map(arm => dashboard?.rows.find(row => row.arm === arm) ?? {
    assigned: 0, active_so_far: 0, eligible_day: 0, active_day: 0, eligible_week: 0, active_week: 0,
  });
  const gap = airDifference(c.signups, c.visitors, a.signups, a.visitors);
  const asOf = site?.as_of ?? dashboard?.as_of;
  const url = '/admin/growth?window=' + days + 'd';
  return (
    <>
      <div className="gb-cell gb-w12">
        <div className="gb-air-tools">
          <nav className="gb-windows" aria-label="Air reporting window">
            <a href={url + '#air'} aria-current={!boardWindow}>Since Air update</a>
            <a href={url + '&air=window#air'} aria-current={boardWindow}>Last {days} days</a>
          </nav>
          <span>{boardWindow ? 'Board window' : 'Separate site and dashboard start dates · up to 90 days'}
            {asOf && ' · Updated ' + utc(asOf) + ' UTC'}</span>
        </div>
        <p className="gb-big-note">
          {boardWindow ? 'Includes returning browsers recorded in a new experiment window.' : 'Only first assignments since each update. Returning browsers assigned before the site restart are excluded.'}
          {' '}Gaps are in percentage points (pp). A 95% interval crossing zero leaves the direction uncertain.
          These estimates are snapshots, not a stopping rule.
        </p>
      </div>
      <Panel
        label={pilot ? 'Homepage pilot' : 'Site journey · Standard vs revised Air'}
        test={site}
        enabled={(pilot ? process.env.AIR_HOME_PILOT : process.env.AIR_JOURNEY_RELEASE) === 'enabled'}
        summary={<>
          {gap ? <>Air signup rate {points(gap.diff)} vs Standard
            {gap.low <= 0 && gap.high >= 0 ? ' · No clear lead yet' : gap.low > 0 ? ' · Air ahead' : ' · Standard ahead'}</>
            : 'Waiting for both designs to receive traffic'}
          {' · '}{formatCount(c.visitors + a.visitors)} browsers · {formatCount(c.signups + a.signups)} signups · {formatCount(c.activated + a.activated)} activated
        </>}
        note={<>
          {pilot ? 'English homepage · same UTC day signups.' : 'Outside Norway, excluding signed-in visits and opt-outs. Signups count within 30 days.'}
          {' '}Activation requires a successful inbox action within 7 days of signup. {formatCount(recent)} signups are under 7 days old.
          {' '}Paying subscriptions have positive net monthly value. MRR is current net USD per 1,000 browsers.
          {' '}{detail?.ok ? 'Stripe ' + detail.data.mode : 'Stripe unavailable'}. Missing matches or undefined rates show a dash.
        </>}
      >
        <tr><th scope="row">Browsers</th><td>{formatCount(c.visitors)}</td><td>{formatCount(a.visitors)}</td>
          <td>{formatCount(a.visitors - c.visitors)}</td><td colSpan={2}>Air share {formatPercent(a.visitors / (a.visitors + c.visitors), 1)}</td></tr>
        <Comparison label="Signups / browsers" control={[c.signups, c.visitors]} air={[a.signups, a.visitors]} />
        <Comparison label="Activated / browsers" control={[c.activated, c.visitors]} air={[a.activated, a.visitors]} />
        <Comparison label="Activated / signups" control={[c.activated, c.signups]} air={[a.activated, a.signups]} />
        <Comparison label="Paying / browsers" control={[c.paid ?? 0, c.paid == null ? 0 : c.visitors]} air={[a.paid ?? 0, a.paid == null ? 0 : a.visitors]} />
        <tr><th scope="row">New MRR / 1,000</th>
          {[c,a].map((m,i) => <td key={arms[i]}>{m.perThousand == null ? NO_DATA : usd.format(m.perThousand)}</td>)}
          <td>{a.perThousand != null && c.perThousand != null ? usd.format(a.perThousand - c.perThousand) : NO_DATA}</td>
          <td>{a.perThousand != null && c.perThousand ? formatPercent(a.perThousand / c.perThousand - 1, 1) : NO_DATA}</td><td>{NO_DATA}</td>
        </tr>
      </Panel>
      {site?.breakdown?.length ? <Segments rows={site.breakdown} /> : null}
      <Panel label="Dashboard" test={dashboard} enabled={process.env.AIR_DASHBOARD_RELEASE === 'enabled'}
        summary={<>{formatCount(dc.assigned + da.assigned)} workspaces · {formatCount(dc.eligible_day + da.eligible_day)} completed 24 hours · {formatCount(dc.eligible_week + da.eligible_week)} completed 7 days</>}
        note="Independent workspace split outside Norway. Activity requires a successful inbox action excluding inbox lists. The provisional row includes unfinished first days with unequal follow-up. The other rates include only completed intervals."
      >
        <tr><th scope="row">Workspaces</th><td>{formatCount(dc.assigned)}</td><td>{formatCount(da.assigned)}</td>
          <td>{formatCount(da.assigned - dc.assigned)}</td><td colSpan={2}>Air share {formatPercent(da.assigned / (da.assigned + dc.assigned), 1)}</td></tr>
        <Comparison label="First day so far" control={[dc.active_so_far, dc.assigned]} air={[da.active_so_far, da.assigned]} />
        <Comparison label="First 24 hours" control={[dc.active_day, dc.eligible_day]} air={[da.active_day, da.eligible_day]} />
        <Comparison label="Days 2–7" control={[dc.active_week, dc.eligible_week]} air={[da.active_week, da.eligible_week]} />
      </Panel>
    </>
  );
}
