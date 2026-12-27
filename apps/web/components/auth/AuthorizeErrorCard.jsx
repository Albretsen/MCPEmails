'use client';

import { useTranslations } from 'next-intl';
import { useDocumentTitle } from '../i18n/useDocumentTitle';

/**
 * An authorization request the consent screen refuses.
 *
 * app/authorize/page.js names the case with `code`; the texts are looked up
 * here, in the browser, where the visitor's language is known:
 * `authorize.errors.<code>.title` and `.message` in messages/<locale>/auth.json.
 *
 *  - clientId  the client_id nobody has checked. Shown as text, never as a link:
 *              whoever built the address of this page chose what it says.
 *  - detail    the exact technical reason, in English in every language, on a
 *              line of its own: the developer of the app needs those words.
 */
export function AuthorizeErrorCard({ code, clientId = '', detail = null }) {
  const t = useTranslations('auth');
  useDocumentTitle(t('authorize.metaTitle'));
  return (
    <div className="auth-shell">
      <div className="az-wrap">
        <div className="az-card" style={{ padding: '40px 32px', textAlign: 'center' }}>
          <div style={{
            width: 48, height: 48, borderRadius: '50%',
            background: 'var(--red-100, #fee2e2)',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            marginBottom: 20,
          }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
                 stroke="var(--red-600, #dc2626)" strokeWidth="2.2"
                 strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10"/>
              <line x1="12" y1="8" x2="12" y2="12"/>
              <line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
          </div>
          <h1 style={{ fontFamily: 'var(--font-sans)', fontSize: 20, fontWeight: 700, color: 'var(--fg-1)', marginBottom: 10 }}>
            {t(`authorize.errors.${code}.title`)}
          </h1>
          <div style={{ fontFamily: 'var(--font-sans)', fontSize: 14, color: 'var(--fg-3)', lineHeight: 1.6, maxWidth: 380, margin: '0 auto 28px', overflowWrap: 'anywhere' }}>
            <p style={{ margin: 0 }}>{t(`authorize.errors.${code}.message`, { clientId: String(clientId) })}</p>
            {detail && <p lang="en" style={{ margin: '10px 0 0', fontSize: 13 }}>{detail}</p>}
          </div>
          <a href="/dashboard" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: 'var(--font-sans)', fontSize: 14, fontWeight: 500, color: 'var(--brand)', textDecoration: 'none' }}>
            ← {t('authorize.errors.backToDashboard')}
          </a>
        </div>
      </div>
    </div>
  );
}
