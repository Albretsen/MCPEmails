import { createServiceRoleClient } from '@/lib/supabase/service';
import { fetchRevenueDetail } from '@/lib/analytics/operator-revenue';
import { homeMetrics, type Cohort } from '@/lib/analytics/home-growth';
import { Tile } from '../../kiosk/primitives';
import { BigStats } from './big-stats';

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const percent = (n: number, total: number) => (total ? ((100 * n) / total).toFixed(2) + '%' : '—');

export async function HomepageGrowth({ days }: { days: number }) {
  const { data, error } = await createServiceRoleClient().rpc('homepage_air_growth', { p_days: days });
  const rows = Array.isArray(data) ? (data as unknown as Cohort[]) : [];
  const detail = rows.length ? await fetchRevenueDetail() : null;
  const customers = detail?.ok ? detail.data.customers : null;
  const recent = rows.reduce((n, r) => n + r.recent, 0);
  const caption = error
    ? 'Metrics unavailable'
    : !rows.length
      ? 'Awaiting first measured visit'
      : (detail?.ok ? detail.data.mode : 'Stripe unavailable') + ' · ' + recent + ' visits under 7 days old';
  return (
    <div className="gb-cell gb-w12">
      <Tile label="New MRR per 1,000 homepage visitors" aside={caption}>
        {['All', 'Original', 'Air'].map((label, i) => {
          const group = i === 0 ? rows : rows.filter((r) => r.arm === (i === 1 ? 'control' : 'air'));
          const m = homeMetrics(group, customers);
          return (
            <BigStats
              key={label}
              stats={[
                {
                  label: label + ' · new MRR / 1,000',
                  value: m.perThousand === null ? '—' : usd.format(m.perThousand),
                },
                { label: 'Daily visitors', value: m.visitors ? m.visitors.toLocaleString('en-US') : '—' },
                {
                  label: 'Signup',
                  value: percent(m.signups, m.visitors),
                  note: m.visitors ? m.signups + ' new accounts' : undefined,
                },
                {
                  label: 'Activation · 7 days',
                  value: percent(m.activated, m.visitors),
                  note: m.signups
                    ? m.activated + ' activated · ' + percent(m.activated, m.signups) + ' of signups'
                    : undefined,
                },
              ]}
            />
          );
        })}
        <p>
          English homepage · last {days} days. Estimated visitors counted once per UTC day. Same-day signups
          only. Activation counts the first successful action on a real inbox within seven days of signup.
          Recent cohorts are still developing.
        </p>
        <p>
          Current net monthly USD from newly subscribed accounts. A dash means insufficient data or an
          incomplete Stripe match.
        </p>
      </Tile>
    </div>
  );
}
