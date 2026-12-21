'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useAccountDeletion } from '../../components/dashboard/DeleteAccountSection';
import { Icon } from '../../components/Primitives';
import { copy } from './copy.mjs';

function SignedIn({ email, onDeleted, strings }) {
  const t = useTranslations('dashboard.settings.deleteAccount');
  const [review, setReview] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const { deleting, error, setError, confirm } = useAccountDeletion(email, onDeleted);
  function changeStep(next) {
    if (deleting) return;
    setAccepted(false);
    setError(null);
    setReview(next);
  }
  return (
    <>
      <h1 aria-live="polite">{t(review ? 'dialogTitle' : 'title')}</h1>
      <div className="removal-identity"><Icon name="mail" size={20} /><bdi>{email}</bdi></div>
      <p>{t('sub')}</p>
      {!review ? <button type="button" onClick={() => changeStep(true)}>{strings.proceed}</button> : (
        <>
          <label>
            <input type="checkbox" checked={accepted} disabled={deleting}
              onChange={event => setAccepted(event.target.checked)} />
            {strings.acknowledge}
          </label>
          {error && <p role="alert">{error}</p>}
          <button type="button" className="removal-delete" disabled={!accepted || deleting}
            onClick={() => accepted && confirm(email)}>{t(deleting ? 'deleting' : 'button')}</button>
          <button type="button" className="removal-cancel" disabled={deleting}
            onClick={() => changeStep(false)}>{t('cancel')}</button>
        </>
      )}
    </>
  );
}

export default function AccountRemoval({ email }) {
  const locale = useLocale();
  const t = useTranslations('dashboard.settings.deleteAccount');
  const login = useTranslations('auth.login');
  const [closed, setClosed] = useState(false);
  const strings = copy[locale] ?? copy.en;
  const retention = <a href={locale === 'en' ? '/security#deletion' : `/${locale}/security#deletion`}>{strings.retention} ↗</a>;
  return (
    <main className="account-removal">
      <div className="removal-brand"><Icon name="trash" size={20} /> MCPEmails</div>
      {closed ? (
        <div role="status">
          <p>{strings.confirmation}</p>
          <a href="https://support.apple.com/102571" rel="noreferrer">{strings.disconnect} ↗</a>
          {retention}
        </div>
      ) : email ? (
        <>
          <SignedIn key={email} email={email} onDeleted={() => setClosed(true)} strings={strings} />
          <details>
            <summary>{strings.retention}</summary>
            <p>{t('dialogSub')}</p>
            {retention}
          </details>
        </>
      ) : (
        <>
          <h1>{t('title')}</h1>
          <p>{strings.instructions}</p>
          {retention}
          <a className="btn btn-primary" href="/login?redirect=%2Fdelete-account">{login('title')}</a>
        </>
      )}
    </main>
  );
}
