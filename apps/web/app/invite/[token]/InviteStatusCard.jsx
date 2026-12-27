'use client';

import { useTranslations } from 'next-intl';
import { useDocumentTitle } from '../../../components/i18n/useDocumentTitle';

/**
 * The card every /invite/[token] screen sits in, and the screens for links
 * that can no longer be accepted (MCPE-8): expired, cancelled, replaced by a
 * newer link, already used, already a member, or unknown. Each one names the
 * workspace and who to ask when the database still knows them.
 */

export function InviteCard({ icon = '✉', tone = 'brand', children }) {
  useDocumentTitle(useTranslations('auth')('invite.metaTitle'));
  const iconBg = tone === 'warn' ? 'var(--amber-50, #fffbeb)' : tone === 'muted' ? 'var(--bg-subtle, #f1f5f9)' : 'var(--brand-soft, #eef1fd)';
  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--bg-page, #f9fafb)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px 16px',
      fontFamily: 'var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif)',
    }}>
      <div style={{ marginBottom: 32 }}>
        <img className="logo-light" src="/logo-wordmark.svg" width="280" height="48" alt="MCPEmails" style={{ height: 28, opacity: 0.9 }} /><img className="logo-dark" src="/logo-wordmark-dark.svg" width="280" height="48" alt="MCPEmails" style={{ height: 28, opacity: 0.9 }} />
      </div>
      <div style={{
        background: 'var(--bg-card, #ffffff)',
        border: '1px solid var(--border-1, #e2e8f0)',
        borderRadius: 16,
        padding: '36px 40px 32px',
        maxWidth: 440,
        width: '100%',
        boxSizing: 'border-box',
        boxShadow: '0 1px 4px rgba(0,0,0,.06)',
      }}>
        <div style={{
          width: 48, height: 48,
          borderRadius: 12,
          background: iconBg,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          marginBottom: 20,
          fontSize: 22,
        }} aria-hidden="true">
          {icon}
        </div>
        {children}
      </div>
    </div>
  );
}

export const titleStyle = { fontSize: 20, fontWeight: 700, color: 'var(--fg-1, #0f172a)', letterSpacing: '-0.3px', marginBottom: 8 };
export const bodyStyle = { fontSize: 14, color: 'var(--fg-2, #475569)', lineHeight: 1.6, marginBottom: 16 };
export const primaryBtnStyle = {
  display: 'block', textAlign: 'center', width: '100%', boxSizing: 'border-box',
  padding: '11px 20px', marginTop: 12,
  background: 'var(--brand, #2547e5)', color: '#fff',
  border: 'none', borderRadius: 10, fontSize: 14, fontWeight: 600,
  textDecoration: 'none', cursor: 'pointer', fontFamily: 'inherit',
};
export const secondaryBtnStyle = {
  ...primaryBtnStyle,
  background: 'var(--bg-card, #fff)', color: 'var(--fg-1, #0f172a)',
  border: '1px solid var(--border-1, #e2e8f0)',
};

const COPY = {
  expired:        { title: 'invite.statusExpiredTitle',  body: 'invite.statusExpiredBody',  icon: '⏱' },
  revoked:        { title: 'invite.statusRevokedTitle',  body: 'invite.statusRevokedBody',  icon: '✕' },
  replaced:       { title: 'invite.statusReplacedTitle', body: 'invite.statusReplacedBody', icon: '↻' },
  used:           { title: 'invite.statusUsedTitle',     body: 'invite.statusUsedBody',     icon: '✓' },
  already_member: { title: 'invite.statusMemberTitle',   body: 'invite.statusMemberBody',   icon: '✓' },
  not_found:      { title: 'invite.statusNotFoundTitle', body: 'invite.statusNotFoundBody', icon: '?' },
};

export function InviteStatusCard({ state, workspaceName = null, inviterName = null }) {
  const t = useTranslations('auth');
  const copy = COPY[state] ?? COPY.not_found;
  const values = {
    workspace: workspaceName || t('invite.fallbackWorkspace'),
    inviter: inviterName || t('invite.fallbackInviter'),
    strong: (c) => <strong style={{ color: 'var(--fg-1, #0f172a)' }}>{c}</strong>,
  };
  const member = state === 'already_member';

  return (
    <InviteCard icon={copy.icon} tone={member ? 'brand' : 'muted'}>
      <h1 style={{ ...titleStyle, margin: '0 0 8px' }} data-invite-state={state}>
        {t(copy.title, { workspace: values.workspace })}
      </h1>
      <p style={{ ...bodyStyle, margin: '0 0 16px' }}>
        {t.rich(copy.body, values)}
      </p>
      <a href={member ? '/dashboard' : '/'} style={member ? primaryBtnStyle : secondaryBtnStyle}>
        {member ? t('invite.goToDashboard') : t('invite.goHome')}
      </a>
    </InviteCard>
  );
}
