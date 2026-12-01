'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { switchAccountHref } from '@/lib/workspace/invite-page-state';
import { InviteCard, bodyStyle, primaryBtnStyle, secondaryBtnStyle, titleStyle } from './InviteStatusCard';

/**
 * Signed in with another account than the one invited (often a personal Google
 * login). Names the invited address and switches account in one step: sign
 * out on this device, then the login page, which comes back to this invite.
 * Signup is linked from the login page with the same return path.
 */
export function InviteWrongAccount({ token, workspaceName, inviterName, inviteEmail, userEmail }) {
  const t = useTranslations('auth');
  const [switching, setSwitching] = useState(false);

  const strong = (c) => <strong style={{ color: 'var(--fg-1, #0f172a)', wordBreak: 'break-all' }}>{c}</strong>;
  const workspace = workspaceName || t('invite.fallbackWorkspace');
  const inviter = inviterName || t('invite.fallbackInviter');

  async function handleSwitch() {
    setSwitching(true);
    try {
      await createClient().auth.signOut({ scope: 'local' });
    } catch {
      // supabase-js clears the local session before the network call, so a
      // failed server revoke still leaves this device signed out.
    }
    window.location.assign(switchAccountHref(token));
  }

  return (
    <InviteCard icon="⚠" tone="warn">
      <h1 style={{ ...titleStyle, margin: '0 0 8px' }} data-invite-state="wrong_account">
        {t('invite.wrongAccountTitle')}
      </h1>
      <p style={{ ...bodyStyle, margin: '0 0 12px' }}>
        {t.rich('invite.wrongAccountBody', { inviter, workspace, inviteEmail, userEmail, strong })}
      </p>
      <p style={{ ...bodyStyle, margin: '0 0 12px' }}>
        {t.rich('invite.wrongAccountHow', { inviteEmail, strong })}
      </p>
      <p style={{ ...bodyStyle, fontSize: 13, color: 'var(--fg-3, #64748b)', margin: '0 0 8px' }}>
        {t('invite.wrongAccountTypo', { inviter })}
      </p>
      <button type="button" onClick={handleSwitch} disabled={switching} style={{ ...primaryBtnStyle, opacity: switching ? 0.7 : 1 }}>
        {switching ? t('invite.switching') : t('invite.switchAccount')}
      </button>
      <a href="/dashboard" style={secondaryBtnStyle}>
        {t('invite.staySignedIn', { userEmail })}
      </a>
    </InviteCard>
  );
}
