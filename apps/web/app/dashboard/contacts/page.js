import { redirect, notFound } from 'next/navigation';
import { context, isStaging } from '../calendars/store';
import { path } from './store';
import Panel from './Panel';
import '../../../styles/theme.css';
import '../calendars/calendar.css';

export default async function Contacts({ searchParams }) {
  if (!isStaging) notFound();
  const ctx = await context();
  if (!ctx) redirect('/login?next=' + encodeURIComponent(path));
  const { data, error } = await ctx.db.from('address_book_connections')
    .select('id,label,api_key_id,provider').match(ctx.owner).order('label');
  return <Panel keys={ctx.operator ? ctx.keys : []} providers={ctx.rollout.contactProviders}
    connections={(data ?? []).map(c => ({...c, disabled: !ctx.rollout.contact(c.provider), providerDisabled: !ctx.rollout.contact(c.provider)}))}
    status={error ? 'error' : (await searchParams).status}/>;
}
