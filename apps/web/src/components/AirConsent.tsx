'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import type { Locale } from '@/i18n/routing';
import { airConsentCopy } from './air-consent-copy';
import styles from './AirConsent.module.css';

type Props = { choice: 'ask' | 'accepted' | 'declined'; locale: string };

// Explicit public routes only. Never reload a form, auth flow or app screen.
const marketing = /^\/(?:about|best-email-mcp-servers|blog|changelog|connect|developers|docs|email-mcp-servers-compared|for|invoice-collection|native-connectors-vs-mcp|pricing|security|self-hosting|trust)(?:\/|$)/;

export default function AirConsent({ choice, locale }: Props) {
  const pathname = usePathname();
  const [status, setStatus] = useState<'idle' | 'saving' | 'error'>('idle');
  const prefix = locale === 'en' ? '' : '/' + locale;
  const localized = pathname === prefix || pathname.startsWith(prefix + '/');
  const path = (localized ? pathname.slice(prefix.length) : pathname).replace(/\/$/, '') || '/';
  const privacy = path === '/privacy';
  if (!privacy && (choice !== 'ask' || (path !== '/' && !marketing.test(path)))) return null;
  const copy = airConsentCopy[locale as Locale] ?? airConsentCopy.en;

  async function save(value: 'accept' | 'decline') {
    setStatus('saving');
    try {
      const response = await fetch('/api/air-exposure?choice=' + value, {
        method: 'POST', redirect: 'error',
      });
      if (!response.ok) throw new Error();
      // The root layout reads the HttpOnly choice. Leave any later navigation alone.
      if (window.location.pathname === pathname) window.location.reload();
      else setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  return (
    <aside id="air-consent" className={styles.strip} aria-label="Air">
      <div className={styles.row}>
        <div>
          {copy.message}{' '}
          {!privacy && <a href={prefix + '/privacy#air-consent'}>{copy.privacy}</a>}
          {status === 'error' && <div role="alert">{copy.error}</div>}
        </div>
        <div className={styles.actions}>
          <button type="button" disabled={status === 'saving' || choice === 'accepted'}
            aria-pressed={choice === 'accepted'} onClick={() => save('accept')}>{copy.accept}</button>
          <button type="button" disabled={status === 'saving' || choice === 'declined'}
            aria-pressed={choice === 'declined'} onClick={() => save('decline')}>{copy.decline}</button>
        </div>
      </div>
    </aside>
  );
}
