'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Btn } from '../Primitives';
import { useDashboardData } from './data/dashboardData';

/**
 * Settings > Advanced: the Business recipient rule
 * (workspaces.allowed_recipient_domains, PUT /api/workspaces/[id]/recipient-rule).
 *
 * Owners and admins on Business only. Collapsed by default; the current list
 * is read when it is opened, through the dashboard cache ('settled': only
 * owners and admins here change it), so a second opening shows it at once. Empty saves "any recipient". A send to anyone
 * outside the list is held for an owner or admin to approve.
 */
export function recipientRuleVisible({ userRole, plan }) {
  return (userRole === 'owner' || userRole === 'admin') && plan === 'pro';
}

export function RecipientRuleSection({ workspace, userRole }) {
  const t = useTranslations('dashboard');
  const visible = Boolean(workspace?.id) && recipientRuleVisible({ userRole, plan: workspace?.plan });
  const [opened, setOpened] = useState(false);
  const path = visible && opened ? `/api/workspaces/${workspace.id}/recipient-rule` : null;
  const rule = useDashboardData(path, { tier: 'settled' });
  const saved = rule.data !== undefined && Array.isArray(rule.data?.domains) ? rule.data.domains.join(', ') : '';
  // What the user typed; null until they type, so the field follows the saved
  // rule and a background refresh never overwrites typing.
  const [draft, setDraft] = useState(null);
  const value = draft ?? saved;
  const [status, setStatus] = useState(null); // null | 'saving' | 'saved' | { error }

  if (!visible) return null;

  const load = () => setOpened(true);
  const loadError = rule.error
    ? (typeof rule.error?.body?.error === 'string' ? rule.error.body.error : t('settings.recipientRule.loadFailed'))
    : null;
  const shown = status ?? (rule.isLoading ? 'loading' : loadError ? { error: loadError } : null);

  async function save() {
    setStatus('saving');
    try {
      const res = await fetch(`/api/workspaces/${workspace.id}/recipient-rule`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ domains: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus({ error: typeof data.error === 'string' ? data.error : t('settings.recipientRule.saveFailed') });
        return;
      }
      // Write through, then let the field follow the saved rule.
      await rule.mutate({ ...(rule.data ?? {}), domains: Array.isArray(data.domains) ? data.domains : [] }, { revalidate: false });
      setDraft(null);
      setStatus('saved');
    } catch {
      setStatus({ error: t('settings.recipientRule.saveFailed') });
    }
  }

  const busy = shown === 'loading' || shown === 'saving';
  return (
    <div className="card" style={{ maxWidth: 640, marginTop: 14 }}>
      <div className="card-body">
        <details className="inbox-sending-details" onToggle={(e) => { if (e.currentTarget.open) load(); }}>
          <summary><span>{t('settings.recipientRule.advanced')}</span></summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingBottom: 12 }}>
            <label htmlFor="settings-recipient-rule" style={{ font: '600 13px var(--font-sans)', color: 'var(--fg-1)' }}>
              {t('settings.recipientRule.title')}
            </label>
            <div style={{ font: '12.5px/1.55 var(--font-sans)', color: 'var(--fg-2)' }}>
              {t('settings.recipientRule.help')}
            </div>
            <input
              id="settings-recipient-rule"
              className="input"
              type="text"
              value={value}
              placeholder={t('settings.recipientRule.placeholder')}
              onChange={(e) => { setDraft(e.target.value); if (status === 'saved' || (status && status.error)) setStatus(null); }}
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Btn variant="primary" size="sm" onClick={save} disabled={busy || value.trim() === saved.trim()}>
                {shown === 'saving' ? t('settings.recipientRule.saving') : t('settings.recipientRule.save')}
              </Btn>
              {shown === 'loading' && <span style={{ font: '12.5px var(--font-sans)', color: 'var(--fg-3)' }}>{t('settings.recipientRule.loading')}</span>}
              {shown === 'saved' && <span style={{ font: '12.5px var(--font-sans)', color: 'var(--fg-2)' }}>{t('settings.recipientRule.saved')}</span>}
              {shown && shown.error && <span role="alert" style={{ font: '12.5px var(--font-sans)', color: 'var(--red-700)' }}>{shown.error}</span>}
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
