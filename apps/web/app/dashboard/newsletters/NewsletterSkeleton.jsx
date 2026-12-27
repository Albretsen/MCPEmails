'use client';
import { Sk } from '../../../components/dashboard/Skeletons';
import { useAppLocale } from '../../../components/i18n/AppLocaleProvider';
import { newsletterCopy } from './copy.mjs';

// The route fallback, the lazy module and the first request share one layout.
export default function NewsletterSkeleton() {
  const t = newsletterCopy(useAppLocale()?.locale ?? 'en');
  return (
    <main className="page nl-page" aria-busy="true" aria-label={t.loading}>
      <header className="page-header">
        <div className="grow">
          <h1 className="page-title">{t.title}</h1>
          <p className="page-sub">{t.loading}</p>
        </div>
      </header>
      <section className="nl-card" aria-hidden="true">
        <div className="nl-account">
          <Sk w={40} h={40} />
          <div className="nl-account-name"><Sk w="55%" h={15} /><Sk w="75%" h={12} /></div>
        </div>
        {[0, 1, 2].map((row) => <div className="nl-pad" key={row}><Sk w={row % 2 ? '45%' : '60%'} h={14} /></div>)}
      </section>
    </main>
  );
}
