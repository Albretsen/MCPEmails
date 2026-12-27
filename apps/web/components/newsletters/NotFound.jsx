'use client';

import Link from 'next/link';
import { useLocale } from 'next-intl';
import { copyFor, fill } from './copy.mjs';
import { Banner, Shell } from './parts';

/** It exists and is theirs, but could not be read: say why and what to do. */
export function NewsletterUnread({ code, href }) {
  const t = copyFor(useLocale());
  return (
    <Shell alt={t.brandAlt}>
      <div className="card nlp-card">
        <Banner tone="warn"><p>{fill(t.errors[code] ?? t.errors.generic, { platform: t.thePlatform })}</p></Banner>
        <div className="review-actions">
          <a className="btn btn-secondary" href="/dashboard/newsletters">{t.notFound.back}</a>
          <a className="btn btn-primary" href={href}>{t.reload}</a>
        </div>
      </div>
    </Shell>
  );
}

/** The same screen for "no such newsletter" and "not your workspace". */
export function NewsletterNotFound() {
  const t = copyFor(useLocale());
  return (
    <Shell alt={t.brandAlt}>
      <div className="card nlp-card">
        <Banner title={t.notFound.title}><p>{t.notFound.body}</p></Banner>
        <div className="review-actions">
          <Link className="btn btn-secondary" href="/dashboard/newsletters">{t.notFound.back}</Link>
        </div>
      </div>
    </Shell>
  );
}
