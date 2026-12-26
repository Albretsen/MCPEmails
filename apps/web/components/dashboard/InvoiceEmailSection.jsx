'use client';

/**
 * Settings > Billing > "Send invoices to": up to 3 extra addresses (a
 * bookkeeping inbox, say) that get a copy of every paid invoice. Shown to
 * paying subscribers only. Drives /api/billing/invoice-recipients; the email
 * itself is src/lib/email/invoice-copy.ts.
 *
 * One input, comma separated, one Save button. The server normalises
 * (lower case, no repeats) and its answer replaces what was typed.
 */
import { useState } from 'react';
import { useTranslations } from 'next-intl';

import { Btn } from '../Primitives';
import { useDashboardData } from './data/dashboardData';
import { isKey } from '@/lib/keyboard.mjs';

const ERROR_KEYS = new Set(['too_many', 'invalid']);

export function InvoiceEmailSection() {
  const t = useTranslations('dashboard');
  // Only this user changes the list: 'settled'. The last copy shows at once on
  // a return visit and refreshes in the background.
  const recipients = useDashboardData('/api/billing/invoice-recipients', { tier: 'settled' });
  // string[] once loaded; a failed first read counts as no addresses, as before.
  const saved = recipients.data !== undefined
    ? (Array.isArray(recipients.data?.emails) ? recipients.data.emails : [])
    : (recipients.error ? [] : null);
  // What the user typed. null until they type: the field then follows the
  // saved list, so a background refresh fills it but never overwrites typing.
  const [draft, setDraft] = useState(null);
  const value = draft ?? (saved ?? []).join(', ');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null); // { tone: 'ok' | 'error', text }

  const dirty = saved !== null && value.trim() !== saved.join(', ');

  const handleSave = async () => {
    if (saving || !dirty) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/billing/invoice-recipients', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emails: value }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        const code = data?.error_code;
        setMessage({
          tone: 'error',
          text: ERROR_KEYS.has(code)
            ? t(`billing.invoiceEmail.err_${code}`, { address: data?.address ?? '' })
            : t('billing.invoiceEmail.errFailed'),
        });
        return;
      }
      const emails = Array.isArray(data?.emails) ? data.emails : [];
      // Write through, then let the field follow the normalised list.
      await recipients.mutate({ ...(recipients.data ?? {}), emails }, { revalidate: false });
      setDraft(null);
      setMessage({
        tone: 'ok',
        text: emails.length ? t('billing.invoiceEmail.saved') : t('billing.invoiceEmail.cleared'),
      });
    } catch {
      setMessage({ tone: 'error', text: t('billing.invoiceEmail.errFailed') });
    } finally {
      setSaving(false);
    }
  };

  const small = { fontFamily: 'var(--font-sans)', fontSize: 12.5, lineHeight: 1.5 };

  return (
    <div data-invoice-email="" style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid var(--border-1)' }}>
      <label
        htmlFor="invoice-email-input"
        style={{ display: 'block', margin: '0 0 2px', fontFamily: 'var(--font-sans)', fontSize: 13.5, fontWeight: 600, color: 'var(--fg-1)' }}
      >
        {t('billing.invoiceEmail.title')}
      </label>
      <div style={{ ...small, color: 'var(--fg-3)', marginBottom: 8 }}>
        {t('billing.invoiceEmail.desc')}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {/* Before the first copy: the field in place, empty and disabled, with
            a shimmer instead of the example text (which would read as data). */}
        <span className="input-sk-wrap" style={{ flex: 1, minWidth: 0 }}>
          <input
            id="invoice-email-input"
            className="input"
            type="text"
            inputMode="email"
            autoComplete="off"
            spellCheck={false}
            maxLength={800}
            placeholder={saved === null ? '' : t('billing.invoiceEmail.placeholder')}
            value={value}
            onChange={(e) => {
              setDraft(e.target.value);
              setMessage(null);
            }}
            onKeyDown={(e) => {
              if (isKey(e, 'Enter')) {
                e.preventDefault();
                handleSave();
              }
            }}
            disabled={saved === null || saving}
            aria-busy={saved === null || undefined}
            style={{ width: '100%', minWidth: 0, height: 32, padding: '0 10px', boxSizing: 'border-box' }}
          />
          {saved === null && <span className="sk input-sk" aria-hidden="true" style={{ width: '40%', left: 10 }} />}
        </span>
        <Btn variant="primary" size="sm" disabled={!dirty || saving} onClick={handleSave}>
          {saving ? t('billing.invoiceEmail.saving') : t('billing.invoiceEmail.save')}
        </Btn>
      </div>
      {message && (
        <div
          role={message.tone === 'error' ? 'alert' : 'status'}
          data-invoice-email-message={message.tone}
          style={{ ...small, marginTop: 6, color: message.tone === 'error' ? 'var(--red-500)' : 'var(--fg-2)' }}
        >
          {message.text}
        </div>
      )}
      <div style={{ ...small, marginTop: 8, color: 'var(--fg-3)' }}>
        {t('billing.invoiceEmail.companyHint')}
      </div>
    </div>
  );
}
