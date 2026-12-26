'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Icon, Btn } from '../Primitives';
import { useAppLocale } from '../i18n/AppLocaleProvider';
import { isKey } from '@/lib/keyboard.mjs';

// Both surfaces confirm the address from the signed-in session. The server
// independently verifies it in case the active session changed during review.
export function useAccountDeletion(email, onDeleted) {
  const t = useTranslations('dashboard');
  // The confirmation email is written in the interface language.
  const { locale } = useAppLocale();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  async function confirm(confirmValue) {
    if (!email?.trim() || deleting || confirmValue.trim().toLowerCase() !== email.toLowerCase()) return;
    setDeleting(true);
    setError(null);
    try {
      const res = await fetch('/api/user/delete-account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmEmail: confirmValue.trim(), locale }),
      });
      if (!res.ok) {
        let msg = t('settings.deleteAccount.errFailed');
        try {
          const data = await res.json();
          if (typeof data?.error === 'string') msg = data.error;
        } catch { /* ignore */ }
        setError(msg);
        setDeleting(false);
        return;
      }
      if (onDeleted) return onDeleted();
      // Server signed us out. Redirect to homepage.
      // Full reload on purpose: the server destroyed the session, so the client must drop all cached auth state.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = '/';
    } catch {
      setError(t('settings.deleteAccount.networkError'));
      setDeleting(false);
    }
  }

  return { deleting, error, setError, confirm };
}

export default function DeleteAccountSection({ email, onDeleted }) {
  const t = useTranslations('dashboard');
  const [open, setOpen] = useState(false);
  const [confirmValue, setConfirmValue] = useState('');
  const { deleting, error, setError, confirm } = useAccountDeletion(email, onDeleted);
  const handleConfirm = () => confirm(confirmValue);

  const emailMatches =
    Boolean(email?.trim()) && confirmValue.trim().toLowerCase() === email.toLowerCase();

  function handleOpen() {
    setConfirmValue('');
    setError(null);
    setOpen(true);
  }

  function handleCancel() {
    if (deleting) return;
    setOpen(false);
    setConfirmValue('');
    setError(null);
  }

  return (
    <>
      {/* Danger zone card */}
      <div
        className="card"
        style={{
          maxWidth: 640,
          marginTop: 14,
          borderColor: 'rgba(229,72,77,0.25)',
        }}
      >
        <div
          className="card-h"
          style={{ borderColor: 'rgba(229,72,77,0.25)' }}
        >
          <div>
            <div className="title" style={{ color: 'var(--red-700)' }}>
              {t('settings.deleteAccount.title')}
            </div>
            <div className="sub">
              {t('settings.deleteAccount.sub')}
            </div>
          </div>
        </div>
        <div
          className="card-body"
          style={{ display: 'flex', justifyContent: 'flex-end' }}
        >
          <Btn variant="danger" onClick={handleOpen}>
            {t('settings.deleteAccount.button')}
          </Btn>
        </div>
      </div>

      {/* Confirmation dialog: rendered as a modal overlay */}
      {open && (
        <div
          className="delete-account-overlay"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 200,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(0,0,0,0.45)',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) handleCancel();
          }}
        >
          <div
            className="card"
            role="dialog"
            aria-modal="true"
            aria-label={t('settings.deleteAccount.dialogTitle')}
            style={{
              width: 420,
              maxHeight: '90dvh',
              overflowY: 'auto',
              overflowWrap: 'anywhere',
              maxWidth: 'calc(100vw - 32px)',
              background: 'var(--surface)',
              borderColor: 'rgba(229,72,77,0.35)',
              boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
              borderRadius: 12,
            }}
          >
            {/* Header */}
            <div
              className="card-h"
              style={{
                borderColor: 'rgba(229,72,77,0.35)',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 12,
              }}
            >
              <Icon
                name="alert-triangle"
                size={18}
                color="var(--red-600)"
                style={{ marginTop: 2, flexShrink: 0 }}
              />
              <div>
                <div
                  className="title"
                  style={{ color: 'var(--red-700)', fontSize: 15 }}
                >
                  {t('settings.deleteAccount.dialogTitle')}
                </div>
                <div className="sub" style={{ marginTop: 4 }}>
                  {t('settings.deleteAccount.dialogSub')}
                </div>
              </div>
            </div>

            {/* Body */}
            <div
              className="card-body"
              style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
            >
              <div>
                <label
                  htmlFor="delete-account-confirm"
                  style={{
                    display: 'block',
                    fontFamily: 'var(--font-sans)',
                    fontSize: 13,
                    fontWeight: 500,
                    color: 'var(--fg-2)',
                    marginBottom: 8,
                  }}
                >
                  {t('settings.deleteAccount.typePrefix')}{' '}
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: 12,
                      color: 'var(--fg-1)',
                      background: 'var(--surface-2)',
                      padding: '1px 5px',
                      borderRadius: 4,
                    }}
                  >
                    {email}
                  </span>{' '}
                  {t('settings.deleteAccount.typeToConfirm')}
                </label>
                <input
                  id="delete-account-confirm"
                  className="input"
                  type="email"
                  autoCapitalize="none"
                  autoComplete="off"
                  spellCheck={false}
                  value={confirmValue}
                  onChange={(e) => {
                    setConfirmValue(e.target.value);
                    setError(null);
                  }}
                  onKeyDown={(e) => {
                    if (isKey(e, 'Enter') && emailMatches) handleConfirm();
                    if (isKey(e, 'Escape')) handleCancel();
                  }}
                  placeholder={email}
                  style={{ width: '100%', boxSizing: 'border-box' }}
                  disabled={deleting}
                  autoFocus
                />
              </div>

              {error && (
                <div role="alert"
                  style={{
                    fontFamily: 'var(--font-sans)',
                    fontSize: 13,
                    color: 'var(--red-600)',
                    padding: '8px 12px',
                    background: 'rgba(229,72,77,0.07)',
                    borderRadius: 6,
                    border: '1px solid rgba(229,72,77,0.2)',
                  }}
                >
                  {error}
                </div>
              )}

              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  justifyContent: 'flex-end',
                  flexWrap: 'wrap',
                }}
              >
                <Btn
                  variant="secondary"
                  onClick={handleCancel}
                  disabled={deleting}
                >
                  {t('settings.deleteAccount.cancel')}
                </Btn>
                <Btn
                  variant="danger"
                  onClick={handleConfirm}
                  disabled={!emailMatches || deleting}
                >
                  {deleting ? t('settings.deleteAccount.deleting') : t('settings.deleteAccount.button')}
                </Btn>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
