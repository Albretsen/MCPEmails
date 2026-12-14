import { redirect, notFound } from 'next/navigation';
import { decryptToken } from '@/lib/crypto';
import { context, discover, path } from './store';
import { mayReview } from './permissions.mjs';
import Panel from './Panel';
import '../../../styles/theme.css';
import './calendar.css';

export default async function Calendars({searchParams}) {
  if (process.env.NEXT_PUBLIC_APP_URL !== 'https://staging.mcpemails.com') notFound();
  const ctx = await context();
  if (!ctx) redirect('/login?next=' + encodeURIComponent(path));
  const { db, owner, keys, operator } = ctx;
  const params = await searchParams;
  const {data: connections, error} = await db.from('calendar_connections')
    .select('id,account,provider,api_key_id,can_write,calendar_grants,grant_revision').match(owner).order('account');
  let review = null;
  if (params.review && connections?.length) {
    const { data } = await db.from('calendar_reviews').select('id,connection_id,payload').eq('id', params.review)
      .in('connection_id', connections.map(c => c.id)).eq('approved', false).gt('expires_at', new Date().toISOString()).maybeSingle();
    if (data) {
      const plan = JSON.parse(decryptToken(data.payload));
      const connection = connections.find(c => c.id === data.connection_id);
      if (mayReview(connection, keys, plan)) review = { id: data.id, connection: data.connection_id, plan };
    }
  }
  const selected = !params.review && connections?.find(c => c.id === params.configure);
  const calendars = selected ? await discover(ctx, selected) : null;
  const status = error || (params.review && !review) || (params.configure && !selected)
    ? 'error' : selected && !calendars ? 'discoveryError' : params.status;
  return <Panel keys={keys} connections={connections ?? []} review={review} status={status}
    operator={operator} configure={selected?.id} calendars={calendars}/>;
}
