import { createServiceRoleClient } from '@/lib/supabase/service';
import { Tile, TileError } from '../../kiosk/primitives';
import { BigStats } from './big-stats';

type Row = {
  family: string;
  recent: boolean;
  calls: number;
  errors: number;
  limited: number;
  p95: number | null;
};
type Metrics = {
  quality: Row[];
  context: {
    attempts: number;
    found: number;
    failed: number;
    unreadable: number;
    p95: number | null;
    uses: number;
    finishes: number;
  };
  adoption: { members: number; open_reviews: number; stale: number; completed: number; saved: number };
};
const tools = [
  ['inbox_list', 'Inbox discovery'],
  ['email_list', 'Mail list'],
  ['email_search', 'Mail search'],
  ['memory', 'Reviews and shortcuts'],
  ['reminder_list', 'Follow-ups'],
  ['automation_list', 'Scheduled workflows'],
  ['other', 'Other tools'],
];

function signal(a?: Row, b?: Row) {
  if (!a) return b ? 'No traffic' : 'No data';
  if (a.errors >= 3 && a.errors / a.calls >= 0.1) return 'High errors';
  if (!b || Math.min(a.calls, b.calls) < 50) return 'Low sample';
  const flags = [];
  if (a.errors / a.calls - b.errors / b.calls >= 0.01) flags.push('Errors');
  if (a.limited / a.calls - b.limited / b.calls >= 0.01) flags.push('Limits');
  if (a.p95 !== null && b.p95 !== null && a.p95 >= Math.max(b.p95 * 1.25, b.p95 + 100)) flags.push('Slower');
  return flags.join(' · ') || 'Stable';
}
const count = (n?: number) => (n == null ? '–' : n.toLocaleString('en-US'));
const latency = (n?: number | null) => (n == null ? '–' : count(n) + ' ms');
const errors = (r?: Row) =>
  r ? count(r.errors) + ' (' + ((100 * r.errors) / r.calls).toFixed(2) + '%)' : '–';

export function InboxReport({ quality, context: c, adoption: a }: Metrics) {
  return (
    <>
      <div className="gb-cell gb-w12">
        <Tile label="Personal inbox" aside="Current inventory across dashboard and MCP">
          <BigStats
            stats={[
              {
                label: 'Members',
                value: count(a.members),
                note: count(a.saved) + ' saved searches and workflows',
              },
              {
                label: 'Open reviews',
                value: count(a.open_reviews),
                note: count(a.stale) + ' older than 7 days',
              },
              {
                label: 'Reviewed this week',
                value: count(a.completed),
                note: 'Member and inbox pairs · rolling 7 days',
              },
              {
                label: 'MCP shortcuts used',
                value: count(c.uses),
                note: count(c.finishes) + ' reviews finished · explicit calls in 24h',
              },
            ]}
          />
        </Tile>
      </div>
      <div className="gb-cell gb-w12">
        <Tile label="Context lookup" aside="Last 24 hours · lookup can overlap mail retrieval">
          <BigStats
            stats={[
              { label: 'Attempts', value: count(c.attempts), note: 'Instrumented calls only' },
              { label: 'Found context', value: count(c.found), note: 'Includes reminders and open reviews' },
              {
                label: 'Failures',
                value: count(c.failed),
                note: count(c.unreadable) + ' unreadable saved items included',
                state: c.failed ? 'fail' : c.attempts ? 'pass' : 'wait',
              },
              {
                label: 'Lookup p95',
                value: latency(c.p95),
                note: 'Investigate at 500 ms',
                state: c.p95 == null ? 'wait' : c.p95 >= 500 ? 'fail' : 'pass',
              },
            ]}
          />
        </Tile>
      </div>
      <div className="gb-cell gb-w12">
        <Tile label="MCP quality" aside="Last 24 hours / previous 24 hours · API key traffic">
          <div className="bd-scroll">
            <table className="bd-table">
              <thead>
                <tr>
                  {['Operation', 'Calls', 'Errors', 'Rate limited', 'p95', 'Signal'].map((t) => (
                    <th scope="col" key={t}>
                      {t}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {tools.map(([family, label]) => {
                  const now = quality.find((r) => r.family === family && r.recent);
                  const before = quality.find((r) => r.family === family && !r.recent);
                  const status = signal(now, before);
                  return (
                    <tr key={family}>
                      <th scope="row" className="bd-cell-text">
                        {label}
                      </th>
                      <td>
                        {count(now?.calls)} / {count(before?.calls)}
                      </td>
                      <td>
                        {errors(now)} / {errors(before)}
                      </td>
                      <td>
                        {count(now?.limited)} / {count(before?.limited)}
                      </td>
                      <td>
                        {latency(now?.p95)} / {latency(before?.p95)}
                      </td>
                      <td>
                        {['Stable', 'Low sample', 'No data'].includes(status) ? (
                          status
                        ) : (
                          <strong style={{ color: '#fbbf77' }}>{status}</strong>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="gb-big-note">
            With 50 calls per period, flags mark a rise of 1 percentage point in errors or limits, or 25% and
            100 ms in p95. High errors means at least 3 failures and 10% errors at any volume. Compare other
            tools for wider incidents. Calls cannot verify answer accuracy or implicit shortcut reuse.
          </p>
        </Tile>
      </div>
    </>
  );
}

async function readMetrics() {
  try {
    const service = createServiceRoleClient();
    const call = service.rpc.bind(service) as unknown as (
      name: 'inbox_growth',
    ) => Promise<{ data: Metrics | null; error: unknown }>;
    const { data, error } = await call('inbox_growth');
    if (!error && data?.context && data.adoption && Array.isArray(data.quality))
      return data;
  } catch {
    // Keep the rest of Growth available even during an RPC outage.
  }
  return null;
}

export async function InboxGrowth() {
  const data = await readMetrics();
  if (data) return <InboxReport {...data} />;
  return (
    <div className="gb-cell gb-w12">
      <TileError label="Inbox health" message="Monitoring data unavailable" />
    </div>
  );
}
