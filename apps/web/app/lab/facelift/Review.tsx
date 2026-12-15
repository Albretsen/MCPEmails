'use client';

import { useState } from 'react';
import s from './review.module.css';

const pages = [
  '/connect', '/connect/icloud', '/connect/imap', '/connect/gmail',
  '/connect/icloud/claude', '/', '/pricing', '/signup', '/login', '/forgot-password',
  '/for/business', '/for/founders', '/invoice-collection', '/security', '/trust',
  '/about', '/developers', '/docs', '/docs/clients', '/docs/claude', '/self-hosting',
  '/blog', '/changelog', '/help', '/status', '/tools/email-settings-lookup',
  '/privacy', '/terms', '/dpa', '/dashboard', '/onboarding',
];

// Open real pages at top level, preserving their frame protections.
export default function Review() {
  const [compact, setCompact] = useState(false);
  return <main className={s.review}>
    <header>
      <strong>Air review</strong>
      <div>
        <button aria-pressed={!compact} onClick={() => setCompact(false)}>Full</button>
        <button aria-pressed={compact} onClick={() => setCompact(true)}>390px</button>
      </div>
      <a href="/api/air-preview?journey=reset&dashboard=reset&next=/connect">Clear pins and exit</a>
    </header>
    <section>
      <p>Open a version to pin it in this browser. The dashboard has its own pin. Clear both to return to automatic assignment.</p>
      {pages.map(page => <article key={page}>
        <strong>{page}</strong>
        {['control', 'air'].map(arm => {
          const target = page === '/dashboard' ? 'dashboard' : 'journey';
          const src = '/api/air-preview?' + target + '=' + arm + '&next=' + encodeURIComponent(page);
          return <a key={arm} href={src} target="_blank" rel="noopener" onClick={event => {
            if (!compact) return;
            event.preventDefault();
            window.open(src, '_blank', 'popup,noopener,width=390,height=840');
          }}>{arm === 'air' ? 'Air' : 'Original'} ↗</a>;
        })}
      </article>)}
    </section>
  </main>;
}
