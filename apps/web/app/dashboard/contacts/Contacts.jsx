import { redirect, notFound } from 'next/navigation';
import { context, isStaging } from '../calendars/store';
import { decryptToken } from '@/lib/crypto';
import { path } from './store';
import Directory from './Directory';
import { mayWrite, reviewSummary } from './policy.mjs';
import './directory.css';
import '../../../styles/theme.css';
import '../calendars/calendar.css';

export default async function Contacts({ searchParams }) {
  if (!isStaging) notFound();
  const ctx = await context();
  if (!ctx) redirect('/login?next=' + encodeURIComponent(path));
  const { data, error } = await ctx.db.from('address_book_connections')
    .select('id,label,api_key_id,provider,writes,grant_revision').match(ctx.owner).order('label');
  const params = await searchParams;
  const connections = (data ?? []).map(c => ({
    id:c.id, label:c.label, provider:c.provider, api_key_id:c.api_key_id, writes:c.writes,
    revision:c.grant_revision, canEnable:!c.writes && mayWrite(ctx,c.api_key_id,c.provider),
    canDisable:c.writes && ctx.operator,
    editable:c.writes && mayWrite(ctx,c.api_key_id,c.provider),
    disabled:!ctx.operator || !ctx.keys.some(k => k.id === c.api_key_id) || !ctx.rollout.contact(c.provider),
  }));
  const eligible = connections.filter(c => c.editable).map(c => c.id);
  const pending = [];
  let review, reviewError = false;
  if (eligible.length) {
    let query = ctx.db.from('contact_reviews').select('id,connection_id,payload,expires_at')
      .in('connection_id',eligible).eq('approved',false)
      .gt('expires_at',new Date().toISOString()).order('expires_at');
    if (params.review) query = query.eq('id',params.review);
    const result = await query;
    reviewError = !!result.error;
    for (const row of result.data ?? []) {
      try {
        const book = data.find(c => c.id === row.connection_id);
        const summary = reviewSummary(ctx,book,JSON.parse(decryptToken(row.payload)),row.id);
        if (!summary) continue;
        if (params.review) review = summary;
        else pending.push({id:row.id,label:book.label,action:summary.action,key:summary.key});
      } catch { reviewError = true; }
    }
  }
  return <Directory key={[params.review,params.status,...connections.map(c=>c.revision)].join('/')}
    review={review} pending={pending} keys={ctx.operator ? ctx.keys : []}
    providers={ctx.rollout.contactProviders} connections={connections}
    status={error || reviewError || (params.review && !review) ? 'error' : params.status}/>;
}
