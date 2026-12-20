import { requireAdmin } from '@/lib/admin/require-admin';
import { watchStore, isStale, type Snapshot } from '@/lib/monitoring/watch-store';
import s from './watch.module.css';

export const dynamic = 'force-dynamic';

export default async function BusinessWatch() {
  await requireAdmin();
  const { data, error } = await watchStore().from('business_watch').select('*').order('day', { ascending: false }).limit(29);
  const [latest, ...older] = (data ?? []) as Snapshot[];
  const stale = latest && isStale(latest.day);
  const rank = { Urgent: 0, Investigate: 1, Unavailable: 2, Limited: 3, Normal: 4 };
  const rows = latest?.signals.slice().sort((a,b) => rank[a.level] - rank[b.level]);
  return <main className={s.shell}><div className={s.inner}>
    <a href="/admin/growth">← Growth</a>
    <h1>Early warning</h1>
    <p>Seven complete days against the four preceding weeks. Daily check from 06:00 UTC.</p>
    {error || !latest ? <h2>{error ? 'Snapshot unavailable' : 'Waiting for the first check'}</h2> : <>
      <p className={s.meta}>{stale && <strong>Stale data · </strong>}Checked {latest.checked_at.slice(0,16).replace('T',' ')} UTC · {latest.delivered_at ? 'Alert accepted by email provider' : latest.message ? 'Email pending' : 'No new alerts'}</p>
      <section className={s.grid}>{rows.map(r => <article key={r.name}>
        <small data-level={r.level}>{r.level}</small>
        <h2>{r.name}</h2>
        <b>{r.current}</b> <span>{r.change}</span>
        <p>{r.name.includes('MRR') || r.name.includes('switches') ? '' : 'Baseline '}{r.reference} · {r.thresholds}</p>
        {r.level !== 'Normal' && <p>{r.action}</p>}
      </article>)}</section>
      <h2>Recent alerts</h2>
      {[latest,...older].filter(d => d.message).map(d => <details key={d.day}><summary>{d.day} · {d.delivered_at ? 'Sent' : 'Pending'}</summary><pre>{d.message}</pre></details>)}
      {![latest,...older].some(d => d.message) && <p>No alerts in the available history.</p>}
    </>}
    <h2>How to read the signals</h2>
    <p>The two thresholds mark investigation and urgency. Email goes to the production outage contact on a new breach or escalation. Established activity counts workspaces created before the five-week comparison that completed an inbox action beyond listing inboxes.</p>
    <p>Signups count workspaces. Activation and successful checkout use signup groups with a full 24 hours and seven days to convert. Rates use pooled baselines. pp means percentage points. Sources need 20 weekly signups on average.</p>
    <p>MRR uses the growth board’s subscription estimates in USD. Switch reports combine app and Stripe replies by subscription. Limited evidence cannot rule out competition.</p>
    <h2>Competitor research</h2>
    <p>The separate Monday briefing in ChatGPT covers native email integrations, competing products, pricing, discovery and switching reports. Compare those findings with the affected channels before inferring a cause.</p>
  </div></main>;
}
