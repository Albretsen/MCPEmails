'use client';

import { useEffect, useState } from 'react';
import { Btn } from '../Primitives';
import { useToast } from './Toast';
import { useAppLocale } from '../i18n/AppLocaleProvider';
import { CLOUD_PROVIDER_NAMES, cloudReturnStatus, cloudStorageCopy, fill } from './cloud-storage-copy.mjs';

/**
 * Settings > Cloud storage (MCPE-33). Connect or disconnect the signed-in
 * person's own Google Drive and OneDrive in this workspace, for the MCP tool
 * `email_save_to_cloud`. Connect is a full-page redirect through
 * /auth/cloud-storage/<slug>; the provider returns to Settings with
 * ?cloud_connected or ?cloud_error, read once and then dropped from the URL.
 */

const ROWS = [
  { provider: 'google_drive', slug: 'google-drive' },
  { provider: 'onedrive', slug: 'onedrive' },
];

export function CloudStorageSection() {
  const { locale } = useAppLocale();
  const c = cloudStorageCopy(locale);
  const { toast } = useToast();
  const [state, setState] = useState(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(null);
  const [status, setStatus] = useState(null);
  const [target, setTarget] = useState(null);
  const ready = state?.available?.[target] !== false && state?.connections?.some((x) => x.provider === target && x.status === 'active');

  useEffect(() => {
    let live = true;
    const outcome = cloudReturnStatus(window.location.search);
    const setup = new URLSearchParams(window.location.search).get('cloud_setup');
    const provider = outcome?.provider ?? setup;
    if (outcome || setup || window.location.hash === '#cloud-storage') {
      document.getElementById('cloud-storage')?.scrollIntoView?.({ block: 'start' });
    }
    fetch('/api/cloud-storage', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body) => { if (live) setState(body); })
      .catch(() => { if (live) setLoadFailed(true); })
      .finally(() => {
        if (!live) return;
        if (outcome) {
          setStatus(outcome);
          const url = new URL(window.location.href);
          url.searchParams.delete('cloud_connected');
          url.searchParams.delete('cloud_error');
          window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
        }
        if (ROWS.some((row) => row.provider === provider)) setTarget(provider);
      });
    return () => { live = false; };
  }, []);

  const disconnect = async (provider) => {
    setBusy(provider);
    try {
      const res = await fetch(`/api/cloud-storage/${provider}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 404) throw new Error(String(res.status));
      setState((s) => ({ ...s, connections: (s?.connections ?? []).filter((x) => x.provider !== provider) }));
      setStatus(null);
      toast({ message: fill(c.disconnected, { provider: CLOUD_PROVIDER_NAMES[provider] }), variant: 'success' });
    } catch {
      toast({ message: c.disconnectFailed, variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const lineStyle = { display: 'flex', alignItems: 'center', gap: 12, fontFamily: 'var(--font-sans)', fontSize: 13, color: 'var(--fg-2)', minHeight: 32 };
  const noticeStyle = { padding: '10px 12px', marginBottom: 4, border: '1px solid', borderRadius: 8, fontFamily: 'var(--font-sans)', fontSize: 13, lineHeight: 1.5 };

  return (
    <div className="card" id="cloud-storage" data-testid="cloud-storage" style={{ maxWidth: 640, marginTop: 14, scrollMarginTop: 28 }}>
      <div className="card-h">
        <div>
          <div className="title">{c.title}</div>
          <div className="sub">{c.sub}</div>
        </div>
      </div>
      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {ready && status?.kind !== 'error' && (
          <div role="status" data-testid="cloud-connected" style={{ ...noticeStyle, background: 'var(--mint-50, #ecfdf5)', borderColor: 'var(--mint-200, #a7f3d0)', color: 'var(--mint-700, #15803d)' }}>
            {fill(c.connectedNow, { provider: CLOUD_PROVIDER_NAMES[target] })}
            <blockquote style={{ margin: '6px 0 0', userSelect: 'all' }}>{fill(c.resume, { provider: CLOUD_PROVIDER_NAMES[target] })}</blockquote>
          </div>
        )}
        {status?.kind === 'error' && (
          <div role="alert" data-testid="cloud-error" style={{ ...noticeStyle, background: 'var(--red-50)', borderColor: 'var(--red-200, var(--red-500))', color: 'var(--red-700)' }}>
            {c[status.key]}
          </div>
        )}
        {!state && !loadFailed && <div style={lineStyle}>{c.loading}</div>}
        {loadFailed && <div style={{ ...lineStyle, color: 'var(--red-700)' }}>{c.loadFailed}</div>}
        {state && ROWS.map((row) => {
          const available = state.available?.[row.provider] !== false;
          const selected = row.provider === target;
          const conn = (state.connections ?? []).find((x) => x.provider === row.provider) ?? null;
          const broken = conn?.status === 'error';
          const name = CLOUD_PROVIDER_NAMES[row.provider];
          return (
            <div key={row.provider} style={selected ? { ...lineStyle, order: -1, background: 'var(--cobalt-50)', padding: 8, borderRadius: 8 } : lineStyle} data-testid={`cloud-row-${row.provider}`}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <strong style={{ color: 'var(--fg-1)', fontWeight: 500 }}>{name}</strong>
                {' · '}
                {!available && c.unavailable}
                {available && !conn && c.notConnected}
                {available && conn && !broken && (conn.account_email ? fill(c.connectedAs, { email: conn.account_email }) : c.connected)}
                {available && broken && <span style={{ color: 'var(--red-700)' }}>{c.needsReconnect}</span>}
              </span>
              {available && (!conn || broken) && (
                <a className="btn btn-secondary btn-sm" href={`/auth/cloud-storage/${row.slug}`} data-testid={`cloud-connect-${row.provider}`}>
                  {broken ? c.reconnect : c.connect}{selected ? ' ' + name : ''}
                </a>
              )}
              {conn && (
                <Btn variant="ghost" size="sm" disabled={busy !== null} onClick={() => disconnect(row.provider)}>
                  {c.disconnect}
                </Btn>
              )}
            </div>
          );
        })}
        {state && <div style={{ ...lineStyle, fontSize: 12, color: 'var(--fg-3)' }}>{c.scopeNote}</div>}
      </div>
    </div>
  );
}
