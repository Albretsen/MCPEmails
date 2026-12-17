'use client';

import { useLocale, useTranslations } from 'next-intl';
import DeleteAccountSection from '../../components/dashboard/DeleteAccountSection';
import { copy } from './copy.mjs';

export default function AccountRemoval({ email }) {
  const locale = useLocale();
  const t = useTranslations('dashboard.settings.deleteAccount');
  const login = useTranslations('auth.login');
  const { instructions, retention } = copy[locale] ?? copy.en;

  return (
    <main style={{ maxWidth: 680, padding: 'clamp(20px, 6vw, 56px) 20px', margin: 'auto', lineHeight: 1.55 }}>
      <strong>MCPEmails</strong>
      <h1>{t('title')}</h1>
      <p>{instructions}</p>
      <p><a href={locale === 'en' ? '/security#deletion' : `/${locale}/security#deletion`}>{retention} ↗</a></p>
      {email ? (
        <>
          <strong style={{ overflowWrap: 'anywhere' }}>{email}</strong>
          <DeleteAccountSection email={email} />
        </>
      ) : (
        <>
          <p>{t('sub')}</p>
          <a className="btn btn-primary" href="/login?redirect=%2Fdelete-account">{login('title')}</a>
        </>
      )}
    </main>
  );
}
