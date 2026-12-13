import { redirect, notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createServiceRoleClient } from '@/lib/supabase/service';
import { issueCsrfToken } from '@/lib/oauth/csrf';
import { loadApprovalForReview } from '@/lib/approvals/review';
import { checkLink, isLinkTokenShape, loadApprovalLink } from '@/lib/approvals/request-links';
import { ApprovalReview } from '../../../../components/approvals/ApprovalReview';

/**
 * The confirm page behind the Approve and Reject buttons of the "a send waits
 * for your approval" email and Slack message (MCPE-12).
 *
 *   /approvals/link/<token>?d=approve|reject
 *
 * NOTHING HERE ACTS. Mail scanners and link previews fetch URLs; this page
 * only renders. The decision is a POST to /api/approvals/[id]/decide carrying
 * the token, a single-use CSRF token and the revision shown.
 *
 * Guards, in order:
 *   1. Not signed in               → /login, then back here (the proxy also
 *                                    guards /approvals; never rely on it alone).
 *   2. Unknown token, or an email  → notFound(), the same as a missing id:
 *      link sent to someone else      a link does not confirm it exists.
 *   3. Not someone who may decide  → loadApprovalForReview's own rules (404 or
 *                                    read-only), exactly as on /approvals/[id].
 *   4. Link used or expired        → the review, read-only: it shows what
 *                                    happened to the send.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  return {
    title: 'Review send',
    robots: { index: false, follow: false, nocache: true },
  };
}

export default async function ApprovalLinkPage({ params, searchParams }) {
  const { token } = await params;
  const query = (await searchParams) ?? {};
  const intent = query.d === 'approve' || query.d === 'reject' ? query.d : null;

  if (!isLinkTokenShape(token)) notFound();

  const auth = await createClient();
  const {
    data: { user },
  } = await auth.auth.getUser();
  if (!user) {
    const back = `/approvals/link/${token}${intent ? `?d=${intent}` : ''}`;
    redirect(`/login?redirect=${encodeURIComponent(back)}`);
  }

  const db = createServiceRoleClient();
  const link = await loadApprovalLink(db, token);
  const check = checkLink(link, user.id);
  if (!check.ok && (check.reason === 'unknown' || check.reason === 'other_person')) notFound();

  const review = await loadApprovalForReview(db, link.approval_id, user.id);
  if (review === 'not_found') notFound();

  const usable = check.ok && review.state === 'pending' && review.canDecide;
  const csrfToken = usable ? await issueCsrfToken(user.id) : null;

  return (
    <ApprovalReview
      review={review}
      csrfToken={csrfToken}
      linkToken={usable ? token : null}
      intent={usable ? intent : null}
      linkDead={!check.ok && review.state === 'pending'}
    />
  );
}
