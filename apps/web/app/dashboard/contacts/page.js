import { redirect, notFound } from 'next/navigation';
import { context, supportedHost } from './context';
import { path, loadReview } from './store';
import Panel from './Panel';
import '../../../styles/theme.css';
import './contacts.css';

export default async function Contacts({ searchParams }) {
  if (!supportedHost) notFound();
  const ctx = await context();
  const params = await searchParams;
  if (!ctx) {
    const reviewPath = typeof params.review === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(params.review)
      ? path + '?review=' + params.review : path;
    redirect('/login?next=' + encodeURIComponent(reviewPath));
  }
  const { data, error } = await ctx.db.from('address_book_connections')
    .select('id,label,api_key_id,provider,writes').match(ctx.owner).order('label');
  if (!ctx.rollout.contactProviders.length && !data?.length) notFound();
  const review = params.review && await loadReview(ctx,params.review);
  return <Panel review={review?.summary} keys={ctx.operator ? ctx.keys : []} providers={ctx.rollout.contactProviders}
    connections={(data ?? []).map(c => ({...c, disabled: !ctx.rollout.contact(c.provider)}))}
    status={error || (params.review && !review) ? 'error' : params.status}/>;
}
