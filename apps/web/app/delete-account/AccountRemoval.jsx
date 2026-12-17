'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import DeleteAccountSection from '../../components/dashboard/DeleteAccountSection';
import { useMobileViewport } from '../../components/useMobileViewport';
import { copy } from './copy.mjs';

export default function AccountRemoval({ email }) {
  useMobileViewport();
  const locale = useLocale();
  const t = useTranslations('dashboard.settings.deleteAccount');
  const login = useTranslations('auth.login');
  const [closed, setClosed] = useState(false);
  const { instructions, retention, confirmation, disconnect } = copy[locale] ?? copy.en;

  return (
    <main className="account-removal" style={{ maxWidth: 680, padding: 'clamp(20px, 6vw, 56px) 20px', margin: 'auto', lineHeight: 1.55 }}>
      <strong>MCPEmails</strong>
      <h1>{t('title')}</h1>
      {closed ? (
        <div role="status">
          <p>{confirmation}</p>
          <a href="https://support.apple.com/102571" rel="noreferrer">{disconnect} ↗</a>
        </div>
      ) : <p>{instructions}</p>}
      <p><a href={locale === 'en' ? '/security#deletion' : `/${locale}/security#deletion`}>{retention} ↗</a></p>
      {!closed && (email ? (
        <>
          <strong style={{ overflowWrap: 'anywhere' }}>{email}</strong>
          <DeleteAccountSection email={email} onDeleted={() => setClosed(true)} />
        </>
      ) : (
        <>
          <p>{t('sub')}</p>
          <a className="btn btn-primary" href="/login?redirect=%2Fdelete-account">{login('title')}</a>
        </>
      ))}
    </main>
  );
}
