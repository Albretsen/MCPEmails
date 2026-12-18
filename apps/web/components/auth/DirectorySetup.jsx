'use client';

import { useTranslations } from 'next-intl';

export default function DirectorySetup({ returnTo, fastmail, zoho, connected, failed }) {
  const t = useTranslations('auth.authorize');
  const query = new URLSearchParams({ return_to: returnTo });
  return (
    <section style={{ display: 'grid', gap: 10, marginBottom: 16 }}>
      {connected && <p role="status">{t('directoryConnected')}</p>}
      {failed && <p role="alert">{t('directoryFailed')}</p>}
      <strong>{t('connectInbox')}</strong>
      <a className="btn btn-secondary" href={'/auth/outlook?' + query}>Microsoft (Outlook / Microsoft 365)</a>
      {fastmail && <a className="btn btn-secondary" href={'/auth/fastmail?' + query}>Fastmail</a>}
      {zoho && <a className="btn btn-secondary" href={'/auth/zoho?' + query}>Zoho Mail</a>}
      <small>Gmail · Yahoo · {t('directorySoon')}</small>
    </section>
  );
}
