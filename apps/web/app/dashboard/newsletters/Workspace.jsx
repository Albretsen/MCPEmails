'use client';
import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { Btn } from '../../../components/Primitives';
import { loadNewsletters } from './actions';
import { newsletterCopy } from './copy.mjs';
import NewsletterSkeleton from './NewsletterSkeleton';
import Panel from './Panel';

export default function NewsletterWorkspace({ workspace }) {
  const t = newsletterCopy(useAppLocale()?.locale ?? 'en');
  const { data, error, mutate } = useSWR(['newsletters', workspace], () => loadNewsletters(workspace));
  // `?status=` is how the sign-in return says what happened. Read once, then
  // taken out of the address so a reload does not say it again.
  const [status] = useState(() => (typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('status') ?? ''));
  useEffect(() => {
    if (status) window.history.replaceState(window.history.state, '', window.location.pathname);
  }, [status]);
  if (!data && !error) return <NewsletterSkeleton />;
  if (!data) return (
    <main className="page nl-page">
      <h1 className="page-title">{t.title}</h1>
      <p role="alert">{t.loadFailed}</p>
      <Btn variant="secondary" onClick={() => mutate()}>{t.tryAgain}</Btn>
    </main>
  );
  return <Panel data={data} initialStatus={status} refresh={() => mutate()} />;
}
