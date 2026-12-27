import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { EXTERNAL_RE, UUID_RE } from '@/lib/newsletters/page';
import { newsletterPage } from '../../../components/newsletters/RequestPage';

/**
 * One newsletter in any state. Same page as /approvals/<request id>. Signed out
 * goes to login; a wrong id and another workspace's id are the same 404.
 * Nothing changes on GET.
 */
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Newsletter',
  robots: { index: false, follow: false, nocache: true },
};

export default async function NewsletterPageRoute({ params, searchParams }) {
  const { id } = await params;
  if (!UUID_RE.test(id ?? '') && !EXTERNAL_RE.test(id ?? '')) notFound();
  const auth = await createClient();
  const {
    data: { user },
  } = await auth.auth.getUser();
  // The proxy guards /newsletters/ too; never rely on the proxy alone.
  if (!user) redirect(`/login?redirect=${encodeURIComponent(`/newsletters/${id}`)}`);
  return newsletterPage(id, (await searchParams)?.review === '1');
}
