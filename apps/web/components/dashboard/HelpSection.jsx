'use client';

import { useLocale, useTranslations } from 'next-intl';
import HelpCenter from '../support/HelpCenter';
import { pathSegmentToSection } from './routes';
import { useDashboardData } from './data/dashboardData';

/**
 * The dashboard's help section (/dashboard/help): the same help center as
 * /help, inside the app shell.
 *
 * Its data comes from GET /api/support/help-data, in the app's own locale
 * (which lives in the browser, not the URL). `topic`, `provider`, `code` and
 * `from` in the page URL are passed along so the connect modal's "Contact
 * support" link arrives with the form already filled in.
 *
 * `onNavigateSection(section)` switches dashboard sections for article links
 * that point at /dashboard/<section>, so they do not reload the app.
 */

const FORWARDED = ['topic', 'provider', 'code', 'from'];

export function helpDataUrl(locale, search) {
  const page = new URLSearchParams(search ?? '');
  const q = new URLSearchParams({ locale: locale || 'en' });
  for (const k of FORWARDED) {
    const v = page.get(k);
    if (v) q.set(k, v);
  }
  return `/api/support/help-data?${q.toString()}`;
}

/** The dashboard section a link points at, or null for anything else. */
export function dashboardSectionFor(href) {
  const m = /^\/dashboard(?:\/([a-z-]+))?\/?$/.exec(String(href ?? ''));
  if (!m) return null;
  return pathSegmentToSection(m[1]);
}

// The data goes through the dashboard's read cache: the dashboard prefetches
// the plain help URL right after it loads, so opening Help renders at once,
// and every visit refreshes it in the background. The articles almost never
// change. The `formToken` inside is a signed timestamp the contact form must
// be at least 3 s and at most 24 h old (not a one-use nonce), so a cached
// copy is valid, and each refresh renews it.

function HelpSkeleton({ label }) {
  return (
    <div className="help-skeleton" role="status" aria-label={label}>
      <div className="help-skeleton-bar help-skeleton-title" />
      <div className="help-skeleton-bar" style={{ width: '60%' }} />
      <div className="help-skeleton-bar help-skeleton-input" />
      {[70, 55, 65, 50].map((w) => <div key={w} className="help-skeleton-bar" style={{ width: `${w}%` }} />)}
    </div>
  );
}

export function HelpSection({ onNavigateSection }) {
  const locale = useLocale();
  const tr = useTranslations('dashboardChrome');
  const search = typeof window === 'undefined' ? '' : window.location.search;
  const help = useDashboardData(helpDataUrl(locale, search), { tier: 'settled' });

  if (help.data === undefined) {
    return (
      <div className="page">
        {help.error ? (
          <p className="help-muted" role="alert">{tr('help.loadError')}</p>
        ) : (
          <HelpSkeleton label={tr('help.loading')} />
        )}
      </div>
    );
  }

  const d = help.data;
  return (
    <div className="page">
      <HelpCenter
        variant="app"
        locale={d.locale}
        copy={d.copy}
        categories={d.categories}
        index={d.index}
        supportCategories={d.ticketCategories}
        form={{
          signedInEmail: d.signedInEmail,
          context: d.context,
          formToken: d.formToken,
          initialCategory: d.form?.initialCategory,
          initialSubject: d.form?.initialSubject,
          providerName: d.form?.providerName,
          meta: d.form?.meta,
          open: d.form?.open,
        }}
        onNavigate={(href) => {
          const section = dashboardSectionFor(href);
          if (!section || !onNavigateSection) return false;
          onNavigateSection(section);
          return true;
        }}
      />
    </div>
  );
}
