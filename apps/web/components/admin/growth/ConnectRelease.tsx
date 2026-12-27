import { fetchConnectRelease } from '../../../src/lib/analytics/growth-queries';

const time = (iso: string) => new Date(iso).toISOString().slice(0, 16).replace('T', ' ');
const rate = (n: number, d: number) => d ? (100 * n / d).toFixed(1) + '%' : '—';

export async function ConnectRelease() {
  const result = await fetchConnectRelease();
  if (!result.ok || !result.data.length) return <p className="gb-w12">Connection data unavailable.</p>;
  const [before, after] = result.data;
  const delta = after?.selected && before.selected
    ? 100 * (after.connected / after.selected - before.connected / before.selected) : null;
  return <section className="gb-w12 gb-connect">
    <strong>{delta == null ? 'Waiting for comparable traffic' :
      (delta > 0 ? '+' : '') + delta.toFixed(1) + ' percentage points in connection rate'}</strong>
    <p>{after ? 'First recorded open ' + time(after.rollout) + ' UTC. Equal time on each side, up to 14 days.' :
      'Last 14 days. Comparison starts at the first recorded dialog open.'} Internal accounts excluded.</p>
    <div className="bd-scroll">
      <table className="bd-table">
        <thead><tr>{['Period', 'Window (UTC)', 'Selected', 'Connected', 'Connection rate', 'Checks', 'Failed checks', 'Checks per workspace'].map(h =>
          <th scope="col" key={h}>{h}</th>)}</tr></thead>
        <tbody>{result.data.map(r => <tr key={r.period}>
          <th scope="row">{r.period}</th><td>{time(r.since_at)} → {time(r.until_at)}</td>
          <td>{r.selected}</td><td>{r.connected}</td><td><b>{rate(r.connected, r.selected)}</b></td>
          <td>{r.attempts}</td><td>{r.failures} ({rate(r.failures, r.attempts)})</td>
          <td>{r.attempted ? (r.attempts / r.attempted).toFixed(2) : '—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p>Connection rate counts workspaces that connected after selecting a provider in the same window. Checks include all completed connection attempts, including retries.</p>
    {after && <>
      <strong>New dialog · {after.progressed} of {after.opened} workspaces continued ({rate(after.progressed, after.opened)})</strong>
      <p>Workspaces by path (can overlap) · {Object.entries(after.paths ?? {}).map(([k,v]) =>
        k.replaceAll('_',' ') + ' ' + v).join(' · ') || 'No starts yet'}</p>
    </>}
  </section>;
}
