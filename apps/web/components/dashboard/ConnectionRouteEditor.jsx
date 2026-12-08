'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Btn } from '../Primitives';
import { CONNECTION_ADDRESSES_PATH } from '@/lib/email/outbound-addresses';

/**
 * Inboxes > inbox > Advanced > Connection route (MCPE-19): Automatic, Direct
 * only, or Through our fixed address. Saved through PATCH /api/inboxes/[id]
 * as `relay_mode` (lib/email/relay-mode.ts); the edge function reads it on
 * the next connection (within a minute: connection-route.ts caches it).
 *
 * Password mailboxes only (IMAP/SMTP, including the branded ones): OAuth
 * mailboxes talk to Google's and Microsoft's APIs, which no route changes.
 */

const MODES = ['auto', 'direct', 'relay'];

export function connectionRouteAvailable(inbox) {
  return Boolean(inbox?.hasImap) && inbox.status !== 'pending';
}

export function ConnectionRouteEditor({ inbox, onChanged, onTrack = null }) {
  // Its own strings live in dashboardChrome (connect.relayMode.*); the shared
  // save-state words come from dashboard (inboxes.settings.*).
  const t = useTranslations('dashboardChrome');
  const td = useTranslations('dashboard');
  const stored = MODES.includes(inbox.relayMode) ? inbox.relayMode : 'auto';
  const [value, setValue] = useState(stored);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);
  useEffect(() => {
    // Re-seed for another inbox, and after a save echoes the stored route.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setValue(stored);
  }, [inbox.id, stored]);

  const k = key => `connect.relayMode.${key}`;
  const dirty = value !== stored;
  const id = `connection-route-${inbox.id}`;

  const save = async () => {
    if (!dirty || saving) return;
    setSaving(true);
    setStatus(null);
    try {
      const res = await fetch(`/api/inboxes/${encodeURIComponent(inbox.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relay_mode: value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        onTrack?.('setting_saved', 'connection_route', 'failure');
        setStatus({ kind: 'error', text: t(k('saveError')) });
        return;
      }
      onTrack?.('setting_saved', 'connection_route', 'success');
      onChanged?.(inbox.id, { relayMode: MODES.includes(data.relay_mode) ? data.relay_mode : value });
      setStatus({ kind: 'ok', text: t(k('saved')) });
    } catch {
      onTrack?.('setting_saved', 'connection_route', 'failure');
      setStatus({ kind: 'error', text: t(k('saveError')) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div data-connection-route>
      <h3 className="folder-overrides-title">{t(k('label'))}</h3>
      <p className="folder-overrides-help">
        {t(k('help'))}{' '}
        <a href={CONNECTION_ADDRESSES_PATH} target="_blank" rel="noopener noreferrer" data-connection-route-link>
          {t('connect.fix.link.connectionAddresses')}
        </a>
      </p>
      <div className="folder-override-row">
        <label htmlFor={id}>{t(k('label'))}</label>
        <div className="folder-override-control">
          <select
            id={id}
            className="input"
            value={value}
            disabled={saving}
            aria-describedby={`${id}-hint`}
            onChange={e => { setValue(e.target.value); setStatus(null); }}
          >
            {MODES.map(mode => <option key={mode} value={mode}>{t(k(mode))}</option>)}
          </select>
        </div>
      </div>
      <p id={`${id}-hint`} className="folder-overrides-help" style={{ marginTop: 6 }}>{t(k(`${value}Hint`))}</p>
      <div className="inbox-section-actions">
        {status && (
          <span className="inbox-save-status" role={status.kind === 'error' ? 'alert' : 'status'}>{status.text}</span>
        )}
        {dirty && !status && <span className="inbox-save-status">{td('inboxes.settings.unsaved')}</span>}
        <Btn variant="primary" size="sm" disabled={!dirty || saving} onClick={save}>
          {saving ? td('inboxes.settings.saving') : t(k('save'))}
        </Btn>
      </div>
    </div>
  );
}
