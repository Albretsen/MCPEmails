import { notFound } from 'next/navigation';
import { issueCsrfToken } from '@/lib/oauth/csrf';
import { newsletterContext, newsletterContextFor } from '@/lib/newsletters/context';
import { EXTERNAL_RE, loadNewsletter, loadRequest } from '@/lib/newsletters/page';
import { NewsletterScreen } from './NewsletterScreen';
import { NewsletterUnread } from './NotFound';
import { RemovalScreen } from './RemovalScreen';
import './newsletter.css';

/**
 * The server side of both addresses. The caller has checked that somebody is
 * signed in and that the id is a UUID. Nothing here changes anything.
 */
async function screen(ctx, data, { approvalId, review } = {}) {
  // Only an owner or admin gets a token: a read-only render has nothing to post.
  const csrfToken = ctx.canManage ? await issueCsrfToken(ctx.user.id) : null;
  const common = { csrfToken, canManage: ctx.canManage, planAllows: ctx.planAllows, serverNow: ctx.deps.now().getTime() };
  return data.kind === 'unsubscribe'
    ? <RemovalScreen view={data.view} timeZone={data.timeZone} {...common} />
    : <NewsletterScreen
        key={approvalId ?? data.view.id} approvalId={approvalId} review={review}
        view={data.view} preview={data.preview} {...common}
      />;
}

/** /approvals/<id> when the id is not a held send. Null: not a request this person may see either. */
export async function newsletterRequestPage(id) {
  const ctx = await newsletterContextFor('newsletter_requests', id);
  const data = ctx ? await loadRequest(ctx, id) : null;
  if (!data) return null;
  return 'kind' in data ? screen(ctx, data, { approvalId: id }) : <NewsletterUnread code={data.code} href={`/approvals/${id}`} />;
}

/** /newsletters/<id>. */
export async function newsletterPage(id, review = false) {
  // One made in the platform has no row to take a workspace from: the active one.
  const ctx = EXTERNAL_RE.test(id) ? await newsletterContext() : await newsletterContextFor('newsletters', id);
  if (!ctx) notFound();
  const data = await loadNewsletter(ctx, id);
  if ('kind' in data) return screen(ctx, data, { review });
  if (data.code === 'not_found') notFound();
  return <NewsletterUnread code={data.code} href={`/newsletters/${id}`} />;
}
