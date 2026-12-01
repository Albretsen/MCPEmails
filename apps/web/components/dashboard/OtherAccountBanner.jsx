'use client';

import { useTranslations } from 'next-intl';
import { switchAccount } from '@/lib/auth/switch-account';
import { otherAccountDismissKey, undismissedElsewhere, elsewhereDismissKey } from '@/lib/notices/dismissed-notices';

export { otherAccountDismissKey };

/**
 * One person, one account (Linear MCPE-16). Two notices, both one amber line.
 *
 * OtherAccountBanner: another MCPEmails account this person provably owns
 * (src/lib/accounts/other-accounts.ts and the migration
 * 20261201200000_one_account_lookups.sql hold the matching rule). It names the
 * other account only by a masked sign-in address and says what it holds, so a
 * held send, a paid plan or a mailbox in "the other account" can be found from
 * this one. Two ways out: sign in there, or link sign-in methods in Settings so
 * the next sign-in lands in one account.
 *
 * ConnectedElsewhereNotice: on the Inboxes page, the person's own mailboxes
 * that are also connected in an account they are not a member of. Whose is
 * never said.
 *
 * Dismissing either is saved server-side (src/lib/notices/dismissed-notices.ts,
 * which also holds the rule for when one may come back). The dashboard page
 * reads the saved keys on the server and passes them in as `dismissed`, so a
 * dismissed line is never rendered, not even for a frame. `onDismiss(keys)`
 * hides it at once and saves it (App.jsx).
 */

/**
 * The message key and values for a notice. Pure, for the test.
 * @returns {{ key: string, values: Record<string, string | number> } | null}
 */
export function otherAccountMessage(notice) {
  if (!notice) return null;
  if (notice.kind === 'login_connected') return { key: 'app.otherAccountLoginConnected', values: {} };
  if (notice.kind !== 'owned' || typeof notice.maskedEmail !== 'string') return null;
  const values = { email: notice.maskedEmail, mailboxes: notice.mailboxes, held: notice.held };
  if (notice.held > 0) return { key: notice.paid ? 'app.otherAccountHeldPaid' : 'app.otherAccountHeld', values };
  return { key: notice.paid ? 'app.otherAccountPaid' : 'app.otherAccountMailboxes', values };
}

function AmberLine({ testId, text, children, onDismiss, dismissLabel }) {
  return (
    <div className="dash-banner-slot">
      <div role="status" data-testid={testId} className="dash-banner dash-banner-amber">
        <div className="dash-banner-text">{text}</div>
        <div className="dash-banner-actions">
          {children}
          <button type="button" className="dash-banner-close" onClick={onDismiss} aria-label={dismissLabel} title={dismissLabel}>
            <span aria-hidden="true">×</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * @param {{
 *   notice: import('@/lib/accounts/other-accounts').OtherAccountNotice | null,
 *   dismissed?: string[],
 *   onDismiss?: (keys: string[]) => void,
 * }} props
 */
export function OtherAccountBanner({ notice, dismissed = [], onDismiss }) {
  const tr = useTranslations('dashboardChrome');
  const dismissKey = otherAccountDismissKey(notice);
  const message = otherAccountMessage(notice);
  if (!message || !dismissKey || dismissed.includes(dismissKey)) return null;

  return (
    <AmberLine
      testId="other-account-banner"
      text={tr(message.key, message.values)}
      dismissLabel={tr('app.otherAccountDismiss')}
      onDismiss={() => onDismiss?.([dismissKey])}
    >
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => { switchAccount('/dashboard'); }}>
        {tr('app.otherAccountSignInThere')}
      </button>
      <a className="btn btn-ghost btn-sm" href="/dashboard/settings#sign-in-methods">
        {tr('app.otherAccountLink')}
      </a>
    </AmberLine>
  );
}

/**
 * @param {{
 *   inboxes: Array<{ id: string, address?: string, connectedElsewhere?: boolean }>,
 *   dismissed?: string[],
 *   onDismiss?: (keys: string[]) => void,
 * }} props
 */
export function ConnectedElsewhereNotice({ inboxes, dismissed = [], onDismiss }) {
  const tr = useTranslations('dashboardChrome');
  const flagged = undismissedElsewhere(inboxes, dismissed);
  if (flagged.length === 0) return null;
  const text = flagged.length === 1
    ? tr('app.inboxConnectedElsewhere', { address: flagged[0].address })
    : tr('app.inboxesConnectedElsewhere', { count: flagged.length });

  return (
    <AmberLine
      testId="inbox-elsewhere-notice"
      text={text}
      dismissLabel={tr('app.otherAccountDismiss')}
      onDismiss={() => onDismiss?.(flagged.map((ib) => elsewhereDismissKey(ib.id)))}
    >
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => { switchAccount('/dashboard/inboxes'); }}>
        {tr('app.switchAccount')}
      </button>
    </AmberLine>
  );
}
