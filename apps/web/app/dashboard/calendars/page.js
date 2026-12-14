import { redirect, notFound } from 'next/navigation';
import { decryptToken } from '@/lib/crypto';
import { isStaging, paused, context, connectionSummary, inspectConnection, path } from './store';
import { mayReview } from './permissions.mjs';
import Panel from './Panel';
import '../../../styles/theme.css';
import './calendar.css';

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
  let review = null;
  if (params.review && connections?.length) {
    const { data } = await db.from('calendar_reviews').select('id,connection_id,payload').eq('id', params.review)
      .in('connection_id', connections.map(c => c.id)).eq('approved', false).gt('expires_at', new Date().toISOString()).maybeSingle();
    if (data) {
      const plan = JSON.parse(decryptToken(data.payload));
      const connection = connections.find(c => c.id === data.connection_id);
      if (connection && !connection.disabled && mayReview(connection, keys, plan, data.id)) review = { id: data.id, connection: data.connection_id, plan };
    }
  }
  const selected = !params.review && connections?.find(c => !c.disabled && c.id === params.configure);
  const probe = selected ? await inspectConnection(ctx, selected) : null;
  const status = error || (params.review && !review) || (params.configure && !selected)
    ? 'error' : probe?.error?.status ?? params.status;
  return <Panel keys={keys} providers={rollout.calendarProviders} writes={rollout.writes} connections={connections ?? []} review={review} status={status} diagnostic={probe?.error}
    operator={operator} configure={selected?.id} calendars={probe?.calendars ?? null}/>;
}
