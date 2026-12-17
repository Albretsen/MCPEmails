'use client';

import { useTranslations } from 'next-intl';
import { ClientLogo } from '../onboarding/ClientLogo';
import { connectorEntry } from '@/lib/oauth/connector-brand';
import { GoogleIcon } from './AuthShared';

export function ConnectorMark({ brand, size = 40 }) {
  if (brand.logo && brand.logo !== 'google') return <ClientLogo client={brand.logo} size={size} />;
  return (
    <span className="onb-logo" aria-hidden="true" style={{
      width: size, height: size, background: 'var(--bg-surface)', borderRadius: 10,
      border: '1px solid var(--border-1)', color: 'var(--fg-1)',
    }}>
      {brand.logo === 'google' ? <GoogleIcon /> : brand.app[0]}
    </span>
  );
}

export function ConnectorProgress({ current, complete = false, deferred = false }) {
  const t = useTranslations('auth.connector');
  return (
    <ol className="connector-progress" style={{ display: 'flex', gap: 8, listStyle: 'none', padding: 0, margin: '12px 0 18px' }}>
      {['account', 'inbox', 'permissions'].map((key, i) => (
        <li key={key} aria-current={!complete && current === i ? 'step' : undefined} style={{
          flex: 1, fontSize: 12, textAlign: 'center', paddingTop: 6,
          borderTop: '3px solid ' + (i <= current ? 'var(--brand)' : 'var(--border-1)'),
          color: i === current ? 'var(--fg-1)' : 'var(--fg-2)', fontWeight: current === i ? 650 : 450,
        }}>
          {(complete || i < current) && !(deferred && i === 1) ? '✓' : i + 1} {t(key)}
        </li>
      ))}
    </ol>
  );
}

export function ConnectorEntry({ redirectTo }) {
  const context = connectorEntry(redirectTo);
  if (!context) return null;
  return (
    <div style={{ padding: '0 10px' }}>
      {context.app && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'center', fontSize: 18, fontWeight: 600 }}>
          <ConnectorMark brand={context} />
          <span style={{ overflowWrap: 'anywhere' }}>{context.app}</span>
          <span aria-hidden="true" style={{ color: 'var(--fg-3)' }}>↔</span>
          <img src="/favicon.svg" width="40" height="40" alt="MCPEmails" />
        </div>
      )}
      <ConnectorProgress current={0} />
    </div>
  );
}
