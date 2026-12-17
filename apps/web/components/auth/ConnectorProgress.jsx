'use client';

import { useTranslations } from 'next-intl';
import { ClientLogo } from '../onboarding/ClientLogo';
import { authorizeSignupContext, chipClientFromUrl } from '@/lib/onboarding/clients.mjs';

export function ConnectorProgress({ current, complete = false }) {
  const t = useTranslations('auth.connector');
  return (
    <ol style={{ display: 'flex', gap: 8, listStyle: 'none', padding: 0, margin: '12px 0 18px' }}>
      {['account', 'inbox', 'permissions'].map((key, i) => (
        <li key={key} aria-current={!complete && current === i ? 'step' : undefined} style={{
          flex: 1, fontSize: 12, textAlign: 'center', paddingTop: 6,
          borderTop: '3px solid ' + (i <= current ? 'var(--brand)' : 'var(--border-1)'),
          color: i === current ? 'var(--fg-1)' : 'var(--fg-2)', fontWeight: current === i ? 650 : 450,
        }}>
          {complete || i < current ? '✓' : i + 1} {t(key)}
        </li>
      ))}
    </ol>
  );
}

export function ConnectorEntry({ redirectTo }) {
  const context = authorizeSignupContext(redirectTo);
  if (!context) return null;
  const callback = new URL(redirectTo, 'https://mcpemails.com').searchParams.get('redirect_uri');
  // Use a bundled mark only for a recognized callback, never a supplied image.
  const client = chipClientFromUrl(callback);
  return (
    <div style={{ padding: '0 10px' }}>
      {client && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'center', fontSize: 18, fontWeight: 600 }}>
          <ClientLogo client={client} size={40} />
          {context.app}
          <span aria-hidden="true" style={{ color: 'var(--fg-3)' }}>↔</span>
          <img src="/favicon.svg" width="40" height="40" alt="MCPEmails" />
        </div>
      )}
      <ConnectorProgress current={0} />
    </div>
  );
}
