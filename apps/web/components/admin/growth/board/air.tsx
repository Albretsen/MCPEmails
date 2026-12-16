import type { ReactNode } from 'react';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { fetchRevenueDetail } from '@/lib/analytics/operator-revenue';
import {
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

async function read(days: number) {
  try {
    const { data, error } = await createServiceRoleClient().rpc('air_growth', {
      p_days: days,
    });
    return error ? null : (data as Report | null);
  } catch {
    return null;
  }
}

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});
const arms = ['control', 'air'] as const;
const utc = (iso: string) => new Date(iso).toISOString().slice(0, 16).replace('T', ' ');

function rate(n: number, total: number) {
  if (!total) return NO_DATA;
  const counts = formatCount(n) + ' / ' + formatCount(total);
  return total < 10 ? counts : counts + ' · ' + formatPercent(n / total, 2);
}

function Segments({ rows }: { rows: Segment[] }) {
  return (
    <div className="gb-cell gb-w12">
      <Tile label="Site journey by first exposure" aside="Original vs Air">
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
                    <tr><th scope="col">{title}</th><th scope="col">Original signups / visitors</th>
                      <th scope="col">Air signups / visitors</th><th scope="col">Original activated / visitors</th>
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

function Panel({
  label,
  days,
  test,
  enabled,
  columns,
  children,
  note,
}: {
  label: string;
  days: number;
  test?: AirTest<unknown>;
  enabled: boolean;
  columns: string[];
  children: ReactNode;
  note: ReactNode;
}) {
  if (!test)
    return (
      <div className="gb-cell gb-w12">
        <TileError label={label} message="Experiment data unavailable" />
      </div>
    );
  return (
    <div className="gb-cell gb-w12">
      <Tile label={label} aside={airStatus(test, enabled)}>
        <p className="gb-big-note">
          Last {days} days · {test.fixed_split ? 'Target 50/50' : 'Check allocation'}
          {test.started_at && ' · Started ' + utc(test.started_at) + ' UTC'}
          {test.latest && ' · Last new assignment ' + utc(test.latest) + ' UTC'}
        </p>
        {test.rows.length ? (
          <>
            <div className="gb-air-scroll">
              <table aria-label={label}>
                <thead>
                  <tr>
                    {columns.map((column) => (
                      <th key={column} scope="col">
                        {column}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>{children}</tbody>
              </table>
            </div>
            <p className="gb-big-note">{note}</p>
          </>
        ) : (
          <p className="gb-big-note">No measured assignments in this window.</p>
        )}
      </Tile>
    </div>
  );
}

export async function AirGrowth({ days }: { days: number }) {
  const report = await read(days);
  const site = report?.homepage_air_night_v1;
  const dashboard = report?.air_dashboard_v1;
  const pilot = site && !site.journey;
  const visits = site?.rows ?? [];
  const detail = visits.length ? await fetchRevenueDetail().catch(() => null) : null;
  const customers = detail?.ok ? detail.data.customers : null;
  const visitors = visits.reduce((n, r) => n + r.visitors, 0);
  const recent = visits.reduce((n, r) => n + r.recent, 0);
  const assigned = dashboard?.rows.reduce((n, r) => n + r.assigned, 0) ?? 0;

  return (
    <>
      <Panel
        label={pilot ? 'Homepage pilot' : 'Site journey'}
        days={days}
        test={site}
        enabled={(pilot ? process.env.AIR_HOME_PILOT : process.env.AIR_JOURNEY_RELEASE) === 'enabled'}
        columns={[
          'Arm',
          pilot ? 'Daily visitors' : 'Browsers',
          'Signups / visitors',
          'Activated / visitors',
          'Activated / signups',
          'New MRR / 1,000',
        ]}
        note={
          <>
            {pilot
              ? 'English homepage · same UTC day signups.'
              : 'Automatic 50/50 split outside Norway. Excludes signed-in visits and opt-outs. Signups count within 30 days of first exposure.'}{' '}
            Activation requires a successful inbox action within 7 days of signup. {formatCount(recent)}{' '}
            signups are under 7 days old. Current net monthly USD per 1,000 visitors ·{' '}
            {detail?.ok ? 'Stripe ' + detail.data.mode : 'Stripe unavailable'}. A dash means missing data or
            an incomplete Stripe match.
          </>
        }
      >
        {[...arms, 'all'].map((arm) => {
          const m = homeMetrics(arm === 'all' ? visits : visits.filter((r) => r.arm === arm), customers);
          return (
            <tr key={arm}>
              <th scope="row">{arm === 'all' ? 'All' : arm === 'air' ? 'Air' : 'Original'}</th>
              <td>
                {formatCount(m.visitors)} · {formatPercent(m.visitors / visitors, 1)}
              </td>
              <td>{rate(m.signups, m.visitors)}</td>
              <td>{rate(m.activated, m.visitors)}</td>
              <td>{rate(m.activated, m.signups)}</td>
              <td>{m.perThousand === null ? NO_DATA : usd.format(m.perThousand)}</td>
            </tr>
          );
        })}
      </Panel>
      {site?.breakdown?.length ? <Segments rows={site.breakdown} /> : null}
      <Panel
        label="Dashboard"
        days={days}
        test={dashboard}
        enabled={process.env.AIR_DASHBOARD_RELEASE === 'enabled'}
        columns={['Arm', 'Workspaces', 'Active in first 24 hours', 'Active on days 2–7']}
        note="Norwegian connections bypass assignment. Successful inbox actions excluding inbox lists, measured from first dashboard exposure. Each rate includes only workspaces that completed that interval. Choose 28 or 90 days to see full weeks."
      >
        {arms.map((arm) => {
          const r = dashboard?.rows.find((row) => row.arm === arm);
          const count = r?.assigned ?? 0;
          return (
            <tr key={arm}>
              <th scope="row">{arm === 'air' ? 'Air' : 'Original'}</th>
              <td>
                {formatCount(count)} · {formatPercent(count / assigned, 1)}
              </td>
              <td>{r ? rate(r.active_day, r.eligible_day) : NO_DATA}</td>
              <td>{r ? rate(r.active_week, r.eligible_week) : NO_DATA}</td>
            </tr>
          );
        })}
      </Panel>
    </>
  );
}
