import { redirect, notFound } from 'next/navigation';
import { decryptToken } from '@/lib/crypto';
import { isStaging, paused, context, connectionSummary, inspectConnection, path } from './store';
import { mayReview } from './permissions.mjs';
import Panel from './Panel';
import './management.css';

export default async function Calendars({searchParams}) {
  if (!isStaging) notFound();
  const ctx = await context();
  if (!ctx) redirect('/login?next=' + encodeURIComponent(path));
  const { db, owner, keys, operator, rollout } = ctx;
  const params = await searchParams;
  const {data: records, error} = await db.from('calendar_connections')
    .select('id,account,provider,api_key_id,can_write,calendar_grants,grant_revision,secret').match(owner).order('account');
  const connections = records?.map(connectionSummary).map(c => ({
    ...c, disabled: paused(ctx, c), providerDisabled: !rollout.calendar(c.provider, c.account),
    can_write: c.can_write && rollout.writes,
  })) ?? [];
  const eligible = connections.filter(c => !c.disabled && c.can_write && keys.some(k => k.id === c.api_key_id && k.write));
  const pending = [];
  let review = null;
  let reviewError = false;
  if (eligible.length) {
    let query = db.from('calendar_reviews').select('id,connection_id,payload,expires_at')
      .in('connection_id', eligible.map(c => c.id)).eq('approved', false)
      .gt('expires_at', new Date().toISOString()).order('expires_at');
    if (params.review) query = query.eq('id', params.review);
    const { data, error } = await query;
    reviewError = !!error;
    for (const row of data ?? []) {
      const connection = eligible.find(c => c.id === row.connection_id);
      try {
        const plan = JSON.parse(decryptToken(row.payload));
        if (!mayReview(connection, keys, plan, row.id)) continue;
        if (params.review) review = { id: row.id, connection: connection.id, plan };
        else pending.push({
          id: row.id, account: connection.account, calendar: plan.calendar,
          action: plan.action, expires: row.expires_at, keyLabel: keys.find(k => k.id === connection.api_key_id).label,
        });
      } catch {
        reviewError = true;
      }
    }
  }
  const selected = !params.review && connections?.find(c => !c.disabled && c.id === params.configure);
  const probe = selected ? await inspectConnection(ctx, selected) : null;
  const status = error || reviewError || (params.review && !review) || (params.configure && !selected)
    ? 'error' : probe?.error?.status ?? params.status;
  return <Panel pending={pending} keys={keys} providers={rollout.calendarProviders} writes={rollout.writes} connections={connections ?? []} review={review} status={status} diagnostic={probe?.error}
    operator={operator} configure={selected?.id} calendars={probe?.calendars ?? null}/>;
}
